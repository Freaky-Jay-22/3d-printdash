"""Minimal Home Assistant REST client (used for smart plugs).

As an add-on the Supervisor token is used automatically. With docker compose,
set HA_URL and HA_TOKEN (long-lived access token).
"""
import json as _json
import re

import httpx

from .notify import ha_api
from .i18n import t

POWER_DOMAINS = ("switch", "light", "input_boolean")
FILTER_DOMAINS = POWER_DOMAINS + ("fan",)  # air filters may also be a fan


class HAError(Exception):
    pass


class PrinterBusy(HAError):
    """Switching off is refused because the printer is printing."""


async def _request(method: str, path: str, **kw):
    base, token = ha_api()
    if not base:
        raise HAError(t("Home Assistant nicht verbunden"))
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.request(method, f"{base}{path}",
                                     headers={"Authorization": f"Bearer {token}"}, **kw)
    except httpx.HTTPError as exc:
        raise HAError(t("Home Assistant nicht erreichbar: {error}", error=exc)) from exc
    if r.status_code == 404:
        raise HAError(t("Entität nicht gefunden"))
    if r.status_code >= 400:
        raise HAError(t("Home Assistant: Fehler {code}", code=r.status_code))
    return r.json()


async def _request_text(method: str, path: str, **kw) -> str:
    base, token = ha_api()
    if not base:
        raise HAError(t("Home Assistant nicht verbunden"))
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.request(method, f"{base}{path}",
                                     headers={"Authorization": f"Bearer {token}"}, **kw)
    except httpx.HTTPError as exc:
        raise HAError(t("Home Assistant nicht erreichbar: {error}", error=exc)) from exc
    if r.status_code >= 400:
        raise HAError(t("Home Assistant: Fehler {code}", code=r.status_code))
    return r.text


def available() -> bool:
    return ha_api()[0] is not None


async def power_entities(states: list | None = None, domains=POWER_DOMAINS) -> list:
    """Switch-like entities for the settings dropdown."""
    states = states if states is not None else await _request("GET", "/states")
    out = []
    for s in states:
        domain = s["entity_id"].split(".", 1)[0]
        if domain in domains:
            out.append({
                "entity_id": s["entity_id"],
                "name": s.get("attributes", {}).get("friendly_name") or s["entity_id"],
                "state": s.get("state"),
            })
    # plugs first (switch domain), then by name
    out.sort(key=lambda e: (not e["entity_id"].startswith("switch."), e["name"].lower()))
    return out


# -- cameras ---------------------------------------------------------------------
async def camera_entities(states: list | None = None) -> list:
    """Camera entities for the settings dropdown (e.g. from a printer integration)."""
    states = states if states is not None else await _request("GET", "/states")
    out = [{"entity_id": s["entity_id"],
            "name": s.get("attributes", {}).get("friendly_name") or s["entity_id"]}
           for s in states if s["entity_id"].startswith("camera.")]
    out.sort(key=lambda e: e["name"].lower())
    return out


def camera_urls(entity_id: str):
    """(stream URL, still image URL, headers) of a HA camera entity, or None."""
    base, token = ha_api()
    if not base or not _ENTITY_ID.match(entity_id or "") or not entity_id.startswith("camera."):
        return None
    return (f"{base}/camera_proxy_stream/{entity_id}", f"{base}/camera_proxy/{entity_id}",
            {"Authorization": f"Bearer {token}"})


# -- energy meters (smart plugs with energy measurement) -------------------------
ENERGY_UNITS = {"wh": 0.001, "kwh": 1.0, "mwh": 1000.0}
_ENTITY_ID = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")


async def energy_sensors(states: list | None = None) -> list:
    """Energy meters (kWh / Wh) for the settings dropdown."""
    states = states if states is not None else await _request("GET", "/states")
    out = []
    for s in states:
        eid = s["entity_id"]
        attrs = s.get("attributes", {})
        unit = str(attrs.get("unit_of_measurement") or "").lower()
        if eid.startswith("sensor.") and (attrs.get("device_class") == "energy" or unit in ENERGY_UNITS):
            out.append({"entity_id": eid, "name": attrs.get("friendly_name") or eid,
                        "state": s.get("state"), "unit": attrs.get("unit_of_measurement")})
    out.sort(key=lambda e: e["name"].lower())
    return out


async def energy_sensor_for(entity_id: str) -> str | None:
    """The energy meter (kWh) of the same device as a smart plug switch, if it has one."""
    return await _device_sensor(entity_id, "energy")


async def power_sensor_for(entity_id: str) -> str | None:
    """The power sensor (W) of the same device as a smart plug switch, if it has one."""
    return await _device_sensor(entity_id, "power")


async def _device_sensor(entity_id: str, device_class: str) -> str | None:
    import json as _json
    if not entity_id or not _ENTITY_ID.match(entity_id) or device_class not in ("energy", "power"):
        return None
    template = ("{% set d = device_id('" + entity_id + "') %}{% set ns = namespace(o=[]) %}"
                "{% if d %}{% for e in device_entities(d) %}"
                "{% if e.startswith('sensor.') and state_attr(e, 'device_class') == '" + device_class + "' %}"
                "{% set ns.o = ns.o + [[e, state_attr(e, 'state_class') or '']] %}"
                "{% endif %}{% endfor %}{% endif %}{{ ns.o | tojson }}")
    try:
        found = _json.loads(await _request_text("POST", "/template", json={"template": template}))
    except (HAError, ValueError):
        return None
    # energy: a running total (total_increasing) is the meter, others may be e.g. "energy today";
    # power: the measurement (active power) first
    best = "total_increasing" if device_class == "energy" else "measurement"
    found.sort(key=lambda x: (x[1] != best, x[0]))
    return found[0][0] if found else None


async def read_energy(entity_id: str) -> float | None:
    """Meter reading in kWh, or None (unknown / unavailable)."""
    try:
        st = await get_state(entity_id)
        value = float(st.get("state"))
    except (HAError, TypeError, ValueError):
        return None
    unit = str((st.get("attributes") or {}).get("unit_of_measurement") or "kWh").lower()
    return value * ENERGY_UNITS.get(unit, 1.0)


POWER_UNITS = {"w": 1.0, "kw": 1000.0, "mw": 0.001}


async def read_power(entity_id: str) -> float | None:
    """Current power in W, or None."""
    try:
        st = await get_state(entity_id)
        value = float(st.get("state"))
    except (HAError, TypeError, ValueError):
        return None
    unit = str((st.get("attributes") or {}).get("unit_of_measurement") or "W").lower()
    return value * POWER_UNITS.get(unit, 1.0)


async def get_state(entity_id: str) -> dict:
    return await _request("GET", f"/states/{entity_id}")


async def set_power(entity_id: str, on: bool, domains=POWER_DOMAINS):
    domain = entity_id.split(".", 1)[0]
    if domain not in domains:
        raise HAError(t("{entity} ist keine schaltbare Entität", entity=entity_id))
    await _request("POST", f"/services/{domain}/turn_{'on' if on else 'off'}",
                   json={"entity_id": entity_id})


# -- Bambu Lab integration (ha-bambulab) entities ------------------------------
# Entity ids depend on the HA language (e.g. German: button.x1c_druck_pausieren),
# so entities are found via the integration and classified by keywords.
KEYWORDS = {
    "pause": ("pause", "pausier"),
    "resume": ("resume", "fortsetz", "weiter", "continue"),
    "stop": ("stop", "abbrech", "cancel", "beend"),
    "light": ("chamber", "kammer"),
}


def _classify(entity: dict) -> str | None:
    text = f"{entity['entity_id']} {entity['name']}".lower()
    domain = entity["entity_id"].split(".", 1)[0]
    if domain == "light":
        return "light" if any(k in text for k in KEYWORDS["light"]) else None
    if domain != "button":
        return None
    for key in ("resume", "pause", "stop"):  # "resume" first: may contain "pause" in names
        if any(k in text for k in KEYWORDS[key]):
            return key
    return None


async def bambu_entities() -> dict:
    """Buttons/lights of the HA Bambu Lab integration plus a best guess per function."""
    ids = None
    try:
        rendered = await _request_text("POST", "/template",
                                       json={"template": "{{ integration_entities('bambu_lab') | tojson }}"})
        import json as _json
        ids = set(_json.loads(rendered))
    except (HAError, ValueError):
        ids = None
    states = await _request("GET", "/states")
    buttons, lights = [], []
    for s in states:
        eid = s["entity_id"]
        if ids is not None and eid not in ids:
            continue
        item = {"entity_id": eid, "name": s.get("attributes", {}).get("friendly_name") or eid,
                "state": s.get("state")}
        if eid.startswith("button."):
            buttons.append(item)
        elif eid.startswith("light."):
            lights.append(item)
    guess = {}
    for item in buttons + lights:
        key = _classify(item)
        if key and key not in guess:
            guess[key] = item["entity_id"]
    return {"buttons": buttons, "lights": lights, "guess": guess,
            "filtered": ids is not None}


async def press(entity_id: str):
    domain = entity_id.split(".", 1)[0]
    services = {"button": "press", "input_button": "press", "script": "turn_on",
                "switch": "turn_on", "scene": "turn_on"}
    if domain not in services:
        raise HAError(t("{entity} kann nicht ausgelöst werden (erwartet button.…, script.… o. ä.)", entity=entity_id))
    await _request("POST", f"/services/{domain}/{services[domain]}", json={"entity_id": entity_id})


async def set_light(entity_id: str, on: bool):
    domain = entity_id.split(".", 1)[0]
    if domain not in ("light", "switch"):
        raise HAError(t("{entity} ist kein Licht", entity=entity_id))
    await _request("POST", f"/services/{domain}/turn_{'on' if on else 'off'}",
                   json={"entity_id": entity_id})


# -- cover image (print preview) of the Bambu Lab integration ------------------
COVER_WORDS = ("cover", "titelbild", "vorschau", "preview")


async def bambu_images() -> list:
    """image.* entities of the Bambu Lab integration (cover image first)."""
    try:
        import json as _json
        rendered = await _request_text("POST", "/template",
                                       json={"template": "{{ integration_entities('bambu_lab') | tojson }}"})
        ids = set(_json.loads(rendered))
    except (HAError, ValueError):
        ids = None
    states = await _request("GET", "/states")
    out = []
    for s in states:
        eid = s["entity_id"]
        if not eid.startswith("image.") or (ids is not None and eid not in ids):
            continue
        name = s.get("attributes", {}).get("friendly_name") or eid
        out.append({"entity_id": eid, "name": name,
                    "cover": any(w in f"{eid} {name}".lower() for w in COVER_WORDS)})
    out.sort(key=lambda x: not x["cover"])
    return out


async def get_image(entity_id: str) -> tuple[bytes, str] | None:
    """Current picture of an image entity via the HA image proxy."""
    base, token = ha_api()
    if not base:
        return None
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.get(f"{base}/image_proxy/{entity_id}",
                                 headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError:
        return None
    if r.status_code != 200 or not r.content:
        return None
    return r.content, r.headers.get("content-type", "image/png")



# -- print weight of the Bambu Lab integration (cloud prints) ------------------------
WEIGHT_WORDS = ("print_weight", "print weight", "gewicht_des_drucks", "gewicht des drucks", "druckgewicht")
_TRAY = re.compile(r"ams\s*(\d+)\s*tray\s*(\d+)", re.I)


async def bambu_print_weight(serial: str = "") -> dict | None:
    """Filament weight of the current print from the HA Bambu Lab integration.
    The integration knows it for prints sent through the Bambu cloud (the print file is
    then not on the printer's SD card). Returns {"weight_g", "slots": {slot: g}} or None."""
    import json as _json
    template = ("{% set ns = namespace(o=[]) %}{% for e in integration_entities('bambu_lab') %}"
                "{% if e.startswith('sensor.') and state_attr(e, 'device_class') == 'weight' %}"
                "{% set d = device_id(e) %}"
                "{% set ns.o = ns.o + [{'id': e, 'serial': (device_attr(d, 'serial_number') if d else '') or ''}] %}"
                "{% endif %}{% endfor %}{{ ns.o | tojson }}")
    try:
        found = _json.loads(await _request_text("POST", "/template", json={"template": template}))
    except (HAError, ValueError):
        return None
    serial = (serial or "").strip().lower()

    def rank(c):
        sid = str(c.get("serial") or "").lower()
        mine = (serial and sid == serial) or (serial and serial in c["id"].lower())
        named = any(w in c["id"].lower() for w in WEIGHT_WORDS)
        return (not mine, not named)
    found.sort(key=rank)
    for c in found:
        sid = str(c.get("serial") or "").lower()
        if serial and sid and sid != serial and serial not in c["id"].lower():
            continue  # sensor of another printer
        try:
            st = await get_state(c["id"])
        except HAError:
            continue
        attrs = st.get("attributes") or {}
        slots = {}
        for key, value in attrs.items():
            m = _TRAY.search(str(key))
            try:
                g = float(value)
            except (TypeError, ValueError):
                continue
            if m and g > 0:
                slots[(int(m.group(1)) - 1) * 4 + int(m.group(2))] = g
            elif "ext" in str(key).lower() and g > 0:
                slots["Ext"] = g
        try:
            total = float(st.get("state"))
        except (TypeError, ValueError):
            total = 0
        if not (total > 0 or slots) or not (any(w in c["id"].lower() for w in WEIGHT_WORDS) or slots):
            continue
        return {"weight_g": round(total or sum(slots.values()), 2), "slots": slots, "entity": c["id"]}
    return None


# -- climate sensors for the filament tab ----------------------------------------
async def climate_sensors() -> dict:
    """Temperature, humidity and battery sensors.
    Battery is checked first so 'Feuchtigkeitssensor Batterie' is not listed as humidity;
    the battery list additionally offers every other %-sensor, in case one is mis-tagged."""
    states = await _request("GET", "/states")
    temps, hums, bats, other_pct = [], [], [], []
    vocs, co2s, pms, press = [], [], [], []
    for s in states:
        eid = s["entity_id"]
        if not eid.startswith("sensor."):
            continue
        attrs = s.get("attributes", {})
        dc = attrs.get("device_class")
        unit = attrs.get("unit_of_measurement")
        name = attrs.get("friendly_name") or eid
        text = f"{eid} {name}".lower()
        item = {"entity_id": eid, "name": name, "state": s.get("state"), "unit": unit}
        is_battery = dc == "battery" or (unit == "%" and any(w in text for w in ("batt", "akku")))
        if is_battery:
            bats.append(item)
        elif dc == "temperature" or unit in ("°C", "°F"):
            temps.append(item)
        elif dc == "humidity" or (unit == "%" and any(w in text for w in ("humid", "feucht"))):
            hums.append(item)
            other_pct.append(item)
        elif dc in ("volatile_organic_compounds", "volatile_organic_compounds_parts") or unit == "ppb" \
                or "voc" in text:
            vocs.append(item)
        elif dc == "carbon_dioxide" or "co2" in text:
            co2s.append(item)
        elif dc in ("pm25", "pm1", "pm10") or any(w in text for w in ("pm2", "pm1", "feinstaub", "particulate")):
            pms.append(item)
        elif dc in ("atmospheric_pressure", "pressure") or unit in ("hPa", "mbar", "kPa", "inHg", "psi"):
            press.append(item)
        elif unit == "%":
            other_pct.append(item)
    key = lambda x: x["name"].lower()  # noqa: E731
    temps.sort(key=key)
    hums.sort(key=key)
    bats.sort(key=key)
    other_pct.sort(key=key)
    for lst in (vocs, co2s, pms, press):
        lst.sort(key=key)
    return {"temperature": temps, "humidity": hums, "battery": bats + other_pct,
            "voc": vocs, "co2": co2s, "pm25": pms, "pressure": press}


async def sensor_values(entity_ids: list) -> dict:
    out = {}
    for eid in {e for e in entity_ids if e}:
        try:
            s = await _request("GET", f"/states/{eid}")
            out[eid] = {"state": s.get("state"),
                        "unit": s.get("attributes", {}).get("unit_of_measurement")}
        except HAError as exc:
            out[eid] = {"state": None, "error": str(exc)}
    return out


# -- entity registry (websocket) and the Elegoo integration --------------------------------
_registry_cache: dict = {}


def _ws_url() -> str | None:
    base, _ = ha_api()
    if not base:
        return None
    if base.startswith("http://supervisor/core"):
        return "ws://supervisor/core/websocket"
    root = base[:-4] if base.endswith("/api") else base
    return root.replace("https://", "wss://").replace("http://", "ws://") + "/api/websocket"


async def registry_entries(platform: str) -> list:
    """Entity registry entries of one integration: entity_id, unique_id, device_id (cached 2 min).
    The unique_id does not depend on the language of Home Assistant, the entity_id does."""
    import time as _time
    import websockets
    hit = _registry_cache.get(platform)
    if hit and _time.time() - hit[0] < 120:
        return hit[1]
    url, (_, token) = _ws_url(), ha_api()
    if not url:
        raise HAError(t("Home Assistant nicht verbunden"))
    try:
        async with websockets.connect(url, open_timeout=10, max_size=32 * 1024 * 1024) as ws:
            await ws.recv()  # auth_required
            await ws.send(_json.dumps({"type": "auth", "access_token": token}))
            if _json.loads(await ws.recv()).get("type") != "auth_ok":
                raise HAError(t("Home Assistant: Anmeldung abgelehnt"))
            await ws.send(_json.dumps({"id": 1, "type": "config/entity_registry/list"}))
            while True:
                msg = _json.loads(await ws.recv())
                if msg.get("id") == 1:
                    break
    except HAError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HAError(t("Home Assistant nicht erreichbar: {error}", error=exc)) from exc
    entries = [{"entity_id": e.get("entity_id"), "unique_id": str(e.get("unique_id") or ""),
                "device_id": e.get("device_id")}
               for e in msg.get("result") or [] if e.get("platform") == platform and not e.get("disabled_by")]
    _registry_cache[platform] = (_time.time(), entries)
    return entries


ELEGOO_PLATFORM = "elegoo_printer"


async def elegoo_devices() -> list:
    """Printers of the Elegoo integration: [{machine_id, device_id, name}]."""
    entries = await registry_entries(ELEGOO_PLATFORM)
    # unique_id = <machine id>_<key>; per device the shortest candidate is the machine id
    # ("…_target_nozzle_temp" also ends with "_nozzle_temp")
    per_device: dict = {}
    for e in entries:
        uid = e["unique_id"]
        for key in ("_print_status", "_nozzle_temp"):
            if uid.endswith(key):
                mid = uid[: -len(key)]
                dev = e.get("device_id") or mid
                if dev not in per_device or len(mid) < len(per_device[dev]):
                    per_device[dev] = mid
    found = {mid: (None if dev == mid else dev) for dev, mid in per_device.items()}
    out = []
    for mid, dev in found.items():
        name = mid
        if dev:
            try:
                name = (await _request_text("POST", "/template", json={
                    "template": "{{ device_attr('" + dev + "', 'name_by_user') or device_attr('" + dev + "', 'name') }}"})).strip() or mid
            except HAError:
                pass
        out.append({"machine_id": mid, "device_id": dev, "name": name})
    return out


async def elegoo_entities(machine_id: str) -> dict:
    """key → entity_id for one printer of the Elegoo integration (key = unique_id without the machine id)."""
    prefix = machine_id + "_"
    return {e["unique_id"][len(prefix):]: e["entity_id"]
            for e in await registry_entries(ELEGOO_PLATFORM) if e["unique_id"].startswith(prefix)}


async def states_of(entity_ids: list) -> dict:
    """State, unit, brand and file name of many entities with one request: {entity_id: {s, u, b, f}}."""
    if not entity_ids:
        return {}
    ids = _json.dumps(list(entity_ids))
    template = ("{% set ns = namespace(o={}) %}{% for e in " + ids + " %}"
                "{% set ns.o = dict(ns.o, **{e: {'s': states(e), 'u': state_attr(e, 'unit_of_measurement'), "
                "'b': state_attr(e, 'brand'), 'f': state_attr(e, 'filename')}}) %}{% endfor %}{{ ns.o | tojson }}")
    return _json.loads(await _request_text("POST", "/template", json={"template": template}))
