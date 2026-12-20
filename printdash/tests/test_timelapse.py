import pytest

from app import timelapse


@pytest.mark.parametrize("folder, clean", [
    ("3d-printdash/timelapse", "3d-printdash/timelapse"),
    ("../../etc", "etc"),
    ("/absolute/path", "absolute/path"),
    ("a\\..\\b", "a/b"),
    ("./x/./y/", "x/y"),
    ("Drucker: <neu>", "Drucker_ _neu_"),
    ("", ""),
])
def test_clean_folder(folder, clean):
    assert timelapse.clean_folder(folder) == clean


def test_target_dir_stays_inside_the_storage():
    cfg = {"timelapse": {"storage": "media", "folder": "../../../etc"}}
    assert timelapse.target_dir(cfg).startswith(timelapse.ROOTS["media"])
    # unknown storage falls back to the internal folder
    assert timelapse.target_dir({"timelapse": {"storage": "/etc"}}) == timelapse.ROOTS["data"]


def test_settings_are_clamped():
    s = timelapse.settings({"timelapse": {"fps": 1000, "keep_days": -5}})
    assert s["fps"] == 60 and s["keep_days"] == 0
    assert timelapse.settings({"timelapse": {"fps": "abc"}})["fps"] == 25
