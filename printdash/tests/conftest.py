"""Shared setup for the tests.

The app reads PRINTDASH_DATA when it is imported, so the temporary data folder
has to be set before anything from `app` is imported.
"""
import os
import tempfile

_DATA = tempfile.mkdtemp(prefix="printdash-test-")
os.environ["PRINTDASH_DATA"] = _DATA
os.environ.setdefault("PRINTDASH_MEDIA", os.path.join(_DATA, "media"))
os.environ.setdefault("PRINTDASH_SHARE", os.path.join(_DATA, "share"))

import pytest  # noqa: E402


@pytest.fixture
def data_dir():
    return _DATA
