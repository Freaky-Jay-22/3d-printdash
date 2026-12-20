import io
import json
import sqlite3
import zipfile

import pytest

from app import backup


def _zip(files: dict) -> zipfile.ZipFile:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return zipfile.ZipFile(io.BytesIO(buf.getvalue()))


MARKER = json.dumps({"app": "3D-PrintDash", "version": "test"})


def test_rejects_other_zip_files():
    with pytest.raises(backup.BackupError):
        backup._check_zip(_zip({"hello.txt": "hi"}))
    with pytest.raises(backup.BackupError):
        backup._check_zip(_zip({"config.json": "{}", "backup.json": json.dumps({"app": "other"})}))


def test_rejects_broken_json():
    with pytest.raises(backup.BackupError):
        backup._check_zip(_zip({"config.json": "{broken", "backup.json": MARKER}))


def test_only_known_files_are_used():
    z = _zip({"config.json": "{}", "backup.json": MARKER, "filament.json": "{}",
              "snapshots/1_snap.jpg": b"jpg", "snapshots/../../evil.py": "x",
              "../outside.json": "{}", "app/main.py": "x"})
    assert sorted(backup._check_zip(z)) == ["config.json", "filament.json", "snapshots/1_snap.jpg"]


def test_rejects_broken_history_db(tmp_path):
    with pytest.raises(backup.BackupError):
        backup._check_zip(_zip({"config.json": "{}", "backup.json": MARKER, "history.db": b"no database"}))
    db = tmp_path / "h.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE jobs (id INTEGER)")
    con.commit()
    con.close()
    z = _zip({"config.json": "{}", "backup.json": MARKER, "history.db": db.read_bytes()})
    assert "history.db" in backup._check_zip(z)
