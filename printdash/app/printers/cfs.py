"""Creality CFS on Klipper (rooted K1 series): which filament is in which slot.

Creality's Klipper keeps the CFS state in the "box" object, with one entry per unit (T1 .. T4)
and parallel lists of four values:
  state          "connect" when the unit is there, "None" otherwise
  material_type  catalog code such as "D01001" (-1 = none)
  color_value    "0RRGGBB" (-1 = none)
  remain_len     remaining filament in percent (0-100, -1 = unknown)
Field formats checked against the output of a K1 Max with two CFS units (box version 1.1.3).
  filament       letter of the slot that is loaded ("A" .. "D"), "None" when nothing is loaded
  temperature / dry_and_humidity   climate inside the unit (°C / %)
"""
import re

# last five digits of the catalog code ("D01001" -> "01001"). The plain type (PLA, PA ...) is always part of
# the name, so spools and prices are found.
MATERIALS = {
    "01001": "Hyper PLA", "02001": "Hyper PLA-CF", "03001": "Hyper ABS", "04001": "CR-PLA",
    "05001": "CR-Silk PLA", "06001": "CR-PETG", "06002": "Hyper PETG", "07001": "CR-ABS",
    "08001": "Ender-PLA", "09001": "EN-PLA Plus", "09002": "Ender Fast PLA", "10001": "HP-TPU",
    "11001": "CR-Nylon PA", "13001": "CR-PLA Carbon", "14001": "CR-PLA Matte", "15001": "CR-PLA Fluo",
    "16001": "CR-TPU", "17001": "CR-Wood PLA", "18001": "HP Ultra PLA", "19001": "HP-ASA",
    "00001": "PLA", "00002": "PLA-Silk", "00003": "PETG", "00004": "ABS", "00005": "TPU",
    "00006": "PLA-CF", "00007": "ASA", "00008": "PA", "00009": "PA-CF", "00010": "BVOH",
    "00011": "PVA", "00012": "HIPS", "00013": "PET-CF", "00014": "PETG-CF", "00015": "PA6-CF",
    "00016": "PAHT-CF", "00017": "PPS", "00018": "PPS-CF", "00019": "PP", "00020": "PET",
    "00021": "PC",
}


def detect(objects: list) -> bool:
    return "box" in objects


def _at(unit: dict, key: str, i: int) -> str:
    values = unit.get(key)
    value = values[i] if isinstance(values, list) and i < len(values) else None
    text = str(value if value is not None else "").strip()
    return "" if text.lower() in ("-1", "none") else text


def _color(value: str):
    m = re.fullmatch(r"(?:#|0)?([0-9a-fA-F]{6})", value)
    return "#" + m.group(1).lower() if m else None


def _material(code: str) -> str:
    if not code:
        return ""
    return MATERIALS.get(code[-5:], code) if len(code) == 6 else code


def _remain(value: str):
    try:
        v = float(value)
    except ValueError:
        return None
    return round(v) if 0 <= v <= 100 else None


def filaments(box: dict) -> list:
    """Slots of all connected CFS units, in the app's format (slot 1 .. 16)."""
    out = []
    for n in range(1, 5):
        unit = (box or {}).get(f"T{n}")
        if not isinstance(unit, dict) or unit.get("state") != "connect":
            continue
        loaded = str(unit.get("filament") or "").strip().upper()
        for i in range(4):
            material = _material(_at(unit, "material_type", i))
            out.append({
                "uid": None,
                "slot": (n - 1) * 4 + i + 1,
                "type": material,
                "color": _color(_at(unit, "color_value", i)) if material else None,
                "vendor": "",
                "active": loaded == "ABCD"[i],
                "remain": _remain(_at(unit, "remain_len", i)) if material else None,
            })
    return out


def climate(box: dict) -> list:
    """Temperature and humidity of all connected units, shown like the AMS of a Bambu printer."""
    units = [(n, (box or {}).get(f"T{n}")) for n in range(1, 5)]
    units = [(n, u) for n, u in units if isinstance(u, dict) and u.get("state") == "connect"]
    return [{"name": f"CFS {n}" if len(units) > 1 else "CFS", "temp": _number(u.get("temperature")),
             "hum": _number(u.get("dry_and_humidity")), "hum_level": None} for n, u in units]


def _number(value):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if 0 <= v <= 100 else None
