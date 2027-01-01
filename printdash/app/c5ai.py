"""Optional: warnings of the third-party plug-in "Creator 5 AI" (possible print failures on a Flashforge Creator 5).

The plug-in runs on the printer. 3D-PrintDash only reads GET <address>/api/status while a print is running and never
changes anything there. Experimental, off by default, a setting of the single Klipper printer (c5ai_enabled, c5ai_url).
"""
import asyncio
import logging
import time
from urllib.parse import urlsplit

import httpx

from .config import redact
from .i18n import t

log = logging.getLogger("printdash.c5ai")

PORT = 7180
INTERVAL_S = 20
TIMEOUT_S = 5
RUNNING = ("printing", "paused")


class C5Error(Exception):
    """Message that can be shown to the user as-is."""


def clean(value, limit: int = 200) -> str:
    """Text from outside as one short line; anything else than text = empty."""
    if not isinstance(value, str):
        return ""
    line = " ".join("".join(c if c.isprintable() else " " for c in value).split())
    return line if len(line) <= limit else line[:limit - 1].rstrip() + "…"


def enabled(pcfg: dict) -> bool:
    return pcfg.get("type") == "moonraker" and bool(pcfg.get("c5ai_enabled"))


def address(pcfg: dict) -> str | None:
    """Base address of the plug-in: own entry, otherwise the Moonraker host. Without a port: 7180."""
    own = str(pcfg.get("c5ai_url") or "").strip()
    raw = own or str(pcfg.get("url") or "").strip()
    try:
        u = urlsplit(raw if "://" in raw else "http://" + raw)
        port = u.port
    except ValueError:
        return None
    if u.scheme not in ("http", "https") or not u.hostname:
        return None
    host = f"[{u.hostname}]" if ":" in u.hostname else u.hostname
    if not own:
        return f"http://{host}:{PORT}"
    login = u.netloc.rpartition("@")[0]
    if port is None and u.scheme == "http":
        port = PORT
    return f"{u.scheme}://{login + '@' if login else ''}{host}{f':{port}' if port else ''}{u.path.rstrip('/')}"


async def read(pcfg: dict) -> dict:
    """{"raised": bool, "status": str, "error": str} or C5Error. The only request that is ever sent to the plug-in."""
    base = address(pcfg)
    if not base:
        raise C5Error(t("Die Adresse ist ungültig"))
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S, follow_redirects=False) as client:
            r = await asyncio.wait_for(client.get(f"{base}/api/status"), TIMEOUT_S)
        if r.status_code != 200:
            raise C5Error(t("Das Plug-in antwortet mit Fehler {code}", code=r.status_code))
        data = r.json()
    except (httpx.TimeoutException, asyncio.TimeoutError) as exc:
        raise C5Error(t("Keine Antwort innert {sec} Sekunden", sec=TIMEOUT_S)) from exc
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise C5Error(t("Unter dieser Adresse antwortet nichts. Ist das Plug-in installiert und der Drucker an?")) from exc
    except (ValueError, RecursionError) as exc:
        raise C5Error(t("Die Antwort kommt nicht von Creator 5 AI")) from exc
    raised = data.get("raised") if isinstance(data, dict) else None
    if raised not in (True, False):
        raise C5Error(t("Die Antwort kommt nicht von Creator 5 AI"))
    return {"raised": bool(raised), "status": clean(data.get("status")), "error": clean(data.get("error"))}


async def probe(pcfg: dict) -> dict:
    """Button «test connection» in the settings."""
    try:
        await read(pcfg)
    except C5Error as exc:
        return {"ok": False, "error": str(exc)}
    except Exception as exc:  # noqa: BLE001
        log.warning("Creator 5 AI test: %s: %s", type(exc).__name__, redact(exc))
        return {"ok": False, "error": type(exc).__name__}
    return {"ok": True}


class Watcher:
    def __init__(self, manager):
        self.m = manager
        self._raised: dict[str, bool] = {}   # printer id -> warning already seen
        self._problem: dict[str, str] = {}   # printer id -> last problem in the log

    async def loop(self):
        while True:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001
                log.exception("Creator 5 AI")
            await asyncio.sleep(INTERVAL_S)

    async def tick(self):
        on = [p["id"] for p in self.m.cfg.get("printers", []) if p.get("id") and enabled(p)]
        for store in (self._raised, self._problem):
            for pid in set(store) - set(on):
                del store[pid]
        await asyncio.gather(*(self._check(pid) for pid in on))

    def _note(self, pid, name, problem: str):
        """Every new problem once in the log, never a message."""
        if problem != self._problem.get(pid, ""):
            if problem:
                log.warning("%s: Creator 5 AI: %s", name, redact(problem))
            else:
                log.info("%s: Creator 5 AI works again", name)
            self._problem[pid] = problem

    async def _check(self, pid):
        try:
            printer = self.m.printers.get(pid)
            if printer is None or printer.snapshot()["state"] not in RUNNING:
                return
            try:
                data = await read(self.m._pcfg(pid))
            except C5Error as exc:
                self._note(pid, printer.name, str(exc))
                return
            # switched off, deleted or reloaded while waiting for the answer
            printer = self.m.printers.get(pid)
            if printer is None or not enabled(self.m._pcfg(pid)):
                return
            self._note(pid, printer.name, data["error"])
            new = data["raised"] and not self._raised.get(pid)
            self._raised[pid] = data["raised"]
            if new:
                self.m.c5ai_at[pid] = time.time()
                log.info("%s: Creator 5 AI reports a possible print failure", printer.name)
                asyncio.create_task(self.m._notify(
                    printer, t("⚠️ {printer}: Möglicher Fehldruck", printer=printer.name),
                    self.m._describe(printer.snapshot(), data["status"] or t("Creator 5 AI hat eine Warnung gemeldet."))))
        except Exception:  # noqa: BLE001
            log.exception("%s: Creator 5 AI", pid)
