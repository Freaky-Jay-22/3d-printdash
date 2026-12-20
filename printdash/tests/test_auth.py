import time

from app import auth


def test_hash_and_verify():
    stored = auth.hash_password("secret123")
    assert auth.is_hashed(stored)
    assert "secret123" not in stored
    assert auth.verify_password("secret123", stored)
    assert not auth.verify_password("wrong", stored)
    assert not auth.verify_password("secret123", "")


def test_same_password_gets_different_salt():
    assert auth.hash_password("abc123") != auth.hash_password("abc123")


def test_legacy_plain_text_password():
    assert auth.verify_password("plain", "plain")
    assert not auth.verify_password("other", "plain")


def test_token_roundtrip():
    stored = auth.hash_password("pw1234")
    token = auth.make_token(stored)
    assert auth.check_token(token, stored)


def test_token_invalid_after_password_change():
    token = auth.make_token(auth.hash_password("old-pw"))
    assert not auth.check_token(token, auth.hash_password("new-pw"))


def test_token_expired_or_tampered():
    stored = auth.hash_password("pw1234")
    assert not auth.check_token(auth.make_token(stored, days=-1), stored)
    expires, sig = auth.make_token(stored).split(".", 1)
    assert not auth.check_token(f"{int(expires) + 999}.{sig}", stored)
    for junk in ("", "abc", "123", "x.y"):
        assert not auth.check_token(junk, stored)


def test_brake_after_too_many_failures(monkeypatch):
    ip = "10.9.8.7"
    auth.reset_fails(ip)
    for _ in range(auth.MAX_FAILS - 1):
        auth.record_fail(ip)
    assert auth.blocked_for(ip) == 0
    auth.record_fail(ip)
    assert auth.blocked_for(ip) > 0
    assert auth.blocked_for("10.9.8.8") == 0  # other addresses are not affected
    # after the window the address may try again
    later = time.time() + auth.WINDOW + 1
    monkeypatch.setattr(auth.time, "time", lambda: later)
    assert auth.blocked_for(ip) == 0


def test_verify_cached():
    stored = auth.hash_password("cached-pw")
    assert auth.verify_cached("cached-pw", stored)
    assert auth.verify_cached("cached-pw", stored)  # second time from the cache
    assert not auth.verify_cached("nope", stored)
