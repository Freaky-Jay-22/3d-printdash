"""Elegoo Centauri Carbon 2 (stock firmware, LAN-only mode). Experimental.

The printer runs its own MQTT broker (port 1883, user "elegoo", password = access code from the
printer's network screen). A client registers itself, then gets status pushes that only carry the
fields that changed; 3D-PrintDash merges them into the last full status. The CANVAS filament unit
is read with its own request. Camera: MJPEG on port 8080.
Own code, written from the published protocol descriptions (facts only).
"""
import asyncio
import base64
import json
import logging
import os
import secrets
import socket
import threading
import time

import paho.mqtt.client as mqtt

from ..config import redact
from ..i18n import t
from .base import BasePrinter, PrinterError

log = logging.getLogger("printdash.elegoo")

MQTT_PORT = 1883
DISCOVERY_PORT = 52700
DEFAULT_CODE = "123456"  # printers without an access code set accept this
HEARTBEAT_S = 10
CANVAS_EVERY_S = 30
FULL_STATUS_EVERY_S = 300

# machine_status.status
ST_IDLE, ST_PRINTING, ST_ESTOP, ST_POWER_LOSS = 1, 2, 14, 15
# machine_status.sub_status
SUB_FINISHED = 2077
SUB_PAUSED = (2501, 2502, 2505)
SUB_CANCELLED = (2503, 2504)
SUB_HEATING = (1045, 1096, 1405, 1906)
# print_status.state (Klipper print_stats) when the printer is idle again after a job
JOB_END = {"complete": "finished", "cancelled": "cancelled", "error": "failed"}


def _num(value, digits=1):
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


def _int(value):
    v = _num(value, 0)
    return int(v) if v is not None else None


def _merge(base: dict, update: dict):
    for key, value in update.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            _merge(base[key], value)
        else:
            base[key] = value


def discover_serial(host: str, timeout: float = 3.0) -> dict | None:
    """Ask the printer itself (UDP, port 52700) for its serial number and model."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(timeout)
    try:
        sock.sendto(json.dumps({"id": 0, "method": 7000}).encode(), (host, DISCOVERY_PORT))
        data, _ = sock.recvfrom(8192)
        result = (json.loads(data) or {}).get("result") or {}
        return result if result.get("sn") else None
    except (OSError, ValueError):
        return None
    finally:
        sock.close()


DONE_FROM = 95  # the CC2 often stops counting at ~96 %: from here an end without "finished" counts as done
END_HOLD_S = 120


class _JobEnd:
    """The CC2 goes straight back to idle after a print and clears the file name, often without
    reporting "finished" and below 100 %. Remember the job while it runs and decide how it ended."""

    def _job_init(self):
        self._job = {"file": None, "progress": 0, "left": None, "used_mm": None, "ended": None, "at": 0.0}
        self._last_codes = None

    def _job_track(self, state: str, file, progress, left, codes=None, used_mm=None):
        if codes is not None and codes != self._last_codes:  # every change in the log
            log.info("%s: status %s → %s", self.name, " / ".join(str(c) for c in codes), state)
            self._last_codes = codes
        job = self._job
        if state in ("printing", "paused", "preparing"):
            if file:
                if file != job["file"]:
                    job.update(file=file, progress=0, left=None, used_mm=None)
                job["ended"] = None
            if progress is not None:
                job["progress"] = max(job["progress"], progress)
            if left is not None:
                job["left"] = left
            if used_mm:
                job["used_mm"] = max(job["used_mm"] or 0, used_mm)
        elif state in ("finished", "cancelled", "failed") and job["file"] and not job["ended"]:
            job.update(ended=state, at=time.time())
        elif state in ("idle", "error") and job["file"] and not job["ended"]:
            done = job["progress"] >= DONE_FROM or (job["left"] is not None and job["left"] <= 60
                                                    and job["progress"] >= 90)
            job.update(ended="finished" if done else ("failed" if state == "error" else "cancelled"),
                       at=time.time())
            log.info("%s: print ended without an end state from the printer, saved as %s (%s %%)",
                     self.name, job["ended"], job["progress"])

    def _job_view(self, state: str, file):
        """Keep showing how the last print ended for a moment, so it is saved correctly."""
        job = self._job
        if state in ("idle", "error") and job["ended"] and time.time() - job["at"] < END_HOLD_S:
            return job["ended"], file or job["file"]
        if state == "idle" and job["ended"]:
            job.update(file=None, ended=None)
        return state, file


class ElegooPrinter(_JobEnd, BasePrinter):
    type = "elegoo"

    def __init__(self, cfg: dict):
        super().__init__(cfg)
        self.host = (cfg.get("host") or "").strip()
        self.serial = (cfg.get("serial") or "").strip()
        self.access_code = (cfg.get("access_code") or "").strip()
        self.status: dict = {}
        self.attrs: dict = {}
        self.canvas: dict = {}
        self.online = False
        self.registered = False
        self._client = None
        self._lock = threading.RLock()
        self._loop = None
        self._task = None
        self._client_id = "0cli" + secrets.token_hex(3)
        self._request_id = secrets.token_hex(8) + format(int(time.time() * 1000), "x")
        self._next_id = 1
        self._last_seq = None
        self._gaps = 0
        self._last_rx = 0.0
        self._pending: dict = {}
        self._waiting: dict = {}  # request id → asyncio future (answers we wait for)
        self._seen_exceptions: set = set()
        self._job_init()

    # -- lifecycle -------------------------------------------------------
    async def start(self):
        if not self.host:
            log.warning("%s: no IP address configured", self.name)
            return
        self._loop = asyncio.get_running_loop()
        self._task = asyncio.create_task(self._run())

    async def stop(self):
        if self._task:
            self._task.cancel()
        self._disconnect()

    def _disconnect(self):
        if self._client:
            try:
                self._client.disconnect()
                self._client.loop_stop()
            except Exception:  # noqa: BLE001
                pass
            self._client = None
        self.online = self.registered = False

    async def _run(self):
        while True:
            try:
                if not self.serial:
                    info = await asyncio.to_thread(discover_serial, self.host)
                    if info:
                        self.serial = str(info["sn"])
                        log.info("%s: found %s", self.name, info.get("machine_model") or "printer")
                    else:
                        log.info("%s: no answer to the search on port %s – is LAN-only mode on?",
                                 self.name, DISCOVERY_PORT)
                        await asyncio.sleep(30)
                        continue
                if not self._client:
                    self._connect()
                await self._tick()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                log.info("%s: %s", self.name, redact(exc))
            await asyncio.sleep(HEARTBEAT_S)

    def _connect(self):
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=self._client_id,
                             protocol=mqtt.MQTTv311, clean_session=True)
        client.username_pw_set("elegoo", self.access_code or DEFAULT_CODE)
        client.reconnect_delay_set(min_delay=3, max_delay=30)
        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_message = self._on_message
        self._client = client
        client.connect_async(self.host, MQTT_PORT, keepalive=60)
        client.loop_start()

    async def _tick(self):
        """Heartbeat, CANVAS and now and then a full status. Reconnects when the printer is quiet."""
        if not self.registered:
            return
        if time.time() - self._last_rx > 70:
            log.info("%s: no data for %s s, connecting again", self.name, int(time.time() - self._last_rx))
            self._disconnect()
            return
        self._publish_raw({"type": "PING"})
        now = time.time()
        if now - self._pending.get("canvas_at", 0) > CANVAS_EVERY_S:
            self._pending["canvas_at"] = now
            self._request(2005)
        if now - self._pending.get("full_at", 0) > FULL_STATUS_EVERY_S or self._gaps >= 5:
            self._pending["full_at"] = now
            self._gaps = 0
            self._request(1002)

    # -- MQTT (paho's thread) --------------------------------------------
    def _topic(self, *parts) -> str:
        return "/".join(("elegoo", self.serial) + parts)

    def _on_connect(self, client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:
            log.warning("%s: connection refused (%s)", self.name, reason_code)
            self.set_cmd_message(t("Verbindung abgelehnt ({reason}). Zugangscode und LAN-Modus prüfen.",
                                   reason=reason_code))
            return
        self.registered = False
        client.subscribe(self._topic(self._request_id, "register_response"), qos=1)
        client.subscribe(self._topic("api_status"), qos=1)
        client.subscribe(self._topic(self._client_id, "api_response"), qos=1)
        client.publish(self._topic("api_register"),
                       json.dumps({"client_id": self._client_id, "request_id": self._request_id}), qos=1)

    def _on_disconnect(self, client, userdata, flags, reason_code, properties):
        if self.online:
            log.info("%s: disconnected (%s)", self.name, reason_code)
        self.online = self.registered = False

    def _on_message(self, client, userdata, msg):
        try:
            data = json.loads(msg.payload)
        except ValueError:
            return
        if not isinstance(data, dict):
            return
        self._last_rx = time.time()
        topic = msg.topic
        if topic.endswith("/register_response"):
            if data.get("error") == "ok":
                log.info("%s: connected", self.name)
                self.registered = self.online = True
                self._request(1001)
                self._request(1002)
                self._request(2005)
                self._request(1042, {"enable": True})  # camera stream on
            else:
                reason = data.get("error") or "?"
                log.warning("%s: registration refused (%s)", self.name, reason)
                if "too many" in str(reason):
                    self.set_cmd_message(t("Zu viele Verbindungen zum Drucker. Elegoo-App oder Slicer schliessen."))
            return
        if data.get("type") == "PONG":
            return
        method, result = data.get("method"), data.get("result")
        if not isinstance(result, dict):
            return
        with self._lock:
            if method == 6000:  # changed fields only
                seq = data.get("id")
                if isinstance(seq, int) and self._last_seq is not None and seq != self._last_seq + 1:
                    self._gaps += 1
                self._last_seq = seq if isinstance(seq, int) else self._last_seq
                _merge(self.status, result)
                self._note_job()
            elif method == 6008:
                self.attrs.update(result)
            else:
                fut = self._waiting.pop(data.get("id"), None)
                if fut is not None and self._loop:
                    self._loop.call_soon_threadsafe(lambda f=fut, r=result: f.done() or f.set_result(r))
                asked = self._pending.pop(("id", data.get("id")), None)
                if asked == 1002 and isinstance(result.get("machine_status"), dict):
                    self.status = result
                    self._note_job()
                elif asked == 1001:
                    self.attrs.update(result)
                elif asked == 2005 and isinstance(result.get("canvas_info"), dict):
                    self.canvas = result["canvas_info"]
                elif asked in (1021, 1022, 1023, 1029) and _int(result.get("error_code")):
                    self.set_cmd_message(t("Drucker hat den Befehl abgelehnt (Code {code}).",
                                           code=result.get("error_code")))

    def _publish_raw(self, payload: dict):
        if self._client and self.registered:
            self._client.publish(self._topic(self._client_id, "api_request"), json.dumps(payload), qos=1)

    def _request(self, method: int, params: dict | None = None, fut=None) -> int:
        with self._lock:
            rid = self._next_id
            self._next_id += 1
            self._pending[("id", rid)] = method
            if fut is not None:
                self._waiting[rid] = fut
        self._publish_raw({"id": rid, "method": method, "params": params or {}})
        return rid

    async def _ask(self, method: int, params: dict, timeout: float = 10) -> dict | None:
        """Request and wait for the answer."""
        if not self.registered:
            return None
        fut = asyncio.get_running_loop().create_future()
        rid = self._request(method, params, fut)
        try:
            return await asyncio.wait_for(fut, timeout)
        except asyncio.TimeoutError:
            self._waiting.pop(rid, None)
            return None

    async def fetch_job_meta(self, st: dict) -> dict | None:
        """Filament weight (grams, from the slicer) and preview image of the running file."""
        with self._lock:
            name = (self.status.get("print_status") or {}).get("filename")
        if not name:
            return None
        out = {}
        detail = await self._ask(1046, {"storage_media": "local", "filename": name}) or {}
        grams = _num(detail.get("total_filament_used"))
        if grams and grams > 0:
            out["weight_g"] = grams
            kinds = [str(c.get("name") or "").strip() for c in detail.get("color_map") or [] if isinstance(c, dict)]
            if len(kinds) == 1 and kinds[0]:
                out["materials"] = [{"type": kinds[0], "g": grams}]
            log.info("%s: file needs %s g filament", self.name, grams)
        else:
            log.info("%s: no filament weight in the file details", self.name)
        thumb = await self._ask(1045, {"storage_media": "local", "file_name": name}) or {}
        data = thumb.get("thumbnail")
        if isinstance(data, str) and data:
            try:
                raw = base64.b64decode(data.split(",", 1)[-1])
                if raw[:4] == b"\x89PNG":
                    out["thumb"], out["thumb_type"] = raw, "image/png"
            except ValueError:
                pass
        return out or None

    # -- state -----------------------------------------------------------
    def _note_job(self):
        """Called with every status change (the end of a print can be very short)."""
        ms, ps = self.status.get("machine_status") or {}, self.status.get("print_status") or {}
        progress = ps.get("progress") if ps.get("progress") is not None else ms.get("progress")
        self._job_track(self._state(ms, ps), ps.get("filename"), _num(progress), _int(ps.get("remaining_time_sec")),
                        codes=(ms.get("status"), ms.get("sub_status"), ps.get("state")),
                        used_mm=_num(ps.get("filament_used")))

    def _state(self, ms: dict, ps: dict) -> str:
        code, sub = _int(ms.get("status")), _int(ms.get("sub_status")) or 0
        job = str(ps.get("state") or "").lower()
        has_file = bool(ps.get("filename"))
        if code == ST_ESTOP:
            return "error"
        if code == ST_POWER_LOSS or sub in SUB_PAUSED or job == "paused":
            return "paused"
        if sub in SUB_CANCELLED:
            return "cancelled"
        if sub == SUB_FINISHED:
            return "finished"
        if code == ST_PRINTING:
            return "preparing" if sub in SUB_HEATING else "printing"
        if code == ST_IDLE:
            return JOB_END.get(job, "idle") if has_file else "idle"
        # busy phases (levelling, homing, file transfer …): part of a job when one is loaded
        return "preparing" if has_file and job in ("printing", "") else "idle"

    def snapshot(self) -> dict:
        st = self.base_state()
        st["online"] = self.online
        if not self.online:
            return st
        with self._lock:
            s = json.loads(json.dumps(self.status))
            canvas = json.loads(json.dumps(self.canvas))
            attrs = dict(self.attrs)
        ms, ps = s.get("machine_status") or {}, s.get("print_status") or {}
        state = self._state(ms, ps)
        errors = [e for e in (ms.get("exception_status") or []) if e not in (0, None)]
        if errors:
            codes = ", ".join(str(e) for e in errors)
            st["error"] = t("Druckerfehler {code}", code=codes)
            if state == "idle":
                state = "error"
            key = tuple(errors)
            if key not in self._seen_exceptions:
                self._seen_exceptions.add(key)
                log.info("%s: printer reports error code(s) %s", self.name, codes)
        state, file = self._job_view(state, ps.get("filename"))
        ps = {**ps, "filename": file}
        st["state"] = state
        if ps.get("filename") and state != "idle":
            st["filename"] = os.path.basename(str(ps["filename"]))
            progress = ps.get("progress") if ps.get("progress") is not None else ms.get("progress")
            st["progress"] = 100 if state == "finished" else _int(progress)
            st["layer"] = _int(ps.get("current_layer"))
            st["total_layers"] = _int(ps.get("total_layer"))
            st["elapsed_s"] = _int(ps.get("print_duration"))
            if state in ("printing", "paused", "preparing"):
                left = _int(ps.get("remaining_time_sec"))
                st["remaining_s"] = max(0, left) if left is not None else None
            used = _num(ps.get("filament_used")) or self._job.get("used_mm")
            st["filament_used_mm"] = used if used and used > 0 else None
        temps = []
        ex, bed, box = s.get("extruder") or {}, s.get("heater_bed") or {}, s.get("ztemperature_sensor") or {}
        if ex:
            temps.append({"label": "nozzle", "cur": _num(ex.get("temperature")), "target": _num(ex.get("target"))})
        if bed:
            temps.append({"label": "bed", "cur": _num(bed.get("temperature")), "target": _num(bed.get("target"))})
        if box.get("temperature") is not None:
            temps.append({"label": "chamber", "cur": _num(box.get("temperature")), "target": None})
        st["temps"] = temps
        led = s.get("led")
        if isinstance(led, dict) and led.get("status") is not None:
            st["light"] = (_int(led.get("status")) or 0) > 0
        st["filaments"] = self._canvas_filaments(canvas)
        versions = []
        if attrs.get("machine_model"):
            versions.append({"label": t("Modell"), "value": str(attrs["machine_model"])})
        fw = attrs.get("software_version")
        if isinstance(fw, dict):
            fw = fw.get("ota_version") or fw.get("mcu_version")
        if fw:
            versions.append({"label": "Firmware", "value": str(fw)})
        st["versions"] = versions
        return st

    @staticmethod
    def _canvas_filaments(canvas: dict) -> list:
        """CANVAS: material, colour and brand per tray. It reports no remaining amount."""
        out = []
        units = [u for u in canvas.get("canvas_list") or [] if isinstance(u, dict) and u.get("connected")]
        active = (canvas.get("active_canvas_id"), canvas.get("active_tray_id"))
        for unit in units:
            cid = _int(unit.get("canvas_id")) or 0
            for tray in unit.get("tray_list") or []:
                tid = _int(tray.get("tray_id"))
                if tid is None:
                    continue
                present = (_int(tray.get("status")) or 0) > 0
                material = str(tray.get("filament_type") or "").strip() if present else ""
                color = str(tray.get("filament_color") or "").strip().lower()
                out.append({
                    "uid": None,
                    "slot": str(tid + 1) if len(units) == 1 else f"{cid + 1}-{tid + 1}",
                    "type": material,
                    "color": color if material and len(color) == 7 and color.startswith("#") else None,
                    "vendor": str(tray.get("brand") or "") if material else "",
                    "name": str(tray.get("filament_name") or "") if material else "",
                    "active": (_int(tray.get("status")) == 2) or (cid, tid) == active and material != "",
                    "remain": None,
                })
        return out

    # -- actions ---------------------------------------------------------
    async def command(self, action: str):
        if not self.registered:
            raise PrinterError(t("Drucker ist nicht erreichbar"))
        method = {"pause": 1021, "resume": 1023, "stop": 1022,
                  "light_on": 1029, "light_off": 1029}.get(action)
        if method is None:
            raise PrinterError(t("Unbekannter Befehl: {action}", action=action))
        params = {}
        if action.startswith("light"):
            on = action == "light_on"
            params = {"brightness": 255 if on else 0, "power": 1 if on else 0}
        self._request(method, params)
        log.info("%s: command %s sent", self.name, action)

    async def send_file(self, path: str, filename: str, opts: dict):
        raise PrinterError(t("Dateien senden ist bei Elegoo-Druckern noch nicht möglich."))

    def camera_sources(self) -> list:
        if self.cfg.get("camera") is False:
            return []
        entity = (self.cfg.get("camera_entity") or "").strip()
        if entity:  # camera from Home Assistant, e.g. when the Elegoo integration already holds it
            return [{"id": f"{self.id}-cam", "name": self.name, "url": entity,
                     "mode": "ha_camera", "printer_id": self.id}]
        url = (self.cfg.get("camera_url") or "").strip() or f"http://{self.host}:8080/?action=stream"
        return [{"id": f"{self.id}-cam", "name": self.name, "url": url, "mode": "ffmpeg",
                 "printer_id": self.id}]



# -- the same printer, read from the Elegoo integration in Home Assistant ----------------
# print_status of the integration (lower-case names) → normalized state
HA_STATES = {
    "printing": "printing", "printing_recovery": "printing", "resuming": "printing",
    "pausing": "paused", "paused": "paused", "recovery": "paused",
    "stopping": "cancelled", "stopped": "cancelled", "complete": "finished", "error": "failed",
    "preheating": "preparing", "homing": "preparing", "leveling": "preparing", "loading": "preparing",
    "file_checking": "preparing", "printers_checking": "preparing", "resonance_testing": "preparing",
}
OFF = ("unavailable", "unknown", "none", "", None)
HA_POLL_S = 3


def _seconds(value, unit) -> int | None:
    v = _num(value, 3)
    if v is None:
        return None
    factor = {"ms": 0.001, "s": 1, "min": 60, "h": 3600, "d": 86400}.get(str(unit or "ms"), 0.001)
    return int(v * factor)


class ElegooHaPrinter(_JobEnd, BasePrinter):
    """Elegoo printer whose data comes from the Elegoo integration in Home Assistant
    (one connection to the printer less). Commands go through its buttons and light."""
    type = "elegoo"

    def __init__(self, cfg: dict):
        super().__init__(cfg)
        self.machine_id = (cfg.get("ha_device") or "").strip()
        self.ent: dict = {}
        self.vals: dict = {}
        self.online = False
        self._task = None
        self._note = None
        self._job_init()

    async def start(self):
        self._task = asyncio.create_task(self._run())

    async def stop(self):
        if self._task:
            self._task.cancel()

    def _say(self, text):
        if text != self._note:
            self._note = text
            log.info("%s: %s", self.name, text)

    async def _run(self):
        from .. import ha
        while True:
            try:
                if not ha.available():
                    self._say("Home Assistant is not connected")
                elif not self.machine_id:
                    devices = await ha.elegoo_devices()
                    if len(devices) == 1:  # only one printer in the integration: take it
                        self.machine_id = devices[0]["machine_id"]
                    else:
                        self._say(f"choose the printer of the Elegoo integration ({len(devices)} found)")
                if self.machine_id:
                    if not self.ent:
                        self.ent = await ha.elegoo_entities(self.machine_id)
                        self._say(f"Elegoo integration: {len(self.ent)} entities")
                    raw = await ha.states_of(sorted(set(self.ent.values())))
                    self.vals = {k: raw.get(e) or {} for k, e in self.ent.items()}
                    status = (self.vals.get("print_status") or {}).get("s")
                    nozzle = (self.vals.get("nozzle_temp") or {}).get("s")
                    self.online = status not in OFF or nozzle not in OFF
                    if self.online:
                        self._job_track(self._ha_state(), self._v("filename"), _num(self._v("percent_complete")),
                                        _seconds(self._v("ticks_remaining"),
                                                 (self.vals.get("ticks_remaining") or {}).get("u")),
                                        codes=(status, self._v("current_status")))
                else:
                    self.online = False
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                self.online = False
                self.ent = {}  # read the entities again next time
                self._say(f"Home Assistant: {redact(exc)}")
            await asyncio.sleep(HA_POLL_S)

    def _v(self, key):
        s = (self.vals.get(key) or {}).get("s")
        return None if s in OFF else s

    def _ha_state(self) -> str:
        state = HA_STATES.get(str(self._v("print_status") or "idle").lower(), "idle")
        return "idle" if state == "preparing" and not self._v("filename") else state

    def snapshot(self) -> dict:
        st = self.base_state()
        st["online"] = self.online
        if not self.online:
            return st
        state, filename = self._job_view(self._ha_state(), self._v("filename"))
        err = str(self._v("print_error") or "none").lower()
        if err not in ("none", "0"):
            st["error"] = t("Druckerfehler {code}", code=err)
            if state == "idle":
                state = "error"
        st["state"] = state
        if filename and state != "idle":
            st["filename"] = os.path.basename(str(filename))
            st["progress"] = 100 if state == "finished" else _int(self._v("percent_complete"))
            st["layer"] = _int(self._v("current_layer"))
            st["total_layers"] = _int(self._v("total_layers"))
            st["elapsed_s"] = _seconds(self._v("current_ticks"), (self.vals.get("current_ticks") or {}).get("u"))
            if state in ("printing", "paused", "preparing"):
                st["remaining_s"] = _seconds(self._v("ticks_remaining"),
                                             (self.vals.get("ticks_remaining") or {}).get("u"))
        temps = []
        if self._v("nozzle_temp") is not None:
            temps.append({"label": "nozzle", "cur": _num(self._v("nozzle_temp")),
                          "target": _num(self._v("target_nozzle_temp"))})
        if self._v("bed_temp") is not None:
            temps.append({"label": "bed", "cur": _num(self._v("bed_temp")),
                          "target": _num(self._v("target_bed_temp"))})
        if self._v("temp_of_box") is not None:
            temps.append({"label": "chamber", "cur": _num(self._v("temp_of_box")), "target": None})
        st["temps"] = temps
        light = self._v("second_light")
        if light in ("on", "off"):
            st["light"] = light == "on"
        st["filaments"] = self._slots()
        return st

    def _slots(self) -> list:
        """CANVAS trays A1–A4 of the integration (material, colour, brand). No fill level."""
        out = []
        active = _int(self._v("active_tray_id"))
        for i in range(1, 5):
            material = str(self._v(f"a{i}_attributes") or "").strip()
            color = str(self._v(f"a{i}_color") or "").strip().lower()
            if not material and not color and f"a{i}_color" not in self.ent:
                continue
            out.append({
                "uid": None, "slot": str(i), "type": material,
                "color": color if material and len(color) == 7 and color.startswith("#") else None,
                "vendor": str((self.vals.get(f"a{i}_attributes") or {}).get("b") or "") if material else "",
                "name": str(self._v(f"a{i}_name") or "") if material else "",
                "active": material != "" and active == i - 1,  # the integration counts trays from 0
                "remain": None,
            })
        return out

    async def fetch_job_meta(self, st: dict) -> dict | None:
        """Filament weight of the running file: the Elegoo integration reads it from the printer's
        file details (sensor «Total Filament Used», grams, with the file name as attribute)."""
        val = self.vals.get("total_filament_used") or {}
        grams = _num(val.get("s"))
        name = os.path.basename(str(val.get("f") or ""))
        if not grams or grams <= 0 or (name and st.get("filename") and name != st["filename"]):
            return None
        log.info("%s: file needs %s g filament (Elegoo integration)", self.name, grams)
        return {"weight_g": grams}

    async def command(self, action: str):
        from .. import ha
        if not self.online:
            raise PrinterError(t("Drucker ist nicht erreichbar"))
        try:
            if action in ("light_on", "light_off"):
                entity = self.ent.get("second_light")
                if not entity:
                    raise PrinterError(t("Die Elegoo-Integration hat kein Licht für diesen Drucker."))
                await ha.set_light(entity, action == "light_on")
            else:
                key = {"pause": "pause_print", "resume": "resume_print", "stop": "stop_print"}.get(action)
                if key is None:
                    raise PrinterError(t("Unbekannter Befehl: {action}", action=action))
                entity = self.ent.get(key)
                if not entity:
                    raise PrinterError(t("Die Elegoo-Integration hat keinen Knopf «{action}».", action=key))
                await ha.press(entity)
        except ha.HAError as exc:
            raise PrinterError(str(exc)) from exc
        log.info("%s: command %s sent through Home Assistant", self.name, action)

    async def send_file(self, path: str, filename: str, opts: dict):
        raise PrinterError(t("Dateien senden ist bei Elegoo-Druckern noch nicht möglich."))

    def camera_sources(self) -> list:
        if self.cfg.get("camera") is False:
            return []
        override = (self.cfg.get("camera_url") or "").strip()
        if override:
            return [{"id": f"{self.id}-cam", "name": self.name, "url": override, "mode": "ffmpeg",
                     "printer_id": self.id}]
        entity = (self.cfg.get("camera_entity") or "").strip() or self.ent.get("chamber_camera")
        if entity:
            return [{"id": f"{self.id}-cam", "name": self.name, "url": entity, "mode": "ha_camera",
                     "printer_id": self.id}]
        return []
