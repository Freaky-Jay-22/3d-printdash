from .base import BasePrinter, PrinterError, ACTIVE_STATES  # noqa: F401
from .bambu import BambuPrinter
from .moonraker import MoonrakerPrinter
from .creality import CrealityPrinter
from .elegoo import ElegooPrinter, ElegooHaPrinter

DRIVERS = {"bambu": BambuPrinter, "moonraker": MoonrakerPrinter, "creality": CrealityPrinter,
           "elegoo": ElegooPrinter}


def create(cfg: dict) -> BasePrinter:
    if cfg.get("type") == "elegoo" and cfg.get("source") == "ha":
        return ElegooHaPrinter(cfg)  # data from the Elegoo integration in Home Assistant
    return DRIVERS[cfg.get("type", "moonraker")](cfg)
