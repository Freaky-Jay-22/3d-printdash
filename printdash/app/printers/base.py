"""Common printer interface and the normalized state every driver produces."""
import time

# Normalized states used everywhere in the app
STATES = (
    "offline", "idle", "preparing", "printing", "paused",
    "finished", "failed", "cancelled", "error",
)
ACTIVE_STATES = ("preparing", "printing", "paused")


class PrinterError(Exception):
    """Error with a message that can be shown to the user as-is."""


class BasePrinter:
    type = "base"

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.id = cfg["id"]
        self.name = cfg.get("name") or self.id
        self._cmd_message = None
        self._cmd_message_at = 0.0

    # -- lifecycle -------------------------------------------------------
    async def start(self):
        raise NotImplementedError

    async def stop(self):
        raise NotImplementedError

    # -- state -----------------------------------------------------------
    def snapshot(self) -> dict:
        raise NotImplementedError

    def base_state(self) -> dict:
        msg = self._cmd_message if time.time() - self._cmd_message_at < 20 else None
        return {
            "id": self.id,
            "name": self.name,
            "type": self.type,
            "online": False,
            "state": "offline",
            "progress": None,
            "remaining_s": None,
            "elapsed_s": None,
            "filename": None,
            "layer": None,
            "total_layers": None,
            "temps": [],
            "light": None,
            "error": None,
            "hms": [],
            "filaments": [],
            "cmd_message": msg,
            "file_types": [],
            "versions": [],
            "ams": [],
        }

    def set_cmd_message(self, text):
        self._cmd_message = text
        self._cmd_message_at = time.time()

    def backup_slots(self) -> dict:
        """Automatic backup spools, only as reported by the printer and only while switched on:
        {slot: [slots that take over when it runs out]}, all as text. Used by the filament check."""
        return {}

    # -- actions ---------------------------------------------------------
    async def command(self, action: str):
        """action: pause | resume | stop | light_on | light_off"""
        raise NotImplementedError

    async def send_file(self, path: str, filename: str, opts: dict):
        raise NotImplementedError

    # print again from the history: the file is read back from the printer and goes through the normal
    # print dialog (plate, AMS mapping, options). Printers that can do it set can_reprint = True.
    can_reprint = False

    async def fetch_print_file(self, filename: str, dest: str) -> tuple[str, int | None]:
        """Copy the print file of an earlier job from the printer to dest.
        Returns (file name, plate or None). Raises PrinterError if the file is gone."""
        from ..i18n import t
        raise PrinterError(t("Erneut drucken ist bei diesem Drucker nicht möglich."))

    async def list_print_files(self) -> list[str]:
        """Print files on the printer (only for the test helper)."""
        return []

    async def fetch_job_meta(self, st: dict) -> dict | None:
        """Preview image and filament estimate for the current job:
        {"thumb": bytes, "thumb_type": str, "weight_g": float, "length_m": float}"""
        return None

    def camera_sources(self) -> list:
        """List of {id, name, url, mode} for built-in cameras."""
        return []
