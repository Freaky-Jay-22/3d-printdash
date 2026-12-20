"""«Plate busy» after a print: the printer stays «finished – plate busy» until someone confirms
that the plate was cleared (card in the dashboard or button in Home Assistant).
Kept in /data/plate.json so it survives a restart: {printer id: {"since": ts, "status": "finished"}}."""
from __future__ import annotations

import json
import os
import threading
import time

from .config import DATA_DIR

PATH = os.path.join(DATA_DIR, "plate.json")
_lock = threading.Lock()
_data: dict | None = None


def _load() -> dict:
    global _data
    if _data is None:
        try:
            with open(PATH, "r", encoding="utf-8") as fh:
                _data = json.load(fh) or {}
        except (OSError, ValueError):
            _data = {}
    return _data


def _save() -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(_data or {}, fh, indent=2)
    os.replace(tmp, PATH)


def busy(printer_id: str) -> dict | None:
    with _lock:
        return _load().get(printer_id)


def set_busy(printer_id: str, status: str) -> None:
    with _lock:
        _load()[printer_id] = {"since": time.time(), "status": status}
        _save()


def clear(printer_id: str) -> bool:
    with _lock:
        if _load().pop(printer_id, None) is None:
            return False
        _save()
        return True
