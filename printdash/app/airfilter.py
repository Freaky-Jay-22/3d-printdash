"""External air filter per printer (a plug, switch or fan in Home Assistant).

- switched on when a print starts (optional) and by hand with the button on the printer card
- keeps running after the print: fixed minutes, minutes per material, or until it is switched off by hand
- several printers may share one filter: it goes off when none of them prints and every run-on time is over
- optional electricity: measured by the plug, otherwise the watts entered in the settings; shared filters are split
- optional reminder to change the filter after running hours and/or days, counted once per filter (see maintenance.py)

The run-on times are kept in /data/airfilter.json, so they survive a restart: {printer id: {"until": ts, "job": id}}."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time

from . import filament, ha, history, maintenance, notify
from .config import DATA_DIR
from .i18n import t

log = logging.getLogger("printdash.airfilter")

PATH = os.path.join(DATA_DIR, "airfilter.json")
DEFAULT_MINUTES = 30
MAX_GAP_S = 60        # longer gaps between two readings (app paused, HA away) are not counted
FLUSH_S = 60          # energy is written to the history once a minute
START_TRIES = 24      # 2 minutes
WARN_S = 120          # warn when the filter still runs this long after its run-on time
NYLON = {"PAHT", "PA6", "PA12"}


def _num(value, default: float) -> float:
    """Number >= 0 from the settings, or the default when empty / rubbish."""
    try:
        n = float(value)
    except (TypeError, ValueError):
        return default
    return n if 0 <= n < 100000 else default


def material_minutes(settings: dict, materials) -> float:
    """Longest run-on time of the printed materials ('PETG-CF' uses its own entry, otherwise PETG)."""
    table = {str(k).upper(): v for k, v in (settings.get("minutes") or {}).items()}
    other = _num(settings.get("default_minutes"), DEFAULT_MINUTES)
    found = []
    for m in materials:
        base = filament._base(m)
        if not base:
            continue
        plain = base.split("-")[0]
        key = next((k for k in (base, plain, "PA" if plain in NYLON else "") if k in table), None)
        found.append(_num(table[key], other) if key else other)
    return max(found, default=other)


class AirFilter:
    def __init__(self, manager):
        self.m = manager
        self.states = {}       # entity -> {entity, on, available, error, watts}
        self.pending = self._load()
        self._want_on = {}     # printer id -> tries left to switch it on
        self._job_seen = {}    # printer id -> job the filter was already switched on for
        self._last = {}        # entity -> time of the last reading while it was on
        self._wh = {}          # job id -> Wh not yet written to the history
        self._flushed = time.time()
        self._run = {}         # entity -> running seconds not yet saved (only with a reminder)
        self._run_saved = time.time()
        self._run_lock = asyncio.Lock()
        self._failed = set()   # entities whose switch-off failed (log only once)
        self._warned = set()   # entities the user was already warned about
        self._sent_off = set()  # switched off by the timer, waiting until the plug really reports «off»
        self._lock = asyncio.Lock()

    # -- storage ---------------------------------------------------------------
    @staticmethod
    def _load() -> dict:
        try:
            with open(PATH, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            return {str(k): {"until": float(v["until"]), "job": v.get("job"),
                             "min": v.get("min") or 0, "mats": [str(x) for x in v.get("mats") or []]} for k, v in data.items()}
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return {}

    def _save(self):
        try:
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(self.pending, fh)
            os.replace(tmp, PATH)
        except OSError as exc:
            log.warning("Run-on times could not be saved: %s", exc)

    def _drop(self, pids):
        if any([self.pending.pop(pid, None) for pid in pids]):
            self._save()

    # -- settings --------------------------------------------------------------
    def entity(self, pid) -> str:
        """The filter of this printer. Never a plug a printer hangs on: switching it off would cut the print."""
        eid = str(self.m._pcfg(pid).get("filter_entity") or "").strip()
        plugs = {str(p.get("power_entity") or "").strip() for p in self.m.cfg.get("printers", [])}
        return "" if eid in plugs else eid

    def _groups(self) -> dict:
        out = {}
        for pid in self.m.printers:
            eid = self.entity(pid)
            if eid:
                out.setdefault(eid, []).append(pid)
        return out

    def _minutes(self, pid, materials) -> float | None:
        """Run-on time in minutes, None = stays on."""
        cfg = self.m._pcfg(pid)
        mode = cfg.get("filter_off") or "fixed"
        if mode == "never":
            return None
        if mode == "material":
            return material_minutes(self.m.cfg.get("airfilter") or {}, materials)
        return _num(cfg.get("filter_minutes") if cfg.get("filter_minutes") != "" else None, DEFAULT_MINUTES)

    # -- events from the status loop -------------------------------------------
    def resumed(self, pid, job):
        """The app was restarted during a print: leave the filter as it is."""
        self._job_seen[pid] = job

    def printing(self, pid, job):
        """Called while a print with a file name runs."""
        if self._job_seen.get(pid) == job or not self.entity(pid):
            return
        self._job_seen[pid] = job
        self._drop([pid])
        self._reset(self.entity(pid))
        if self.m._pcfg(pid).get("filter_auto_on", True):
            self._want_on[pid] = START_TRIES

    def ended(self, pid, job, materials):
        self._want_on.pop(pid, None)
        if not self.entity(pid):
            return
        minutes = self._minutes(pid, materials)
        if minutes is None:
            return
        self.pending[pid] = {"until": time.time() + minutes * 60, "job": job,
                             "min": minutes, "mats": sorted(set(materials))}
        self._save()
        log.info("%s: air filter runs on for %g min (%s)", pid, minutes, ", ".join(sorted(set(materials))) or "-")

    # -- state for the browser -------------------------------------------------
    def view(self, pid) -> dict | None:
        eid = self.entity(pid)
        if not eid:
            return None
        st = self.states.get(eid) or {"entity": eid, "on": None, "available": False, "error": None, "watts": None}
        group = self._groups().get(eid, [])
        off_in = None
        if st.get("on") and not any(p in self.m._jobs for p in group):
            untils = [self.pending[p]["until"] for p in group if p in self.pending]
            if untils:
                off_in = max(0, int(max(untils) - time.time()))
        return {**st, "off_in_s": off_in}

    # -- switching -------------------------------------------------------------
    async def _refresh(self, eid):
        try:
            st = await ha.get_state(eid)
            state = st.get("state")
            self.states[eid] = {
                "entity": eid, "on": True if state == "on" else False if state == "off" else None,
                "available": state not in ("unavailable", "unknown", None), "error": None,
                "watts": await self.m._watts(eid)}
        except ha.HAError as exc:
            self.states[eid] = {"entity": eid, "on": None, "available": False, "error": str(exc), "watts": None}

    async def set(self, pid, on: bool):
        """By hand: switched off stays off until the next print."""
        eid = self.entity(pid)
        if not eid:
            raise ha.HAError(t("Für diesen Drucker ist kein Luftfilter eingerichtet"))
        async with self._lock:
            await ha.set_power(eid, on, ha.FILTER_DOMAINS)
            group = self._groups().get(eid, [pid])
            for p in group:
                self._want_on.pop(p, None)
            self._reset(eid)
            self._drop(group)
            await asyncio.sleep(0.5)
            await self._refresh(eid)

    async def tick(self):
        """Every 5 s from the power loop."""
        async with self._lock:
            groups = self._groups()
            for eid in [e for e in self.states if e not in groups]:
                del self.states[eid]
            self._drop([p for p in self.pending if not self.entity(p)])
            for eid, pids in groups.items():
                await self._refresh(eid)
                await self._switch(eid, pids)
            if time.time() - self._flushed >= FLUSH_S:
                await self._flush()
        if time.time() - self._run_saved >= FLUSH_S:
            await self._save_run()

    async def _switch(self, eid, pids):
        now, st = time.time(), self.states[eid]
        self._count(eid, pids, now, st)
        # a print started
        waiting = [p for p in pids if p in self._want_on]
        if waiting and st["on"] is False:
            try:
                await ha.set_power(eid, True, ha.FILTER_DOMAINS)
                log.info("%s: air filter switched on (print started)", eid)
                await asyncio.sleep(0.5)
                await self._refresh(eid)
                st = self.states[eid]
            except ha.HAError as exc:
                log.warning("%s: air filter could not be switched on: %s", eid, exc)
        gave_up = []
        for p in waiting:
            self._want_on[p] -= 1
            if not st["on"] and self._want_on[p] <= 0:
                gave_up.append(p)
            if st["on"] or self._want_on[p] <= 0:
                self._want_on.pop(p)
        if gave_up:
            self._message("on_filter_error", True, t("⚠️ {printer}: Luftfilter geht nicht an", printer=self._names(gave_up)),
                          t("Der Druck läuft, aber der Luftfilter liess sich nicht einschalten. Prüfe die Steckdose in Home Assistant."))
        # run-on time over
        wait = {p: self.pending[p] for p in pids if p in self.pending}
        if not wait or any(p in self.m._jobs for p in pids):
            return
        if st["on"] is False:
            if eid in self._sent_off:
                await self._done(eid, wait)
            else:
                self._drop(wait)  # switched off somewhere else
            return
        over = now - max(w["until"] for w in wait.values())
        if over < 0:
            return
        if st["on"]:
            try:
                await ha.set_power(eid, False, ha.FILTER_DOMAINS)
                self._sent_off.add(eid)
                await asyncio.sleep(0.5)
                await self._refresh(eid)
                if self.states[eid]["on"] is False:
                    await self._done(eid, wait)
                    return
            except ha.HAError as exc:
                if eid not in self._failed:
                    self._failed.add(eid)
                    log.warning("%s: air filter could not be switched off, trying again: %s", eid, exc)
        if over >= WARN_S and eid not in self._warned:
            self._warned.add(eid)
            self._message("on_filter_error", True, t("⚠️ {printer}: Luftfilter geht nicht aus", printer=self._names(wait)),
                          t("Der Nachlauf ist vorbei, aber der Luftfilter liess sich nicht ausschalten. 3D-PrintDash versucht es weiter."))

    def _reset(self, eid):
        for marks in (self._failed, self._warned, self._sent_off):
            marks.discard(eid)

    # -- messages --------------------------------------------------------------
    def _names(self, pids) -> str:
        return ", ".join(self.m._pcfg(p).get("name") or p for p in pids)

    def _message(self, option, default, title, text):
        if (self.m.cfg.get("notify") or {}).get(option, default):
            asyncio.create_task(self._send(title, text))

    async def _send(self, title, text):
        try:
            await notify.send(self.m.cfg, title, text)
        except Exception:  # noqa: BLE001
            log.exception("Air filter notification")

    async def _done(self, eid, wait):
        log.info("%s: air filter switched off (run-on time over)", eid)
        self._drop(wait)
        self._reset(eid)
        last = max(wait.values(), key=lambda w: w["until"])
        mats = f" ({', '.join(last['mats'])})" if last.get("mats") else ""
        self._message("on_filter_off", False, t("🌬️ {printer}: Luftfilter aus", printer=self._names(wait)),
                      t("Der Nachlauf von {minutes} Min. ist vorbei{materials}.",
                        minutes=f"{last.get('min') or 0:g}", materials=mats))
        await self._flush()

    # -- reminder to change the filter -----------------------------------------
    def _reminders_on(self) -> dict:
        """{entity: {printer id: (hours, days)}} of every filter in use, without printers that want no reminder.
        From the settings and not from the running printers: those are missing for a moment while saving."""
        out = {}
        for cfg in self.m.cfg.get("printers", []):
            pid = cfg.get("id")
            eid = self.entity(pid) if pid else ""
            if not eid:
                continue
            users = out.setdefault(eid, {})
            hours, days = _num(cfg.get("filter_change_h"), 0), _num(cfg.get("filter_change_d"), 0)
            if cfg.get("filter_remind") and (hours or days):
                users[pid] = (hours, days)
        return out

    def _runtime_h(self, eid, rec) -> float:
        """Running hours since the last change. The only place that knows where they come from."""
        return (rec["seconds"] + self._run.get(eid, 0)) / 3600

    async def _save_run(self):
        """Once a minute. A failure is only logged, the time is kept for the next try."""
        self._run_saved = time.time()
        async with self._run_lock:
            on = self._reminders_on()
            self._run = {e: s for e, s in self._run.items() if on.get(e)}
            part = dict(self._run)
            if not part:
                return
            try:
                await asyncio.to_thread(maintenance.add_filter_seconds, part)
            except Exception as exc:  # noqa: BLE001
                log.warning("Running time of the air filter could not be saved: %s", exc)
                return
            for e, s in part.items():
                self._run[e] = self._run.get(e, 0) - s

    async def reminders(self) -> list:
        """[{"entity", "printers": [ids], "task"}] of the filters with a reminder; the lowest value of the printers counts."""
        out = []
        async with self._run_lock:
            groups = self._reminders_on()
            recs = await asyncio.to_thread(maintenance.filter_records, [e for e, u in groups.items() if u],
                                           [e for e, u in groups.items() if not u])
            for eid, rec in recs.items():
                hours = min((h for h, _d in groups[eid].values() if h), default=0)
                days = min((d for _h, d in groups[eid].values() if d), default=0)
                run_h, run_d = self._runtime_h(eid, rec), max(0, time.time() - rec["done"]) / 86400
                prog = max(run_h / hours if hours else 0, run_d / days if days else 0)
                if prog < 1 and rec.get("notified"):  # interval was raised: tell again next time
                    await asyncio.to_thread(maintenance.filter_notified, eid, False)
                    rec["notified"] = False
                out.append({"entity": eid, "printers": list(groups[eid]), "task": {
                    "id": maintenance.AIRFILTER, "hours": hours, "days": days, "hours_since": round(run_h, 2),
                    "days_since": round(run_d, 1), "progress": round(prog, 3), "due": prog >= 1,
                    "done_at": rec["done"], "notified": bool(rec.get("notified"))}})
        return out

    async def changed(self, pid) -> list:
        """The filter was changed: start again for all printers that share it. Returns their ids, [] = no reminder here."""
        eid = self.entity(pid)
        users = self._reminders_on().get(eid) or {}
        if pid not in users:
            return []
        async with self._run_lock:
            await asyncio.to_thread(maintenance.filter_done, eid)
            self._run.pop(eid, None)
        return list(users)

    # -- electricity -----------------------------------------------------------
    def _count(self, eid, pids, now, st):
        last = self._last.pop(eid, None)
        if not st["on"]:
            return
        self._last[eid] = now
        if last is None or not 0 < now - last <= MAX_GAP_S:
            return
        if self._reminders_on().get(eid):
            self._run[eid] = self._run.get(eid, 0) + now - last
        users = {}
        for p in pids:
            if p in self.m._jobs:
                users[p] = self.m._jobs[p]
            elif p in self.pending and self.pending[p]["until"] > now:
                users[p] = self.pending[p]["job"]
        for p, job in users.items():
            cfg = self.m._pcfg(p)
            if not cfg.get("filter_energy") or job is None:
                continue
            watts = st["watts"] if st["watts"] is not None else _num(cfg.get("filter_watts"), 0)
            self._wh[job] = self._wh.get(job, 0) + watts * (now - last) / 3600 / len(users)

    async def _flush(self):
        self._flushed = time.time()
        wh, self._wh = self._wh, {}
        price = _num((self.m.cfg.get("costs") or {}).get("electricity_price_per_kwh"), 0)
        for job, value in wh.items():
            if value > 0:
                await asyncio.to_thread(history.add_filter_energy, job, value / 1000, value / 1000 * price)
