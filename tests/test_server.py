from fastapi.testclient import TestClient

from server import ticket
from server.main import app

client = TestClient(app)
FACTS = {"machine": {"name": "Fan 1"}, "ratio": 1.45, "patternRatio": 0.82, "bandRatio": 1.45,
         "history": [{"ratio": 0.9, "status": "healthy"}],
         "changes": [{"label": "3.1 kHz–4.2 kHz", "changeDb": 12.1, "z": 6.8, "direction": "louder"}], "overallDb": 1.2}


def test_health_and_site(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    h = client.get("/api/health").json()
    assert h["service"] == "machinemitra" and h["llm"] is False
    assert client.get("/").status_code == 200
    assert client.get("/app/").status_code == 200
    assert client.get("/app/config.json").json() == {"server": True}


def test_ticket_without_llm_is_503(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    r = client.post("/api/ticket", json={"facts": FACTS, "language": "en"})
    assert r.status_code == 503


def test_guardrails_reject_diagnosis_and_uncited_evidence():
    bad = ticket.Ticket(machine="Fan 1", severity="stop-and-inspect", language="en", summary="The bearing has failed.",
                        evidence=["It sounds bad.", "Very loud."], whatChanged="x", checks=["Replace the bearing.", "b", "c"],
                        safety="Stop the machine.")
    problems = ticket.guardrails(bad, FACTS)
    assert any("forbidden" in p for p in problems)
    assert any("number" in p for p in problems)
    good = ticket.Ticket(machine="Fan 1", severity="inspect-soon", language="en", summary="Fan 1 sounds different.",
                         evidence=["Score 1.45 against the alert line.", "3.1–4.2 kHz louder by 12.1 dB."],
                         whatChanged="3.1–4.2 kHz is louder by 12.1 dB.", checks=["Check bearing temperature.", "Check lubrication.", "Look for loose covers."],
                         safety="Stop the machine and isolate power first.")
    assert ticket.guardrails(good, FACTS) == []
