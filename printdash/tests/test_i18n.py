"""Every text shown to the user must have an English translation.

The German text is the key (see app/i18n.py and app/static/lang/en.js). A
missing key does not break anything, but English users would see German.
"""
import ast
import pathlib
import re

from app import i18n

APP = pathlib.Path(__file__).resolve().parent.parent / "app"


def _python_keys():
    for path in APP.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (isinstance(node, ast.Call) and getattr(node.func, "id", None) == "t" and node.args
                    and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str)):
                yield node.args[0].value, path.name


def test_server_messages_have_english_text():
    missing = sorted({f"{name}: {key!r}" for key, name in _python_keys() if key not in i18n.MESSAGES["en"]})
    assert not missing, "missing in app/i18n.py MESSAGES['en']:\n" + "\n".join(missing)


def test_interface_texts_have_english_text():
    js = (APP / "static" / "app.js").read_text(encoding="utf-8")
    en = (APP / "static" / "lang" / "en.js").read_text(encoding="utf-8")
    keys = set(re.findall(r'\bt\("((?:[^"\\]|\\.)*)"', js))
    known = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:', en, re.M))
    # texts that are the same in both languages
    known |= {"OK"}
    missing = sorted(keys - known)
    assert not missing, "missing in app/static/lang/en.js:\n" + "\n".join(missing)
