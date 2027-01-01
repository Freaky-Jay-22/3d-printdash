"""Maintenance reminders per printer: cleaning, lubrication and the filter inside the printer.

Each task is due after a number of print hours (from the history) and/or days since it
was last marked as done. Intervals are printer settings (0 = off):
  maint_clean_h, maint_clean_d, maint_lube_h, maint_lube_d, maint_filter_h, maint_filter_d
The time of the last "done" lives in /data/maintenance.json.

The external air filter (airfilter.py) keeps its running time in the same file, one entry per
filter and not per printer: "filter:<entity id>": {"done": ts, "seconds": s, "notified": bool}.
"""
import json
import math
import os
import threading
import time

from . import history
from .config import DATA_DIR

PATH = os.path.join(DATA_DIR, "maintenance.json")
# id, default hours, default days
TASKS = (("clean", 100, 0), ("lube", 300, 0), ("filter", 0, 0))
OPTIONAL = ("filter",)     # switched off: forget the count, it starts at 0 when switched on again
AIRFILTER = "airfilter"    # task id of the external air filter, not one of TASKS
_lock = threading.Lock()


def _load() -> dict:
    try:
        with open(PATH, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(data: dict) -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
    os.replace(tmp, PATH)


def intervals(pcfg: dict) -> list:
    out = []
    for tid, dh, dd in TASKS:
        h = pcfg.get(f"maint_{tid}_h")
        d = pcfg.get(f"maint_{tid}_d")
        h = dh if h is None or h == "" else float(h or 0)
        d = dd if d is None or d == "" else float(d or 0)
        if h > 0 or d > 0:
            out.append((tid, h, d))
    return out


def status(printers: list, now: float | None = None) -> dict:
    """{printer_id: [{id, hours, days, hours_since, days_since, progress, due, done_at}]}.
    A task seen for the first time starts counting now (old history does not make it due)."""
    now = now or time.time()
    out = {}
    with _lock:
        data = _load()
        changed = False
        for p in printers:
            pid = p.get("id")
            if not pid:
                continue
            tasks = []
            wanted = intervals(p)
            if not isinstance(data.get(pid, {}), dict):  # damaged file
                del data[pid]
            for tid in OPTIONAL:
                if tid in data.get(pid, {}) and tid not in [w[0] for w in wanted]:
                    del data[pid][tid]
                    changed = True
            for tid, h, d in wanted:
                rec = data.setdefault(pid, {}).setdefault(tid, {})
                if not isinstance(rec, dict) or not isinstance(rec.get("done"), (int, float)):
                    rec = data[pid][tid] = {"done": now}
                    changed = True
                hours_since = history.print_seconds(pid, rec["done"], now) / 3600
                days_since = (now - rec["done"]) / 86400
                prog = max(hours_since / h if h else 0, days_since / d if d else 0)
                tasks.append({"id": tid, "hours": h, "days": d, "hours_since": round(hours_since, 1),
                              "days_since": round(days_since, 1), "progress": round(prog, 3),
                              "due": prog >= 1, "done_at": rec["done"], "notified": rec.get("notified", False)})
            out[pid] = tasks
        if changed:
            _save(data)
    return out


def mark_done(printer_id: str, task_id: str, now: float | None = None) -> None:
    with _lock:
        data = _load()
        data.setdefault(printer_id, {})[task_id] = {"done": now or time.time(), "notified": False}
        _save(data)


def mark_notified(printer_id: str, task_id: str) -> None:
    with _lock:
        data = _load()
        data.setdefault(printer_id, {}).setdefault(task_id, {"done": time.time()})["notified"] = True
        _save(data)


# -- external air filter: running time per filter ------------------------------------
def _filter_rec(data: dict, entity: str, now: float) -> tuple:
    """(entry of this filter, True if it had to be created). A damaged entry starts again."""
    key = f"filter:{entity}"
    rec = data.get(key)
    if isinstance(rec, dict) and all(
            isinstance(rec.get(k), (int, float)) and math.isfinite(rec[k]) and rec[k] >= 0 for k in ("done", "seconds")):
        return rec, False
    data[key] = {"done": now, "seconds": 0, "notified": False}
    return data[key], True


def filter_records(active: list, off: list, now: float | None = None) -> dict:
    """{entity: entry} of the filters with a reminder, new ones start at 0. The filters in `off`
    are in use without a reminder: their count is dropped. Filters nobody uses are kept."""
    now = now or time.time()
    with _lock:
        data = _load()
        changed = any([data.pop(f"filter:{e}", None) is not None for e in off])
        out = {}
        for e in active:
            rec, new = _filter_rec(data, e, now)
            changed = changed or new
            out[e] = dict(rec)
        if changed:
            _save(data)
    return out


def add_filter_seconds(seconds: dict) -> None:
    """Add running time: {entity: seconds}."""
    with _lock:
        data = _load()
        for e, s in seconds.items():
            _filter_rec(data, e, time.time())[0]["seconds"] += s
        _save(data)


def filter_done(entity: str) -> None:
    with _lock:
        data = _load()
        data[f"filter:{entity}"] = {"done": time.time(), "seconds": 0, "notified": False}
        _save(data)


def filter_notified(entity: str, value: bool = True) -> bool:
    """Remember that the message was sent. True only for the call that changed it."""
    with _lock:
        data = _load()
        rec, _new = _filter_rec(data, entity, time.time())
        if bool(rec.get("notified")) == value:
            return False
        rec["notified"] = value
        _save(data)
    return True
