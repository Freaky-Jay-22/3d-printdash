"""Login and access protection, through the real FastAPI app.

The app is used without its startup (no printers are connected), which is
enough for the password handling.
"""
import pytest
from fastapi.testclient import TestClient

from app import auth, history
from app.main import INGRESS_IP, app, manager


@pytest.fixture
def client():
    history.init()
    return TestClient(app)


@pytest.fixture
def password():
    ui = manager.cfg.setdefault("ui", {})
    old = ui.get("password")
    ui["password"] = auth.hash_password("letmein")
    auth.reset_fails("testclient")
    yield "letmein"
    ui["password"] = old
    auth.reset_fails("testclient")


def test_open_without_password(client):
    manager.cfg.setdefault("ui", {})["password"] = ""
    assert client.get("/api/history").status_code == 200


def test_login_required(client, password):
    assert client.get("/api/history").status_code == 401
    assert client.get("/api/config").status_code == 401
    r = client.get("/", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "login"
    # the login page and its files stay reachable
    assert client.get("/login").status_code == 200
    assert client.get("/static/style.css").status_code == 200


def test_login_with_wrong_and_right_password(client, password, monkeypatch):
    monkeypatch.setattr("app.main.asyncio.sleep", _no_sleep)
    assert client.post("/api/login", json={"password": "wrong"}).status_code == 401
    r = client.post("/api/login", json={"password": password})
    assert r.status_code == 200 and auth.COOKIE in r.cookies
    assert client.get("/api/history").status_code == 200
    client.post("/api/logout")
    client.cookies.clear()
    assert client.get("/api/history").status_code == 401


def test_too_many_wrong_passwords(client, password, monkeypatch):
    monkeypatch.setattr("app.main.asyncio.sleep", _no_sleep)
    for _ in range(auth.MAX_FAILS):
        client.post("/api/login", json={"password": "wrong"})
    # blocked now, even with the right password
    assert client.post("/api/login", json={"password": password}).status_code == 429


def test_basic_auth(client, password):
    assert client.get("/api/history", auth=("user", password)).status_code == 200
    assert client.get("/api/history", auth=("user", "wrong")).status_code == 401


def test_secrets_are_not_sent_to_the_browser(client, password):
    r = client.get("/api/config", auth=("user", password))
    assert r.status_code == 200
    assert r.json()["ui"]["password"] == "********"


def test_ingress_needs_no_password(client, password):
    ingress = TestClient(app, client=(INGRESS_IP, 50000))
    assert ingress.get("/api/history").status_code == 200


async def _no_sleep(_seconds):
    return None
