import pytest
from fastapi.testclient import TestClient
import app as m
from conftest import approve

S1 = "Send 50 blue shirts, 30 medium and 20 large, at Rs. 350 each. Delivery Monday. Half payment now."
S3 = ("Send 50 shirts, 30 medium and 30 large at Rs. 350 each. Transport Rs. 500. Advance 50%. "
      "Delivery to Gandhi Market, Bengaluru on 5 December. Balance in 15 days.")


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(m, "DB", str(tmp_path / "t.db"))
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    return TestClient(m.app)


def test_keyless_mode_and_main_screen(api):
    assert api.get("/api/mode").json()["mode"] == "keyless"
    assert api.get("/").status_code == 200


def test_decimal_money_is_provisional_until_transport(api):
    o = api.post("/api/orders", json={"text": S1}).json()
    api.headers["Authorization"] = "Bearer " + o["owner_token"]
    assert o["money"]["goods"] == "17500.00" and o["money"]["advance"] == "8750.00" and not o["money"]["final"]
    keys = [q["k"] for q in o["questions"]]
    assert "transport" in keys and "delivery" in keys and "address" in keys
    o = api.post(f"/api/orders/{o['id']}/answer", json={"field": "transport", "value": "500"}).json()
    assert o["money"]["grand"] == "18000.00" and o["money"]["advance"] == "9000.00" and o["money"]["final"]


def test_conflict_is_asked_not_guessed(api):
    o = api.post("/api/orders", json={"text": S3}).json()
    api.headers["Authorization"] = "Bearer " + o["owner_token"]
    assert o["questions"][0]["conflict"] and o["status"] == "incomplete"
    t = o["links"]["buyer"]
    assert approve(api, t).status_code == 409


def test_approval_invalidation(api):
    o = api.post("/api/orders", json={"text": S3}).json()
    api.headers["Authorization"] = "Bearer " + o["owner_token"]
    oid, b, s = o["id"], o["links"]["buyer"], o["links"]["seller"]
    v = api.post(f"/api/orders/{oid}/answer", json={"field": "qty", "value": "60"}).json()
    assert v["status"] == "awaiting_approval"
    approve(api, b)
    v = approve(api, s).json()
    assert v["status"] == "confirmed"
    n = v["version"]
    v = api.post(f"/api/orders/{oid}/correct", json={"text": "make it 70"}).json()
    assert v["version"] == n + 1 and v["status"] == "awaiting_approval"
    assert v["approvals"] == {"buyer": None, "seller": None}
    assert v["history"][-2]["approved"] == ["buyer", "seller"] and not v["history"][-2]["valid"]
