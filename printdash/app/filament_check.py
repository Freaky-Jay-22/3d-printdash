"""Filament check in the print dialog: is there enough filament on the chosen spool?

Only a hint, a print can always be started. Better no statement than a wrong one: when it is not certain
which slot a filament of the file uses, only the total is given.
"""
from . import filament

LOW_G = 10            # less than this left after the print = "low"
DEFAULT_SPOOL_G = 1000


def enabled(cfg: dict) -> bool:
    """Setting "check filament before printing"; configurations without the value count as on."""
    return (cfg.get("filament") or {}).get("check_before_print") is not False


def slot_of(printer_type: str, system: str | None, slots: list, kind: str, fid: int,
            use_ams: bool, ams_map: dict) -> str | None:
    """Slot (as text) that filament number fid of the file is printed from, None = not certain."""
    if printer_type == "bambu":
        if kind == "3mf" and use_ams:
            chosen = str(ams_map.get(str(fid), ams_map.get(fid, fid)))
            return filament.EXTERNAL_SLOT if chosen.lower() == "ext" else chosen
        if kind == "3mf" or all(str(f.get("slot")) == filament.EXTERNAL_SLOT for f in slots):
            return filament.EXTERNAL_SLOT
        return None   # plain G-code on a printer with AMS
    if system in ("snapmaker", "afc"):
        # filament 1 = tool T0. (The Snapmaker U1 can redirect tools, but goes back to this order after
        # each print.) CFS and Qidi Box decide on the printer which slot a tool uses: not certain.
        slot = f"T{fid - 1}"
        return slot if any(str(f.get("slot")) == slot for f in slots) else None
    return None


def remaining(item: dict | None, fil: dict | None, printer_type: str = "") -> tuple[float | None, str | None]:
    """(grams left on the spool in a slot, "stock" | "printer"), (None, None) = unknown."""
    opened = bool(item) and item.get("condition") == "angefangen"
    stock = filament.item_weight_g(item) if item and not (opened and item.get("remaining_g") is None) else None
    if stock is not None and opened:
        return stock, "stock"
    left, source = _printer_left(item, fil, printer_type)
    # "new" in the inventory, but the printer knows better: the smaller value. Of several equal spools one counts
    if stock is not None and (left is None or stock <= left):
        return stock, "stock"
    return left, source


def _printer_left(item: dict | None, fil: dict | None, printer_type: str) -> tuple[float | None, str | None]:
    """Remaining grams as reported by the printer."""
    fil = fil or {}
    if not fil.get("type"):
        return None, None
    if fil.get("weight_g") is not None:   # AFC reports grams; 0 = never set
        return (float(fil["weight_g"]), "printer") if fil["weight_g"] > 0 else (None, None)
    percent = fil.get("remain")
    if percent is None or (printer_type == "bambu" and percent == 0 and not fil.get("uid")):
        return None, None   # Bambu printers report 0 % for spools without RFID
    full = (item or {}).get("spool_g") or fil.get("spool_g") or DEFAULT_SPOOL_G
    return float(percent) / 100 * float(full), "printer"


def level(need: float, left: float | None) -> str:
    if left is None:
        return "unknown"
    rest = round(left - need, 2)
    return "short" if rest < 0 else "low" if rest < LOW_G else "ok"


def _with_backup(need: float, left: float, slots: list, spare: dict) -> tuple[float, dict | None]:
    """The backup spools take over what the chosen spool lacks. Returns (grams left at the end, backup or None).
    spare: {slot: [grams nobody has claimed yet or None, source]}; what is used here is taken off."""
    rest = left - need
    slots = [s for s in slots if s in spare]
    if not slots or level(need, left) == "ok":
        return rest, None
    known = [s for s in slots if spare[s][0] is not None]
    unknown = [s for s in slots if spare[s][0] is None]
    asked, given, free, missing = [], {s: spare[s][0] for s in known}, 0.0, -rest
    for s in known:
        if rest + free >= LOW_G:
            break
        asked.append(s)
        free += spare[s][0]
        take = min(max(missing, 0), spare[s][0])
        spare[s][0] -= take
        missing -= take
    if unknown and round(rest + free, 2) < LOW_G:
        return rest + free, {"slots": unknown, "free_g": None, "source": None}
    if rest >= 0 and round(rest + free, 2) < LOW_G:
        return rest, None   # enough on its own, the backup does not change "almost empty"
    asked = [s for s in asked if given[s] > 0] or asked
    printer = any(spare[s][1] == "printer" for s in asked)
    return rest + free, {"slots": asked, "free_g": round(free, 1), "source": "printer" if printer else "stock"}


def check(needs: dict, slots: list, items: list, printer_type: str, system: str | None = None,
          kind: str = "gcode", use_ams: bool = False, ams_map: dict | None = None,
          backups: dict | None = None) -> dict:
    """needs: see uploads.filament_needs(). slots: loaded filaments after filament.match() (with item_id).
    backups: {slot: [slots of its backup spools]}, see backup_slots() of the printers.
    Returns {"rows": [one per used slot], "total_g": only when the slots are not certain}."""
    used = [f for f in needs.get("filaments") or [] if f.get("g") != 0]
    where = {f["id"]: slot_of(printer_type, system, slots, kind, f["id"], use_ams, ams_map or {}) for f in used}
    if not used or None in where.values():
        known = bool(used) and all(f.get("g") is not None for f in used)
        total = sum(f["g"] for f in used) if known else needs.get("total_g")
        return {"rows": [], "total_g": round(total, 1) if total else None}
    by_slot, by_id = {str(f.get("slot")): f for f in slots}, {i["id"]: i for i in items}
    groups = {}
    for f in used:
        groups.setdefault(where[f["id"]], []).append(f)

    def left_in(slot):
        fil = by_slot.get(slot)
        return remaining(by_id.get((fil or {}).get("item_id")), fil, printer_type)

    # what the backup spools can give: a spool this print needs itself only what is left of it afterwards
    spare = {}
    for slot in {s for others in (backups or {}).values() for s in others}:
        if (by_slot.get(slot) or {}).get("type"):
            left, source = left_in(slot)
            own = [f.get("g") for f in groups.get(slot, [])]
            spare[slot] = [None if left is None or None in own else max(left - sum(own), 0), source]
    rows = []
    for slot, fils in groups.items():
        if any(f.get("g") is None for f in fils):
            continue   # the file does not say how much it needs
        need = sum(f["g"] for f in fils)
        left, source = left_in(slot)
        others = (backups or {}).get(slot) or []
        if left is None:
            named = [s for s in others if s in spare]
            after, stage = None, "unknown"
            backup = {"slots": named, "free_g": None, "source": None} if named else None
        else:
            after, backup = _with_backup(need, left, others, spare)
            stage = "low" if backup and backup["free_g"] is None else level(0, after)
        rows.append({
            "slot": slot, "filaments": [{k: f.get(k) for k in ("id", "type", "color")} for f in fils],
            "need_g": round(need, 1), "left_g": None if left is None else round(left, 1), "source": source,
            "level": stage, "after_g": None if after is None else round(after, 1), "backup": backup,
        })
    return {"rows": rows, "total_g": None}
