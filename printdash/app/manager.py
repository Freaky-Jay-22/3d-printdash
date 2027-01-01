"""Owns printers and cameras, watches state changes, writes history, notifies."""
import asyncio
import logging
import re
import time
from urllib.parse import urlsplit

from . import config as config_store
from . import airfilter, bedcheck, c5ai, costs, filament, ha, history, i18n, maintenance, notify, plate, rooms, spoolman, system, timelapse
from .i18n import t
from .camera import CameraHub, clean_orient
from .printers import ACTIVE_STATES, PrinterError, create

log = logging.getLogger("printdash.manager")

END_STATUS = {"finished": "finished", "failed": "failed", "cancelled": "cancelled",
              "error": "failed", "idle": "unknown"}
NOTIFY_HMS = ("fatal", "serious", "common")
GHOST_JOB_S = 120  # active phases without a file up to this long are not saved as prints
DISPLAY_REPEAT_S = 600   # the same text on the printer display is reported again after this time at the earliest
DISPLAY_MAX = 200
C5AI_PAUSE_S = 120       # Creator 5 AI also writes its warning to the display: no second message for this long
META_STATES = ("preparing", "printing", "paused", "finished", "failed", "cancelled")


def file_stem(name) -> str:
    """Comparable job name: no folder/extension, spaces/underscores ignored."""
    base = str(name or "").rsplit("/", 1)[-1]
    base = re.sub(r"(\.gcode)?\.(3mf|gcode|bgcode)$", "", base, flags=re.I)
    return re.sub(r"[\s_]+", "", base).lower()



_FILE_EXT = re.compile(r"\.(gcode\.3mf|gcode|gco|bgcode|3mf)$", re.I)


def file_label(name: str) -> str:
    """File name for messages, without .gcode / .3mf / .bgcode."""
    return _FILE_EXT.sub("", name or "") or (name or "")


def _int_or_none(value):
    try:
        n = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    return n if 0 < n < 1000 else None

class Manager:
    def __init__(self):
        self.cfg = config_store.load()
        i18n.set_lang(self.cfg)
        self.printers = {}
        self.cameras: dict[str, CameraHub] = {}
        self._prev = {}
        self._bed_hits: dict[str, int] = {}  # matching «empty bed» checks in a row
        self._jobs = {}
        self._hms_seen = {}
        self._display = {}       # printer id -> {text, sent{text without numbers: time}}; kept when printers are reloaded
        self.c5ai_at = {}        # printer id -> time of the last Creator 5 AI message
        self.c5ai = c5ai.Watcher(self)  # optional third-party plug-in on a Creator 5
        self._first = set()
        self._task = None
        self._power_task = None
        self.power = {}          # printer id -> {entity, on, available, error}
        self.ams_sensors = {}    # printer id -> {temp, hum, bat} from Home Assistant
        self.room_data = {}      # room id -> sensor values from Home Assistant (rooms.py)
        self.timelapse = timelapse.Recorder()
        self._tl_busy = set()    # printer ids with a timelapse image being taken right now
        self._tl_clean_at = 0.0
        self.filter = airfilter.AirFilter(self)  # external air filter (plug or fan in Home Assistant)
        self._auto_off = {}      # printer id -> time the last print ended
        self.job_meta = {}       # printer id -> {key, thumb, thumb_type, weight_g, length_m, at}
        self.pending_meta = {}   # printer id -> {stem, meta} for files sent from 3D-PrintDash
        self._meta_loading = set()
        self._ams_state = {}     # printer id -> {online, since, slots{slot: item_id}} for AMS parking
        self._job_slots = {}     # printer id -> slots that were active during the running print
        self._ext_checked = set()  # Klipper printers whose external-spool location was checked
        self._spool_cache = {}
        self._energy_auto = {}
        self._wh = {}            # job id -> [Wh so far, time of last reading, last W, seconds covered]
        self._watt_sensor = {}   # plug entity -> its power sensor (W) or None   # printer id -> (plug entity, its energy meter or None)   # printer id -> (time, {material family: spool material})
        self._ams_start = {}     # printer id -> {slot: {remain, spool_g, type}} at the start of the print
        self.maint = {}          # printer id -> maintenance task status (refreshed every 30 s)
        self._maint_at = 0.0
        self.started_at = time.time()

    # -- lifecycle -------------------------------------------------------
    async def start(self):
        history.init()
        spoolman.apply_mode(self.cfg)
        await asyncio.to_thread(filament.ensure_printer_locations, self.cfg.get("printers", []))
        await self._build()
        self._task = asyncio.create_task(self._loop())
        self._power_task = asyncio.create_task(self._power_loop())
        self._dryer_task = asyncio.create_task(self._dryer_loop())
        self._spoolman_task = asyncio.create_task(self._spoolman_loop())
        self._bed_task = asyncio.create_task(self._bed_loop())
        self._c5ai_task = asyncio.create_task(self.c5ai.loop())

    async def shutdown(self):
        for task in (self._task, self._power_task, getattr(self, "_dryer_task", None),
                     getattr(self, "_spoolman_task", None), getattr(self, "_bed_task", None),
                     getattr(self, "_c5ai_task", None)):
            if task:
                task.cancel()
        await self._teardown()

    async def _build(self):
        for pcfg in self.cfg.get("printers", []):
            try:
                printer = create(pcfg)
                self.printers[printer.id] = printer
                await printer.start()
                self._first.add(printer.id)
            except Exception as exc:  # noqa: BLE001
                log.error("Printer %s could not be started: %s", pcfg.get("name"), exc)
        self._sync_cameras()

    async def _teardown(self):
        for printer in self.printers.values():
            try:
                await printer.stop()
            except Exception:  # noqa: BLE001
                pass
        for cam in self.cameras.values():
            await cam.stop()
        self.printers, self.cameras = {}, {}
        self._prev, self._jobs, self._hms_seen = {}, {}, {}

    async def reload(self, new_cfg: dict):
        config_store.save(new_cfg)
        await self._teardown()
        self._ams_state = {}  # printers reconnect now; this is no "switched off"
        self.cfg = new_cfg
        i18n.set_lang(new_cfg)
        spoolman.apply_mode(new_cfg)
        await self._build()

    # -- cameras ---------------------------------------------------------
    def _camera_sources(self) -> list:
        sources = []
        for printer in self.printers.values():
            sources += printer.camera_sources()
        for cam in self.cfg.get("cameras", []):
            if cam.get("url"):
                sources.append({
                    "id": cam["id"], "name": cam.get("name") or t("Kamera"),
                    "url": cam["url"].strip(),
                    "mode": "snapshot" if cam.get("snapshot") else "ffmpeg",
                    "printer_id": cam.get("printer_id") or None,
                })
        return sources

    def camera_orient(self, src: dict) -> dict | None:
        """Mirror / rotate: own setting per camera, otherwise what the printer reports
        (Moonraker webcam settings, the same ones Fluidd and Mainsail use)."""
        own = (self.cfg.get("camera_orient") or {}).get(src["id"])
        if isinstance(own, dict) and own.get("mode") == "manual":
            return clean_orient(own)
        return clean_orient(src.get("orient"))

    def _sync_cameras(self):
        ccfg = self.cfg.get("camera", {})
        wanted = {s["id"]: s for s in self._camera_sources()}
        for src in wanted.values():
            src["auto_orient"] = clean_orient(src.get("orient"))
            src["orient"] = self.camera_orient(src)
        for cam_id in list(self.cameras):
            hub = self.cameras[cam_id]
            src = wanted.get(cam_id)
            if not src or src["url"] != hub.url or src["mode"] != hub.mode \
                    or bool(src.get("compat")) != hub.compat or src.get("orient") != hub.orient:
                asyncio.create_task(hub.stop())
                del self.cameras[cam_id]
        for cam_id, src in wanted.items():
            if cam_id not in self.cameras:
                self.cameras[cam_id] = CameraHub(src, ccfg.get("fps"), ccfg.get("width"))

    def cameras_for(self, printer_id) -> list:
        cams = [c for c in self.cameras.values() if c.printer_id == printer_id]
        # the printer's own camera first, then assigned external cameras
        return sorted(cams, key=lambda c: not c.id.startswith(f"{printer_id}-cam"))

    async def printer_snapshot(self, printer_id) -> bytes | None:
        for cam in self.cameras_for(printer_id):
            img = await cam.snapshot(timeout=10)
            if img:
                return img
        return None

    # -- state -----------------------------------------------------------
    def state(self) -> dict:
        printers = []
        for printer in self.printers.values():
            st = printer.snapshot()
            st["cameras"] = [c.id for c in self.cameras_for(printer.id)]
            st["power"] = self.power.get(printer.id) if self._power_entity(printer.id) else None
            st["filter"] = self.filter.view(printer.id)
            meta = self.job_meta.get(printer.id)
            st["job"] = None
            if meta and st.get("filename") and meta["key"] == st["filename"]:
                spools = self._spool_prices(meta, self._spool_materials(
                    printer, st, self._job_slots.get(printer.id), cache=True))
                cost, mats = costs.job_cost(self.cfg, meta.get("materials"), meta.get("weight_g"), spools=spools)
                st["job"] = {"key": meta["key"], "thumb": bool(meta.get("thumb")),
                             "weight_g": meta.get("weight_g"), "length_m": meta.get("length_m"),
                             "cost": cost, "materials": mats}
            st["ams"] = self._ams_view(printer.id, st.get("ams") or [])
            st["ams_hum_max"] = self._pcfg(printer.id).get("ams_hum_max") or 30
            st["has_ams"] = self._pcfg(printer.id).get("has_ams")  # None = not set (older settings)
            st["web_url"] = self._web_url(printer.id)
            st["room"] = str(self._pcfg(printer.id).get("room") or "")  # room/group in the overview
            # place on the shelves (3D view): shelf / level / slot, each a number or missing
            pc = self._pcfg(printer.id)
            place = {k: _int_or_none(pc.get(k)) for k in ("shelf", "level", "slot")}
            st["place"] = place if any(v is not None for v in place.values()) else None
            st["bed_ref"] = bool(bedcheck.learned(printer.id))
            busy = plate.busy(printer.id) if self.plate_check() else None
            # only while the printer is not busy with something new
            st["plate_busy"] = bool(busy) and st.get("state") not in ACTIVE_STATES
            st["maintenance"] = self.maint.get(printer.id, [])
            job = self._jobs.get(printer.id)
            st["timelapse"] = ({"active": self._timelapse_on(printer.id, job), "frames": self.timelapse.count(job),
                                "auto": self._timelapse_auto(printer.id)} if job is not None else None)
            if st["power"] and st["power"].get("on") is False:
                st["state"] = "off"
            printers.append(st)
        return {
            "printers": printers,
            "cameras": [c.info() for c in self.cameras.values()],
            "addon": bool(notify.SUPERVISOR_TOKEN),
            "ha": ha.available(),
            "costs": costs.settings(self.cfg),
            "language": (self.cfg.get("ui") or {}).get("language") or "",
            "theme": {"mode": (self.cfg.get("ui") or {}).get("theme") or "",
                      "accent": (self.cfg.get("ui") or {}).get("accent") or "",
                      "tone": (self.cfg.get("ui") or {}).get("tone") or ""},
            "filament_low_g": float((self.cfg.get("filament") or {}).get("low_warn_g") or 0),
            "system": system.snapshot() if (self.cfg.get("ui") or {}).get("show_system", True) else None,
            "rooms": rooms.view(self.cfg.get("rooms") or [], self.room_data),
            # all rooms incl. those without sensors: groups for the overview and cameras
            "room_groups": [{"id": r.get("id"), "name": (r.get("name") or "").strip()}
                            for r in self.cfg.get("rooms") or [] if r.get("id")],
        }

    def _web_url(self, pid) -> str | None:
        """Link to the printer's own web page (Fluidd, Mainsail, Bambuddy …).
        Own entry wins, "-" = no link. Klipper without an entry: the Moonraker host on port 80."""
        cfg = self._pcfg(pid)
        own = str(cfg.get("web_url") or "").strip()
        if own == "-":
            return None
        if own:
            if "://" not in own:
                own = "http://" + own
            # only real web addresses (no javascript: and the like)
            try:
                u = urlsplit(own)
                u.port  # raises on rubbish like "javascript:alert(1)"
            except ValueError:
                return None
            return own if u.scheme in ("http", "https") and u.hostname else None
        if cfg.get("type") == "moonraker":
            u = urlsplit(str(cfg.get("url") or ""))
            if u.scheme in ("http", "https") and u.hostname and u.hostname not in ("localhost", "127.0.0.1"):
                host = f"[{u.hostname}]" if ":" in u.hostname else u.hostname
                return f"{u.scheme}://{host}/"
        return None

    def _ams_source(self, pid) -> str:
        """'ams' = values of the AMS itself, 'ha' = own sensor from Home Assistant."""
        cfg = self._pcfg(pid)
        src = cfg.get("ams_source")
        if src in ("ams", "ha"):
            return src
        # older configs: an entity chosen means the own sensor is wanted
        return "ha" if any((cfg.get(f) or "").strip() for _, f in self.AMS_KEYS) else "ams"

    def _ams_view(self, pid, units: list) -> list:
        """AMS climate: either from the AMS itself or only from the own HA sensor."""
        if self._ams_source(pid) != "ha":
            return units
        extra = self.ams_sensors.get(pid) or {}
        default = "AMS" if self._pcfg(pid).get("type", "bambu") == "bambu" else "Box"
        name = (self._pcfg(pid).get("ams_sensor_name") or "").strip() or default
        return [{"name": name, "temp": extra.get("temp"), "hum": extra.get("hum"), "hum_level": None,
                 "bat": extra.get("bat"), "src": "ha",
                 "configured": {k: bool((self._pcfg(pid).get(f) or "").strip()) for k, f in self.AMS_KEYS}}]

    # -- smart plugs (via Home Assistant) ----------------------------------
    def _pcfg(self, pid) -> dict:
        return next((p for p in self.cfg.get("printers", []) if p.get("id") == pid), {})

    # -- energy meter of the smart plug (electricity cost per print) ----------
    async def _energy_entity(self, pid) -> str | None:
        """Configured energy meter, or (automatic) the one of the printer's smart plug."""
        chosen = (self._pcfg(pid).get("energy_entity") or "").strip()
        if chosen == "none" or not ha.available():
            return None
        if chosen:
            return chosen
        plug = self._power_entity(pid)
        if not plug:
            return None
        hit = self._energy_auto.get(pid)
        if hit and hit[0] == plug:
            return hit[1]
        found = await ha.energy_sensor_for(plug)
        self._energy_auto[pid] = (plug, found)
        if found:
            log.info("%s: energy meter %s", pid, found)
        return found

    async def _energy_start(self, pid, job_id):
        try:
            entity = await self._energy_entity(pid)
            value = await ha.read_energy(entity) if entity else None
            if value is not None:
                await asyncio.to_thread(history.set_energy_start, job_id, value)
        except Exception:  # noqa: BLE001
            log.exception("Energy meter at print start")

    def _add_watts(self, job_id, watts):
        """Add up the plug's power (read every 5 s) to Wh for the running print. Many energy meters only count in coarse
        steps or report rarely, so short prints would show 0 kWh; the sum of the power readings is fine-grained."""
        now = time.time()
        acc = self._wh.get(job_id)
        if acc is None:
            self._wh[job_id] = [0.0, now, watts, 0.0]
            return
        gap = now - acc[1]
        if watts is not None and acc[2] is not None and 0 < gap <= 60:   # longer gaps (app paused, HA away) are skipped
            acc[0] += (acc[2] + watts) / 2 * gap / 3600
            acc[3] += gap
        acc[1], acc[2] = now, watts

    async def _energy_used(self, pid, job_id):
        """(kWh, cost) of a finished print, or (None, None) without an energy meter or power sensor.
        The meter (difference start/end) is used unless it is missing or clearly too coarse – then the summed power."""
        acc = self._wh.pop(job_id, None)
        try:
            start = await asyncio.to_thread(history.energy_start, job_id)
            entity = await self._energy_entity(pid) if start is not None else None
            end = await ha.read_energy(entity) if entity else None
        except Exception:  # noqa: BLE001
            log.exception("Energy meter at print end")
            start = end = None
        meter = round(end - start, 3) if start is not None and end is not None and end >= start else None
        summed = None
        if acc and acc[0] > 0:
            row = await asyncio.to_thread(history.get_job, job_id)
            duration = time.time() - ((row or {}).get("started_at") or time.time())
            if duration <= 0 or acc[3] >= 0.9 * duration:   # only if the readings cover (almost) the whole print
                summed = round(acc[0] / 1000, 3)
        if meter is not None and (summed is None or meter >= 0.5 * summed):
            kwh = meter
        elif summed is not None:
            kwh = summed
            log.info("%s: energy from power readings %.3f kWh (meter: %s)", pid, summed, meter)
        else:
            return None, None
        price = float((self.cfg.get("costs") or {}).get("electricity_price_per_kwh") or 0)
        return kwh, (round(kwh * price, 2) if price > 0 else None)

    async def _watts(self, plug) -> float | None:
        """Current power of the smart plug (W), if it measures it. The sensor is looked up once."""
        if plug not in self._watt_sensor:
            self._watt_sensor[plug] = await ha.power_sensor_for(plug)
        sensor = self._watt_sensor[plug]
        if not sensor:
            return None
        watts = await ha.read_power(sensor)
        return round(watts, 1) if watts is not None else None

    def _power_entity(self, pid) -> str:
        return (self._pcfg(pid).get("power_entity") or "").strip()

    async def _refresh_power(self, pid):
        entity = self._power_entity(pid)
        if not entity:
            self.power.pop(pid, None)
            return
        try:
            st = await ha.get_state(entity)
            state = st.get("state")
            self.power[pid] = {
                "entity": entity,
                "on": True if state == "on" else False if state == "off" else None,
                "available": state not in ("unavailable", "unknown", None),
                "error": None,
                "watts": await self._watts(entity),
            }
            job_id = self._jobs.get(pid)
            if job_id is not None:
                self._add_watts(job_id, self.power[pid]["watts"])
        except ha.HAError as exc:
            self.power[pid] = {"entity": entity, "on": None, "available": False, "error": str(exc)}

    AMS_KEYS = (("temp", "ams_temp_entity"), ("hum", "ams_hum_entity"), ("bat", "ams_bat_entity"))

    async def _refresh_ams_sensors(self, pid):
        """Optional Home Assistant sensors for the AMS (e.g. an extra sensor in the AMS)."""
        cfg = self._pcfg(pid)
        wanted = {k: (cfg.get(f) or "").strip() for k, f in self.AMS_KEYS}
        if self._ams_source(pid) != "ha" or not any(wanted.values()) or not ha.available():
            self.ams_sensors.pop(pid, None)
            return
        values = await ha.sensor_values(list(wanted.values()))
        out = {}
        for key, eid in wanted.items():
            if not eid:
                continue
            try:
                out[key] = float(values.get(eid, {}).get("state"))
            except (TypeError, ValueError):
                out[key] = None
        self.ams_sensors[pid] = out

    async def _power_loop(self):
        tick = 0
        while True:
            for pid in list(self.printers):
                await self._refresh_power(pid)
                try:
                    await self._check_ams_parking(self.printers.get(pid))
                except Exception:  # noqa: BLE001
                    log.exception("AMS parking")
                if tick % 2 == 0:  # AMS sensors every 10 s
                    try:
                        await self._refresh_ams_sensors(pid)
                    except Exception:  # noqa: BLE001
                        log.exception("AMS sensors")
            try:
                await self.filter.tick()
            except Exception:  # noqa: BLE001
                log.exception("Air filter")
            if time.time() - self._tl_clean_at > 3600:  # old timelapse videos, once an hour
                self._tl_clean_at = time.time()
                try:
                    running = {str(j) for j in self._jobs.values()}
                    await asyncio.to_thread(timelapse.cleanup, self.cfg, running)
                except Exception:  # noqa: BLE001
                    log.exception("Timelapse cleanup")
            if tick % 2 == 0:  # room sensors every 10 s
                try:
                    self.room_data = await rooms.read(self.cfg.get("rooms") or [])
                except Exception:  # noqa: BLE001
                    log.exception("Room sensors")
            if time.time() - self._maint_at > 30:
                try:
                    await self.refresh_maintenance()
                except Exception:  # noqa: BLE001
                    log.exception("Maintenance")
            tick += 1
            await asyncio.sleep(5)

    # -- spools in the AMS while the printer is off --------------------------
    AMS_SETTLE_S = 120  # after switching on, wait before treating a missing spool as removed

    async def _check_ams_parking(self, printer):
        """Printer with "AMS vorhanden" (Bambu AMS, Qidi Box ...): remember which stored spools are in the AMS.
        Switched off (offline or plug off) -> they move to the printer's AMS location.
        Taken out while the printer runs -> back to where they came from."""
        if printer is None:
            return
        pid = printer.id
        st = printer.snapshot()
        if printer.type == "bambu":
            # every Bambu has the external holder; with "AMS vorhanden" also the AMS
            has_box = True
        else:
            # Klipper: automatic filament system (Qidi Box, Snapmaker U1 toolheads ...)
            system = getattr(printer, "filament_system", lambda: None)()
            if system and st.get("online"):
                loc = await asyncio.to_thread(filament.ensure_box_location, pid, system["label"], printer.name)
                if loc:
                    log.info("%s: %s detected, storage location created", printer.name, system["name"])
            has_box = bool(system) or pid in self._ams_state
        if not has_box:
            self._ams_state.pop(pid, None)
            return
        plug_off = (self.power.get(pid) or {}).get("on") is False
        online = bool(st.get("online")) and not plug_off
        state = self._ams_state.setdefault(pid, {"online": False, "since": 0.0, "slots": {}, "weights": {}})
        if not online:
            if state["online"] and state["slots"]:
                moved = await asyncio.to_thread(filament.park_in_ams, pid, state["slots"], state.get("weights"))
                if moved:
                    log.info("%s: switched off, %s spool(s) parked in the AMS location", printer.name, moved)
            state.update(online=False, slots={}, weights={})
            return
        if not state["online"]:
            state.update(online=True, since=time.time(), slots={})
        # all slots incl. the external spool: it stays at the printer when it is switched off
        ams = [dict(f) for f in st.get("filaments") or []]
        if not ams:
            return  # AMS not reported yet
        if printer.type != "bambu" and pid not in self._ext_checked \
                and any(str(f.get("slot")) == filament.EXTERNAL_SLOT for f in ams):
            # Klipper filament system with an external holder (Qidi Box): own location for it
            self._ext_checked.add(pid)
            if await asyncio.to_thread(filament.ensure_ext_location, pid, printer.name):
                log.info("%s: storage location for the external spool created", printer.name)
        data = await asyncio.to_thread(filament.load)
        loaded = [{"printer": printer.name, "printer_id": pid, "filaments": ams}]
        reserved = {k: sum(x["qty"] for x in v) for k, v in filament.in_dryer(data).items()}
        filament.match(data, loaded, reserved)
        current = {str(f["slot"]): f.get("item_id") for f in ams if f.get("type") and f.get("item_id")}
        if state["slots"] and time.time() - state["since"] > self.AMS_SETTLE_S:
            for slot, old in state["slots"].items():
                if old and old not in current.values():
                    if await asyncio.to_thread(filament.unpark, pid, old):
                        log.info("%s: spool taken out of slot %s, moved back", printer.name, slot)
        state["slots"] = current
        # AFC: remaining weight of spools that were sent to AFC (taken over when switched off)
        state["weights"] = {str(f["slot"]): f.get("weight_g") for f in ams
                            if f.get("weight_g") is not None and f.get("item_id")
                            and filament.afc_linked(data, pid, f["slot"]) == f.get("item_id")}

    async def set_power(self, pid, on: bool, force: bool = False):
        entity = self._power_entity(pid)
        if not entity:
            raise ha.HAError(t("Für diesen Drucker ist keine Steckdose eingerichtet"))
        printer = self.printers.get(pid)
        if not on and printer and not force:
            st = printer.snapshot()
            if st["state"] in ACTIVE_STATES:
                raise ha.PrinterBusy(t("{printer} druckt gerade – Ausschalten würde den Druck abbrechen", printer=printer.name))
        await ha.set_power(entity, on)
        self._auto_off.pop(pid, None)
        await asyncio.sleep(0.5)
        await self._refresh_power(pid)

    async def _check_auto_off(self, printer, cur):
        pid = printer.id
        ended = self._auto_off.get(pid)
        if ended is None:
            return
        minutes = float(self._pcfg(pid).get("auto_off_minutes") or 0)
        power = self.power.get(pid) or {}
        if minutes <= 0 or not power.get("on"):
            return
        if cur["state"] in ACTIVE_STATES:
            self._auto_off.pop(pid, None)
            return
        hottest = max((t["cur"] or 0 for t in cur["temps"] if t["label"] != "chamber"), default=0)
        if time.time() - ended < minutes * 60 or hottest >= 50:
            return
        self._auto_off.pop(pid, None)
        try:
            log.info("%s: switched off automatically", printer.name)
            await ha.set_power(self._power_entity(pid), False)
            await self._refresh_power(pid)
        except ha.HAError as exc:
            log.warning("%s: automatic switch-off failed: %s", printer.name, exc)

    async def _loop(self):
        while True:
            try:
                self._sync_cameras()
                for printer in list(self.printers.values()):
                    await self._evaluate(printer)
            except Exception:  # noqa: BLE001
                log.exception("Error in the status loop")
            await asyncio.sleep(2)

    async def _evaluate(self, printer):
        cur = printer.snapshot()
        if not cur["online"]:
            return  # keep jobs open while a printer is unreachable
        pid, state = printer.id, cur["state"]
        prev = self._prev.get(pid)
        self._prev[pid] = cur
        try:
            self._check_display(printer, cur)
        except Exception:  # noqa: BLE001
            log.exception("%s: display message", printer.name)

        if pid in self._first:
            self._first.discard(pid)
            open_job = history.open_job(pid)
            if state in ACTIVE_STATES:
                if open_job:
                    self._jobs[pid] = open_job["id"]
                    self.filter.resumed(pid, open_job["id"])
                else:
                    started = time.time() - (cur.get("elapsed_s") or 0)
                    self._jobs[pid] = history.start_job(pid, printer.name, cur["filename"], started)
                    asyncio.create_task(self._energy_start(pid, self._jobs[pid]))
            elif open_job:
                history.end_job(open_job["id"], END_STATUS.get(state, "unknown"))
                self._plate_after(pid, END_STATUS.get(state, "unknown"))
                self.filter.ended(pid, open_job["id"], self._used_materials(pid, cur))
                if self.timelapse.count(open_job["id"]):
                    asyncio.create_task(self._encode_timelapse(printer, open_job["id"], open_job.get("filename")))
            # remember current HMS so old warnings don't trigger on startup
            self._hms_seen[pid] = {h["code"] for h in cur["hms"]}
            return

        await self._check_auto_off(printer, cur)
        self._maybe_load_meta(printer, cur)

        job = self._jobs.get(pid)
        if state in ACTIVE_STATES:
            if job is None:
                plate.clear(pid)  # a new print started: the plate was obviously cleared
                self._jobs[pid] = history.start_job(pid, printer.name, cur["filename"])
                asyncio.create_task(self._energy_start(pid, self._jobs[pid]))
                self._job_slots[pid] = set()
                self._ams_start.pop(pid, None)
            elif cur["filename"]:
                history.update_filename(job, cur["filename"])
            for f in cur.get("filaments") or []:
                if f.get("active"):
                    self._job_slots.setdefault(pid, set()).add(str(f.get("slot")))
            # AMS level at the start of the print (usage from the AMS level, Bambu spools)
            start = self._ams_start.setdefault(pid, {})
            for f in cur.get("filaments") or []:
                if f.get("remain") is not None and str(f.get("slot")) not in start:
                    start[str(f.get("slot"))] = {"remain": f["remain"], "spool_g": f.get("spool_g"),
                                                 "type": f.get("type")}
            if cur["filename"]:
                self.filter.printing(pid, self._jobs[pid])
            self._maybe_timelapse(printer, cur)
        elif job is not None:
            del self._jobs[pid]
            self._auto_off[pid] = time.time()
            if self._is_ghost_job(job, state):
                self._job_slots.pop(pid, None)
                self._ams_start.pop(pid, None)
            else:
                self._plate_after(pid, END_STATUS.get(state, "unknown"))
                self.filter.ended(pid, job, self._used_materials(pid, cur))
                asyncio.create_task(self._finish_job(printer, job, cur, self._job_slots.pop(pid, set())))

        prev_state = prev["state"] if prev else None
        ncfg = self.cfg.get("notify", {})

        # errors
        if ncfg.get("on_error", True):
            if cur["error"] and cur["error"] != (prev or {}).get("error"):
                asyncio.create_task(self._notify(
                    printer, t("⚠️ {printer}: Fehler", printer=printer.name), self._describe(cur, cur["error"])))
            seen = self._hms_seen.setdefault(pid, set())
            current = {h["code"]: h for h in cur["hms"]}
            new = [h for code, h in current.items()
                   if code not in seen and h["severity"] in NOTIFY_HMS]
            self._hms_seen[pid] = set(current)
            if new:
                codes = ", ".join(h["code"] for h in new)
                asyncio.create_task(self._notify(
                    printer, t("⚠️ {printer}: Warnung", printer=printer.name),
                    self._describe(cur, f"HMS {codes}\n{new[0]['url']}")))

        if ncfg.get("on_pause") and state == "paused" and prev_state == "printing":
            asyncio.create_task(self._notify(
                printer, t("⏸️ {printer}: pausiert", printer=printer.name), self._describe(cur, t("Druck wurde pausiert."))))

    # -- text on the printer display (Klipper) -------------------------------
    def _check_display(self, printer, cur):
        """Optional message when a macro or plug-in writes to the display (M117). The text is always remembered, so an
        old one is never reported after a start, a reconnect or when the setting is switched on."""
        if "display_message" not in cur:
            return
        pid, text = printer.id, c5ai.clean(cur["display_message"], 2000)
        seen = self._display.get(pid)
        if seen is None:
            self._display[pid] = {"text": text, "sent": {}}
            return
        if text == seen["text"]:
            return
        seen["text"] = text
        ncfg = self.cfg.get("notify", {})
        if not text or not ncfg.get("on_display_message"):
            return
        words = [w.strip().casefold() for w in str(ncfg.get("display_words") or "").split(",") if w.strip()]
        if words and not any(w in text.casefold() for w in words):
            return
        now, key = time.time(), " ".join(re.sub(r"\d+(?:[.,]\d+)*", "", text).casefold().split())
        seen["sent"] = {k: at for k, at in seen["sent"].items() if 0 <= now - at < DISPLAY_REPEAT_S}
        if key in seen["sent"]:
            return
        seen["sent"][key] = now
        if 0 <= now - self.c5ai_at.get(pid, 0) < C5AI_PAUSE_S:
            return   # only this way round: a display text never holds back a warning of the plug-in
        asyncio.create_task(self._notify(
            printer, t("💬 {printer}: Meldung am Display", printer=printer.name),
            self._describe(cur, c5ai.clean(text, DISPLAY_MAX))))

    # -- «plate busy» after a print ----------------------------------------
    def plate_check(self) -> bool:
        return bool((self.cfg.get("farm") or {}).get("plate_check", True))

    def _used_materials(self, pid, cur) -> list:
        """Materials of the print that just ended: from the print file, otherwise the slots that were used."""
        meta = self.job_meta.get(pid) or {}
        if meta.get("key") == cur.get("filename"):
            mats = [x.get("type") for x in meta.get("materials") or [] if x.get("type") and x.get("g") != 0]
            if mats:
                return mats
        slots = self._job_slots.get(pid) or set()
        return [f["type"] for f in cur.get("filaments") or []
                if f.get("type") and (str(f.get("slot")) in slots or f.get("active"))]

    def _plate_after(self, pid, status):
        """After a real end (finished, failed, cancelled) something may lie on the plate."""
        if self.plate_check() and status in ("finished", "failed", "cancelled"):
            plate.set_busy(pid, status)

    def clear_plate(self, pid) -> bool:
        self._bed_hits.pop(pid, None)
        return plate.clear(pid)

    # -- «learn the empty bed»: free the plate by itself when the camera sees it empty again ----------
    async def bed_snapshot(self, pid) -> bytes | None:
        want = (self._pcfg(pid).get("timelapse_camera") or "").strip()  # usually the one that sees the bed
        if want and want in self.cameras:
            img = await self.cameras[want].snapshot(timeout=10)
            if img:
                return img
        return await self.printer_snapshot(pid)

    async def bed_learn(self, pid) -> dict:
        pics = []
        for _ in range(3):
            pics.append(await self.bed_snapshot(pid))
            await asyncio.sleep(1.5)
        return await asyncio.to_thread(bedcheck.learn, pid, [p for p in pics if p])

    async def _bed_loop(self):
        while True:
            await asyncio.sleep(30)
            if not self.plate_check():
                continue
            for printer in list(self.printers.values()):
                pid = printer.id
                try:
                    if not plate.busy(pid) or not bedcheck.learned(pid):
                        continue
                    if (printer.snapshot().get("state") or "") in ACTIVE_STATES:
                        continue
                    img = await self.bed_snapshot(pid)
                    res = await asyncio.to_thread(bedcheck.compare, pid, img) if img else None
                    if not res:
                        continue
                    hits = self._bed_hits.get(pid, 0) + 1 if res["empty"] else 0
                    self._bed_hits[pid] = hits
                    if hits >= bedcheck.EMPTY_HITS:
                        log.info("%s: bed looks empty again (%.1f ≤ %.1f) – plate free", printer.name,
                                 res["score"], res["limit"])
                        self.clear_plate(pid)
                except Exception:  # noqa: BLE001
                    log.exception("%s: bed check", printer.name)

    # -- «find»: let the light blink a few times ------------------------------------------------------
    async def locate(self, pid):
        printer = self.printers[pid]
        was = printer.snapshot().get("light")
        if was is None:
            raise PrinterError(t("Dieser Drucker hat kein steuerbares Licht."))
        on = bool(was)
        for _ in range(6):
            on = not on
            await printer.command("light_on" if on else "light_off")
            await asyncio.sleep(1.2)
        if on != bool(was):
            await printer.command("light_on" if was else "light_off")

    @staticmethod
    def _is_ghost_job(job_id, state) -> bool:
        """A short active phase without a file and without a real end (e.g. Klipper starting up after switching on,
        or a firmware restart at the start of a print) is not a print: remove it instead of saving «unknown»."""
        if END_STATUS.get(state, "unknown") != "unknown":
            return False
        row = history.get_job(job_id)
        if not row or row.get("filename") or time.time() - (row.get("started_at") or 0) > GHOST_JOB_S:
            return False
        log.info("Ignoring short job without file (%s s, state %s)", int(time.time() - row["started_at"]), state)
        history.delete_job(job_id)
        return True

    # -- job preview / filament ------------------------------------------
    def _maybe_load_meta(self, printer, cur):
        pid, key = printer.id, cur.get("filename")
        if not key or cur["state"] not in META_STATES or pid in self._meta_loading:
            return
        meta = self.job_meta.get(pid)
        if meta and meta["key"] == key:
            # retry a failed lookup every 2 minutes while printing (at most 10 times)
            if (meta.get("thumb") and meta.get("weight_g")) or time.time() - meta["at"] < 120 \
                    or cur["state"] not in ACTIVE_STATES or meta.get("tries", 0) >= 10:
                return
        self._meta_loading.add(pid)
        asyncio.create_task(self._load_meta(printer, cur, key))

    async def _load_meta(self, printer, cur, key):
        pid = printer.id
        try:
            pending = self.pending_meta.get(pid)
            data = None
            if pending and pending["stem"] == file_stem(key):
                data = pending["meta"]
            if not (data and (data.get("thumb") or data.get("weight_g"))):
                fetched = await printer.fetch_job_meta(cur)
                if fetched:
                    data = {**(data or {}), **{k: v for k, v in fetched.items() if v}}
            old = self.job_meta.get(pid) or {}
            tries = old.get("tries", 0) + 1 if old.get("key") == key else 1
            if old.get("key") == key:
                data = {**{k: v for k, v in old.items() if v and k not in ("key", "at", "tries")}, **(data or {})}
            self.job_meta[pid] = {"key": key, "at": time.time(), "tries": tries, **(data or {})}
            if (data or {}).get("file_path") and self._jobs.get(pid):
                # remember where the file lies on the printer, «print again» looks there first
                await asyncio.to_thread(history.set_source, self._jobs[pid], data["file_path"])
        except Exception as exc:  # noqa: BLE001
            log.warning("%s: preview could not be loaded: %s", printer.name, exc)
            self.job_meta[pid] = {"key": key, "at": time.time()}
        finally:
            self._meta_loading.discard(pid)

    def set_pending_meta(self, pid, filename, meta):
        self.pending_meta[pid] = {"stem": file_stem(filename), "meta": meta}

    def _describe(self, st, text) -> str:
        parts = [text]
        if st.get("filename"):
            parts.append(t("Datei: {file}", file=file_label(st["filename"])))
        if st.get("progress") is not None:
            parts.append(t("Fortschritt: {progress} %", progress=st["progress"]))
        return "\n".join(parts)

    # -- timelapse -------------------------------------------------------------
    def _timelapse_auto(self, pid) -> bool:
        return bool(self._pcfg(pid).get("timelapse"))

    def _timelapse_on(self, pid, job=None) -> bool:
        """Recording for this print: chosen by hand, otherwise the printer setting."""
        job = self._jobs.get(pid) if job is None else job
        mode = self.timelapse.mode(job) if job is not None else None
        return mode == "on" if mode else self._timelapse_auto(pid)

    def set_timelapse(self, pid, on: bool) -> dict:
        """Start / stop the timelapse of the running print by hand."""
        job = self._jobs.get(pid)
        if job is None:
            raise ValueError(t("Gerade läuft kein Druck"))
        self.timelapse.set_mode(job, on)
        return {"active": on, "frames": self.timelapse.count(job)}

    def _maybe_timelapse(self, printer, cur):
        pid, job = printer.id, self._jobs.get(printer.id)
        if job is None or cur["state"] != "printing" or pid in self._tl_busy or not self._timelapse_on(pid, job):
            return
        if not self.timelapse.due(job, cur.get("layer")):
            return
        self._tl_busy.add(pid)
        asyncio.create_task(self._take_timelapse_image(printer, job, cur.get("layer")))

    async def _take_timelapse_image(self, printer, job, layer):
        try:
            want = (self._pcfg(printer.id).get("timelapse_camera") or "").strip()
            img = None
            if want and want in self.cameras:
                img = await self.cameras[want].snapshot(timeout=10)
            if not img:
                img = await self.printer_snapshot(printer.id)
            if img:
                await asyncio.to_thread(self.timelapse.add, job, layer, img)
        except Exception:  # noqa: BLE001
            log.exception("%s: timelapse image", printer.name)
        finally:
            self._tl_busy.discard(printer.id)

    async def _encode_timelapse(self, printer, job_id, filename):
        try:
            path = await timelapse.encode(self.cfg, self.timelapse, job_id, printer.name, filename or "")
            if path:
                await asyncio.to_thread(history.set_timelapse, job_id, path)
        except Exception:  # noqa: BLE001
            log.exception("%s: timelapse video", printer.name)

    async def _finish_job(self, printer, job_id, st, slots=None):
        status = END_STATUS.get(st["state"], "unknown")
        image = await self.printer_snapshot(printer.id)
        meta = self.job_meta.get(printer.id) or {}
        if meta.get("key") != st.get("filename"):
            meta = {}
        source = printer.usage_source() if hasattr(printer, "usage_source") else "file"
        ams_start = self._ams_start.pop(printer.id, {})
        if not meta.get("weight_g") and source in ("auto", "ha"):
            # last chance for cloud prints: weight from the Home Assistant integration
            try:
                extra = await printer.ha_print_weight(st)
            except Exception:  # noqa: BLE001
                extra = None
            if extra:
                meta = {**meta, **extra}
        measured = False
        if source == "ams" or (source == "auto" and not meta.get("weight_g")):
            used = self._usage_from_ams(ams_start, st)
            if used:
                meta = {**meta, **used}
                measured = True
        # Klipper reports the filament really extruded: use it when the slicer gave no weight,
        # and for cancelled / failed prints instead of a share by progress
        used_mm = st.get("filament_used_mm")
        if used_mm and used_mm > 0 and not measured and (not meta.get("weight_g") or status != "finished"):
            used = self._usage_from_length(used_mm, meta, st)
            if used:
                meta = {**meta, **used}
                measured = True
        # a measured usage is what was really used, also for cancelled prints
        share = 1.0 if status == "finished" or measured else (st.get("progress") or 0) / 100
        grams = round(meta["weight_g"] * share, 1) if meta.get("weight_g") else None
        meters = round(meta["length_m"] * share, 2) if meta.get("length_m") else None
        spools = self._spool_prices(meta, await asyncio.to_thread(self._spool_materials, printer, st, slots))
        cost, mats = costs.job_cost(self.cfg, meta.get("materials"), meta.get("weight_g"), share, spools)
        deducted = []
        if (self.cfg.get("filament") or {}).get("deduct_usage") and (mats or grams):
            try:
                deducted = await self._deduct_usage(printer, st, mats, grams, slots or set())
            except Exception:  # noqa: BLE001
                log.exception("Filament usage")
        if spoolman.settings(self.cfg)["source"] != "own":
            asyncio.create_task(self._spoolman_after_print())
        energy_kwh, energy_cost = await self._energy_used(printer.id, job_id)
        history.end_job(job_id, status, st.get("error"), image,
                        preview=meta.get("thumb"), preview_type=meta.get("thumb_type", "image/png"),
                        filament_g=grams, filament_m=meters, cost=cost, materials=mats, deducted=deducted,
                        energy_kwh=energy_kwh, energy_cost=energy_cost)
        ncfg = self.cfg.get("notify", {})
        if status == "finished" and ncfg.get("on_finish"):
            await notify.send(self.cfg, t("✅ {printer}: fertig", printer=printer.name),
                              self._describe(st, t("Druck abgeschlossen.")), image)
        elif status == "cancelled" and ncfg.get("on_cancel", True):
            await notify.send(self.cfg, t("⏹️ {printer}: abgebrochen", printer=printer.name),
                              self._describe(st, t("Der Druck wurde abgebrochen.")), image)
        elif status == "failed" and ncfg.get("on_error", True) and not st.get("error"):
            # failed without an error text (otherwise the error was already reported)
            await notify.send(self.cfg, t("❌ {printer}: fehlgeschlagen", printer=printer.name),
                              self._describe(st, t("Der Druck ist fehlgeschlagen oder wurde abgebrochen.")), image)
        # the video comes last: it may take a minute and must not delay the notification
        if self.timelapse.count(job_id):
            await self._encode_timelapse(printer, job_id, st.get("filename"))

    @staticmethod
    def _usage_from_length(mm: float, meta: dict, st: dict) -> dict | None:
        """Usage from the extruded length (Klipper). With several materials the measured total is
        split like the slicer estimate; without one, the material of the active toolhead is used."""
        mats = [m for m in meta.get("materials") or [] if m.get("g")]
        if mats:
            planned = sum(m["g"] for m in mats)
            per_g = sum(costs.grams_from_length(mm * m["g"] / planned, m.get("type")) for m in mats)
            out = [{"type": m.get("type") or "?", "g": round(per_g * m["g"] / planned, 1)} for m in mats]
        else:
            active = next((f for f in st.get("filaments") or [] if f.get("active") and f.get("type")), None)
            kind = (active or {}).get("type") or "?"
            out = [{"type": kind, "g": round(costs.grams_from_length(mm, kind), 1)}]
        total = round(sum(m["g"] for m in out), 1)
        if total <= 0:
            return None
        return {"weight_g": total, "length_m": round(mm / 1000, 2), "materials": out}

    @staticmethod
    def _usage_from_ams(start: dict, st: dict) -> dict | None:
        """Usage from the drop of the AMS level (Bambu spools report it in %), per slot."""
        if not start:
            return None
        now = {str(f.get("slot")): f for f in st.get("filaments") or []}
        mats, total = {}, 0.0
        for slot, s in start.items():
            f = now.get(slot)
            if not f or f.get("remain") is None:
                continue
            drop = float(s["remain"]) - float(f["remain"])
            if drop <= 0:
                continue
            grams = drop / 100 * float(s.get("spool_g") or f.get("spool_g") or 1000)
            kind = s.get("type") or f.get("type") or "?"
            mats[kind] = mats.get(kind, 0) + grams
            total += grams
        if total <= 0:
            return None
        return {"weight_g": round(total, 1), "length_m": None,
                "materials": [{"type": k, "g": round(v, 1)} for k, v in mats.items()]}

    # -- maintenance reminders ------------------------------------------------
    MAINT_NAMES = {"clean": "Drucker reinigen", "lube": "Schmieren", "filter": "Internen Filter wechseln"}

    async def refresh_maintenance(self):
        self._maint_at = time.time()
        maint = await asyncio.to_thread(maintenance.status, self.cfg.get("printers", []))
        filters = []
        try:
            filters = await self.filter.reminders()
        except Exception:  # noqa: BLE001
            log.exception("Air filter reminder")
        for f in filters:
            for pid in f["printers"]:
                maint.setdefault(pid, []).append(f["task"])
        self.maint = maint
        if not (self.cfg.get("notify") or {}).get("on_maintenance", True):
            return
        for pid, tasks in self.maint.items():
            printer = self.printers.get(pid)
            for task in tasks:
                if task["due"] and not task["notified"] and printer and task["id"] != maintenance.AIRFILTER:
                    await asyncio.to_thread(maintenance.mark_notified, pid, task["id"])
                    task["notified"] = True
                    asyncio.create_task(notify.send(
                        self.cfg, t("🔧 {printer}: Wartung fällig", printer=printer.name),
                        t("{task} ist fällig ({hours} Druckstunden bzw. {days} Tage seit dem letzten Mal).",
                          task=t(self.MAINT_NAMES.get(task["id"], task["id"])),
                          hours=round(task["hours_since"]), days=round(task["days_since"]))))
        for f in filters:  # one message per filter, not per printer
            task = f["task"]
            if not task["due"] or task["notified"]:
                continue
            try:
                if not await asyncio.to_thread(maintenance.filter_notified, f["entity"]):
                    continue
            except OSError as exc:
                log.warning("Air filter reminder could not be saved: %s", exc)
                continue
            task["notified"] = True
            names = ", ".join(self._pcfg(p).get("name") or p for p in f["printers"])
            hours = task["hours_since"]
            asyncio.create_task(notify.send(
                self.cfg, t("🔧 {printer}: Wartung fällig", printer=names),
                t("{task} ist fällig ({hours} Betriebsstunden bzw. {days} Tage seit dem letzten Mal).",
                  task=t("Luftfilter wechseln"), hours=round(hours) if hours >= 10 else f"{hours:g}",
                  days=round(task["days_since"]))))

    # -- filament usage ------------------------------------------------------
    SPOOL_CACHE_S = 15

    def _spool_materials(self, printer, st, slots=None, cache=False) -> dict:
        """{material family: material of the stored spool}, for the price. Only the slots used by
        the print; a family with spools of different materials is left out."""
        pid = printer.id
        hit = self._spool_cache.get(pid)
        if cache and hit and time.time() - hit[0] < self.SPOOL_CACHE_S:
            return hit[1]
        out = {}
        try:
            fils = [dict(f) for f in st.get("filaments") or [] if f.get("type")]
            if fils:
                data = filament.load()
                reserved = {k: sum(x["qty"] for x in v) for k, v in filament.in_dryer(data).items()}
                filament.match(data, [{"printer": printer.name, "printer_id": pid, "filaments": fils}], reserved)
                items = {i["id"]: i for i in data.get("items") or []}
                used = [f for f in fils if f.get("item_id") in items
                        and (str(f.get("slot")) in slots if slots else f.get("active"))]
                found = {}
                for f in used:
                    found.setdefault(filament._family(f["type"]), set()).add(items[f["item_id"]].get("material") or f["type"])
                out = {k: v.pop() for k, v in found.items() if len(v) == 1}
        except Exception:  # noqa: BLE001
            log.exception("Spool materials")
        self._spool_cache[pid] = (time.time(), out)
        return out

    @staticmethod
    def _spool_prices(meta, by_family) -> dict:
        """{material type in the print file: spool material} for costs.job_cost."""
        out = {}
        for m in meta.get("materials") or []:
            spool = by_family.get(filament._family(m.get("type")))
            if spool:
                out[m.get("type")] = spool
        return out

    async def _deduct_usage(self, printer, st, mats, grams, slots) -> list:
        """Subtract the print's filament from the spools that were used (optional setting).
        Per material: the active slots of that material family share its grams."""
        loaded_fils = [dict(f) for f in st.get("filaments") or [] if f.get("type")]
        if not loaded_fils:
            return []
        data = await asyncio.to_thread(filament.load)
        reserved = {k: sum(x["qty"] for x in v) for k, v in filament.in_dryer(data).items()}
        filament.match(data, [{"printer": printer.name, "printer_id": printer.id, "filaments": loaded_fils}], reserved)
        cands = [f for f in loaded_fils if f.get("item_id") and (not slots or str(f.get("slot")) in slots)]
        if not cands:
            return []
        uses = mats or [{"type": None, "g": grams}]
        done = []
        low = float((self.cfg.get("filament") or {}).get("low_warn_g") or 0)
        for m in uses:
            g = float(m.get("g") or 0)
            if g <= 0:
                continue
            if m.get("type"):
                fam = filament._family(m["type"])
                # only spools of the same material family; a different material is not guessed
                use = [f for f in cands if filament._family(f.get("type")) == fam]
            else:
                use = cands if len(cands) == 1 else []
            for f in use:
                rec = await asyncio.to_thread(filament.use_filament, f["item_id"], g / len(use), printer.id, f)
                if not rec:
                    continue
                # Spoolman (sync mode): the same grams there – unless Moonraker already reports to Spoolman
                if not (printer.type == "moonraker" and spoolman.settings(self.cfg)["skip_klipper"]):
                    await asyncio.to_thread(spoolman.use, self.cfg, rec["item_id"], rec["g"])
                rec["slot"] = f.get("slot")
                done.append(rec)
                if low and rec["before"] >= low > rec["left"] and (self.cfg.get("notify") or {}).get("on_low_filament", True):
                    asyncio.create_task(notify.send(
                        self.cfg, t("🧵 Filament knapp"),
                        t("{spool}: noch {left} g ({printer}, Slot {slot})", spool=rec["label"], left=round(rec["left"]),
                          printer=printer.name, slot=f.get("slot"))))
        if done:
            log.info("%s: filament used %s", printer.name, ", ".join(f"{d['label']} {d['g']} g" for d in done))
        return done

    # -- Spoolman (optional) ------------------------------------------------
    async def _spoolman_after_print(self):
        """Right after a print: compare with Spoolman, so the remaining weights are current at once.
        A short wait first, because Moonraker may report the usage to Spoolman itself a moment later."""
        await asyncio.sleep(15)
        try:
            await asyncio.to_thread(spoolman.sync, self.cfg)
        except Exception:  # noqa: BLE001
            log.exception("Spoolman")

    async def _spoolman_loop(self):
        while True:
            try:
                if spoolman.settings(self.cfg)["source"] != "own":
                    await asyncio.to_thread(spoolman.sync, self.cfg)
            except Exception:  # noqa: BLE001
                log.exception("Spoolman")
            await asyncio.sleep(60)

    # -- filament dryers ----------------------------------------------------
    async def _dryer_loop(self):
        while True:
            try:
                for d in await asyncio.to_thread(filament.due_dryers, time.time()):
                    await self._dryer_done(d)
            except Exception:  # noqa: BLE001
                log.exception("Dryers")
            await asyncio.sleep(20)

    async def _dryer_done(self, dryer):
        data = await asyncio.to_thread(filament.load)
        by_id = {i["id"]: i for i in data["items"]}
        lines = []
        for e in dryer["job"]["items"]:
            it = by_id.get(e["item_id"], {})
            loc = filament.location(data, it.get("location"))
            home = (loc.get("name") or t("Filamentlager")) if loc else ""
            name = " ".join(x for x in (it.get("material"), it.get("brand"), it.get("color_name")) if x) or t("Spule")
            lines.append(f"{e['qty']}× {name} → {home}")
        await asyncio.to_thread(filament.finish_drying, dryer["id"], True)
        if (self.cfg.get("notify") or {}).get("on_dryer", True):
            mins = round(dryer["job"].get("minutes") or 0)
            dur = f"{mins // 60} h {mins % 60} min" if mins % 60 and mins >= 60 else (f"{mins // 60} h" if mins >= 60 else f"{mins} min")
            msg = t("Trocknung fertig nach {duration}. Zurück an ihren Platz:", duration=dur) + "\n" + "\n".join(lines)
            try:
                await notify.send(self.cfg, t("🌀 {dryer} fertig", dryer=dryer["name"]), msg)
            except Exception:  # noqa: BLE001
                log.exception("Dryer notification")

    async def _notify(self, printer, title, message):
        image = await self.printer_snapshot(printer.id)
        await notify.send(self.cfg, title, message, image)
