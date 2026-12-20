"""Interface for the 3D-PrintDash integration in Home Assistant.

The integration reads one summary (`/api/ha/v1/summary`) instead of the data of the interface, so
changes to the interface do not break it. Access with its own key (Bearer token), so no password has
to be stored in Home Assistant. On Home Assistant OS the app announces itself to the Supervisor
("discovery"); Home Assistant then offers to set up the integration with address and key filled in.
"""
import hmac
import logging
import os
import secrets
import socket

import httpx

from . import config as config_store

log = logging.getLogger("printdash.ha_api")

API_VERSION = 1
SERVICE = "printdash"   # discovery service = domain of the integration
PORT = 8090


def token(cfg: dict) -> str:
    """The key of the integration; created on first use and kept in the settings."""
    h = cfg.setdefault("ha_api", {})
    if not h.get("token"):
        h["token"] = secrets.token_urlsafe(32)
        config_store.save(cfg)
    return h["token"]


def instance(cfg: dict) -> str:
    """Stable id of this installation, so Home Assistant recognises it again (also with a new address)."""
    h = cfg.setdefault("ha_api", {})
    if not h.get("instance"):
        h["instance"] = secrets.token_hex(8)
        config_store.save(cfg)
    return h["instance"]


def renew(cfg: dict) -> str:
    cfg.setdefault("ha_api", {})["token"] = secrets.token_urlsafe(32)
    config_store.save(cfg)
    return cfg["ha_api"]["token"]


def check(cfg: dict, header: str) -> bool:
    """True for "Authorization: Bearer <key of the integration>"."""
    stored = (cfg.get("ha_api") or {}).get("token")
    if not stored or not header or not header.lower().startswith("bearer "):
        return False
    return hmac.compare_digest(header[7:].strip().encode(), stored.encode())


def _file_label(name):
    if not name:
        return None
    from .manager import file_label
    return file_label(name)


def _printer(st: dict, cam_names: dict | None = None, room_names: dict | None = None) -> dict:
    """One printer as the integration sees it: only stable, documented fields."""
    temps = [{"name": t.get("label"), "current": t.get("cur"), "target": t.get("target"),
              "active": bool(t.get("active"))} for t in st.get("temps") or []]
    job = st.get("job") or {}
    power = st.get("power") or {}
    control = st.get("control")  # Bambu: monitor | direct | ha; other printers: None = full control
    return {
        "id": st.get("id"),
        "name": st.get("name"),
        "type": st.get("type"),
        "model": st.get("model"),
        "online": bool(st.get("online")),
        "state": st.get("state"),
        "progress": st.get("progress"),
        "remaining_s": st.get("remaining_s"),
        "elapsed_s": st.get("elapsed_s"),
        "file": st.get("filename") or None,
        "file_label": _file_label(st.get("filename")),   # without .gcode / .3mf, for display
        "layer": st.get("layer"),
        "total_layers": st.get("total_layers"),
        "temperatures": temps,
        "error": st.get("error"),
        "light": st.get("light"),
        "power_w": power.get("watts"),
        "has_power": st.get("power") is not None,   # a socket is set up in 3D-PrintDash
        "power_on": power.get("on"),                 # None = unknown
        # key changes with every new print; thumb = a preview image is available (/api/printers/<id>/thumbnail)
        "job": {"key": job.get("key"), "thumb": bool(job.get("thumb")), "weight_g": job.get("weight_g"),
                "cost": job.get("cost")} if job else None,
        "filaments": [{"slot": f.get("slot"), "material": f.get("type") or None, "color": f.get("color"),
                       "vendor": f.get("vendor") or None, "remain": f.get("remain"), "active": bool(f.get("active"))}
                      for f in st.get("filaments") or []],
        "ams": [{"name": a.get("name"), "temperature": a.get("temp"), "humidity": a.get("hum")}
                for a in st.get("ams") or []],
        # the printer's own camera first, then external cameras assigned to it
        "cameras": [{"id": c, "name": (cam_names or {}).get(c) or c} for c in st.get("cameras") or []],
        "can_control": control in (None, "direct", "ha"),
        # room/group set in 3D-PrintDash (name), None = none
        "room": (room_names or {}).get(st.get("room")) or None,
        "web_url": st.get("web_url"),   # web interface of the printer (Fluidd, Mainsail …), None = none
        # something lies on the plate after a print until it is confirmed (POST /api/printers/<id>/plate_clear)
        "plate_busy": bool(st.get("plate_busy")),
        # filament dryer at the printer (Flashforge VDS with OpenCreator): chambers with state, temperature,
        # humidity and minutes left; None = no dryer
        "dryer": [{"id": c.get("id"), "state": c.get("state"), "temperature": c.get("temp"),
                   "humidity": c.get("hum"), "remaining_min": c.get("left_min")}
                  for c in (st.get("dryer") or {}).get("chambers") or []] if st.get("dryer") else None,
    }


def summary(state: dict, version: str, inventory: dict | None = None, instance_id: str = "") -> dict:
    cams = state.get("cameras") or []
    names = {c.get("id"): c.get("name") for c in cams}
    rooms = {r.get("id"): r.get("name") for r in state.get("room_groups") or [] if r.get("name")}
    out = {"api": API_VERSION, "version": version, "instance": instance_id,
           "printers": [_printer(p, names, rooms) for p in state.get("printers") or []],
           # external cameras not assigned to a printer
           "cameras": [{"id": c.get("id"), "name": c.get("name") or c.get("id")}
                       for c in cams if not c.get("printer_id")]}
    out["farm"] = farm(out["printers"])
    if inventory is not None:
        out["filament"] = inventory
    return out


def farm(printers: list) -> dict:
    """All printers at a glance: «ok» or «attention» (plate to clear, error, paused, offline)."""
    count = lambda cond: sum(1 for p in printers if cond(p))  # noqa: E731
    out = {
        "printing": count(lambda p: p["state"] in ("printing", "preparing")),
        "plate_busy": count(lambda p: p["plate_busy"]),
        "error": count(lambda p: bool(p["error"]) or p["state"] in ("error", "failed")),
        "paused": count(lambda p: p["state"] == "paused"),
        "offline": count(lambda p: not p["online"]),
        "ready": count(lambda p: p["online"] and not p["plate_busy"] and not p["error"]
                       and p["state"] in ("idle", "finished", "cancelled")),
        "total": len(printers),
    }
    out["status"] = "attention" if out["plate_busy"] or out["error"] or out["paused"] else "ok"
    return out


async def announce(cfg: dict) -> None:
    """Home Assistant OS: tell the Supervisor where 3D-PrintDash is, so Home Assistant offers the
    integration. Without Supervisor (Docker) nothing happens."""
    sup = os.environ.get("SUPERVISOR_TOKEN")
    if not sup:
        return
    body = {"service": SERVICE, "config": {"host": socket.gethostname(), "port": PORT, "token": token(cfg)}}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post("http://supervisor/discovery", json=body,
                                  headers={"Authorization": f"Bearer {sup}"})
        if r.status_code >= 400:
            log.info("Home Assistant discovery not accepted (%s): %s", r.status_code, r.text[:200])
        else:
            log.info("Announced to Home Assistant for the 3D-PrintDash integration")
    except httpx.HTTPError as exc:
        log.info("Home Assistant discovery not possible: %s", exc)
