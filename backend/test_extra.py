import sqlite3
import pytest
from fastapi.testclient import TestClient
import app as m
from conftest import approve
import evaluate

S3 = ("Send 50 shirts, 30 medium and 30 large at Rs. 350 each. Transport Rs. 500. Advance 50%. "
      "Delivery to Gandhi Market, Bengaluru on 5 December. Balance in 15 days.")


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(m, "DB", str(tmp_path / "t.db"))
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    return TestClient(m.app)


def confirm(api):
    o = api.post("/api/orders", json={"text": S3}).json()
    api.headers["Authorization"] = "Bearer " + o["owner_token"]
    api.post(f"/api/orders/{o['id']}/answer", json={"field": "qty", "value": "60"})
    approve(api, o["links"]["buyer"])
    return o, approve(api, o["links"]["seller"]).json()


def test_kannada_and_kanglish_extraction():
    f, _, _ = m.extract("50 ಶರ್ಟ್, 350 ರೂಪಾಯಿ, ಅರ್ಧ advance, transport ucchita.")
    assert (f["qty"], f["price"], f["advance"], f["transport"]) == (50, 350, 50, 0)
    f, _, _ = m.extract("Namge 40 shirts beku, 350 rupayi ondu, ardha advance.")
    assert (f["qty"], f["price"], f["advance"]) == (40, 350, 50)


def test_receipt_matches_then_detects_change(api, tmp_path):
    o, v = confirm(api)
    assert v["status"] == "confirmed"
    r = api.get(f"/api/orders/{o['id']}/receipt").json()
    assert r["stored"] and r["matches"] and len(r["digest"]) == 64
    c = sqlite3.connect(str(tmp_path / "t.db"))
    c.execute("update versions set fields=replace(fields, '350', '999')")
    c.commit()
    assert api.get(f"/api/orders/{o['id']}/receipt").json()["matches"] is False


def test_no_receipt_before_both_approve(api):
    o = api.post("/api/orders", json={"text": S3}).json()
    api.headers["Authorization"] = "Bearer " + o["owner_token"]
    assert api.get(f"/api/orders/{o['id']}/receipt").json()["stored"] is False


def test_ai_disagreement_asks_user(api, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "dummy")
    monkeypatch.setattr(m.ai, "llm_extract", lambda t: {"qty": 55, "price": 350, "product": "shirts"})
    o = api.post("/api/orders", json={"text": "Send 50 shirts at Rs. 350 each."}).json()
    api.headers["Authorization"] = "Bearer " + o["owner_token"]
    assert any(q["k"] == "qty" and q["conflict"] for q in o["questions"])
    assert api.get("/api/mode").json()["mode"] == "ai"
    o = api.post(f"/api/orders/{o['id']}/answer", json={"field": "qty", "value": "50"}).json()
    assert not any(q["k"] == "qty" for q in o["questions"])


def test_ai_only_field_needs_transcript_evidence():
    f, ev, hint = {"qty": 50}, {}, {}
    m.ai.cross_check("Send 50 shirts, delivery 5 December", f, ev, hint, {"delivery": "5 December", "address": "Mars"})
    assert f["delivery"] == "5 December" and "address" not in f


def test_benchmark_runs_keyless(api):
    b = api.get("/api/benchmark").json()
    assert b["mode"] == "keyless" and b["cases"] == 12 and b["live_llm"] == "not run"
    assert b["overall"]["exact_match"] == b["cases"] and not b["failures"]
