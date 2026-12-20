import copy

from app import config


CFG = {
    "printers": [{
        "id": "p1", "type": "bambu", "name": "X1C", "host": "192.168.1.40",
        "access_code": "12345678", "serial": "01S00C123456789",
        "camera_url": "rtsp://admin:topsecret@192.168.1.50/stream",
    }],
    "notify": {},
    "ui": {"password": "pbkdf2$aa$bb"},
}


def test_masked_hides_secrets():
    out = config.masked(CFG)
    p = out["printers"][0]
    assert p["access_code"] == config.MASK
    assert p["host"] == "192.xx.xx.xx"
    assert p["serial"].startswith("01S") and "123456789" not in p["serial"]
    assert "topsecret" not in p["camera_url"] and "192.168.1.50" not in p["camera_url"]
    assert out["ui"]["password"] == config.MASK
    assert CFG["printers"][0]["access_code"] == "12345678"  # original untouched


def test_unmask_restores_unchanged_values():
    back = config.unmask(config.masked(CFG), CFG)
    p = back["printers"][0]
    for key in ("access_code", "host", "serial", "camera_url"):
        assert p[key] == CFG["printers"][0][key]
    assert back["ui"]["password"] == CFG["ui"]["password"]


def test_unmask_keeps_new_values():
    sent = config.masked(CFG)
    sent["printers"][0]["host"] = "10.0.0.5"
    sent["printers"][0]["access_code"] = "87654321"
    back = config.unmask(sent, CFG)
    assert back["printers"][0]["host"] == "10.0.0.5"
    assert back["printers"][0]["access_code"] == "87654321"


def test_unmask_gives_new_items_an_id():
    sent = copy.deepcopy(config.masked(CFG))
    sent["cameras"] = [{"name": "Garage", "url": "http://cam/"}]
    back = config.unmask(sent, CFG)
    assert back["cameras"][0]["id"]


def test_redact():
    text = config.redact("ffmpeg: rtsp://user:pass@10.0.0.1/live failed")
    assert "pass" not in text and "rtsp://***@10.0.0.1/live" in text


def test_save_and_load(data_dir):
    cfg = copy.deepcopy(config.DEFAULT_CONFIG)
    cfg["printers"] = [{"id": "abc", "type": "moonraker", "name": "Voron"}]
    config.save(cfg)
    loaded = config.load()
    assert loaded["printers"][0]["name"] == "Voron"
    assert loaded["camera"] == config.DEFAULT_CONFIG["camera"]  # defaults are filled in
