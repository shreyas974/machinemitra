"""Server-side ticket writer: an LLM drafts the ticket from the facts the phone measured, and the same guardrails
as the app (web/app/js/agent.js) decide whether it may be shown. Without a key the server answers 503 and the app
keeps its own rule-based ticket."""
from __future__ import annotations

import json
import os
import re

import requests
from pydantic import BaseModel, Field, ValidationError

BANNED = ["replace", "replacement", "diagnos", "has failed", "is broken", "definitely", "guarantee",
          "बदलें", "बदल दें", "बदलना होगा", "खराब हो गया", "निश्चित रूप से"]

SYSTEM = """You write maintenance tickets for MachineMitra, which checks machine sound in small Indian workshops.
Use ONLY the facts given. Reply with JSON: {"machine", "severity": "watch"|"inspect-soon"|"stop-and-inspect",
"language": "en"|"hi", "summary", "evidence": [2-4 short lines, each quoting a number from the facts with its unit],
"whatChanged", "checks": [3-5 short steps], "safety"}.
Never diagnose a fault and never tell anyone to replace a part: say what to CHECK or INSPECT.
Severity: watch if ratio <= 1.25; inspect-soon if ratio <= 2 or fewer than 3 recent checks were over the line;
stop-and-inspect only otherwise. If language is "hi", write every text value in simple Hindi (Devanagari),
keeping numbers and units as digits. The safety line always says to stop the machine and isolate power first."""


class Ticket(BaseModel):
    machine: str
    severity: str = Field(pattern="^(watch|inspect-soon|stop-and-inspect)$")
    language: str = Field(pattern="^(en|hi)$")
    summary: str
    evidence: list[str] = Field(min_length=2, max_length=5)
    whatChanged: str
    checks: list[str] = Field(min_length=3, max_length=6)
    safety: str


def llm_config() -> tuple[str, str, str] | None:
    if os.getenv("GEMINI_API_KEY"):
        return "gemini", os.getenv("GEMINI_MODEL", "gemini-2.5-flash"), os.environ["GEMINI_API_KEY"]
    if os.getenv("OPENAI_API_KEY"):
        return "openai", os.getenv("OPENAI_MODEL", "gpt-4o-mini"), os.environ["OPENAI_API_KEY"]
    return None


def _call(prompt: str) -> str:
    provider, model, key = llm_config()
    if provider == "gemini":
        r = requests.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                          params={"key": key}, timeout=45,
                          json={"systemInstruction": {"parts": [{"text": SYSTEM}]},
                                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2}})
        r.raise_for_status()
        return r.json()["candidates"][0]["content"]["parts"][0]["text"]
    base = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
    r = requests.post(f"{base}/chat/completions", headers={"Authorization": f"Bearer {key}"}, timeout=45,
                      json={"model": model, "temperature": 0.2, "response_format": {"type": "json_object"},
                            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]})
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


def _nums(text: str) -> set[float]:
    """Numbers compared by value, so a ticket's 2.60 cites the fact 2.6."""
    return {round(float(n), 2) for n in re.findall(r"-?\d+(?:\.\d+)?", text)}


def guardrails(t: Ticket, facts: dict) -> list[str]:
    problems = []
    blob = json.dumps(t.model_dump(), ensure_ascii=False).lower()
    problems += [f'forbidden wording "{w}"' for w in BANNED if w in blob]
    fact_nums = _nums(json.dumps(facts))
    if sum(1 for e in t.evidence if _nums(e) & fact_nums) < 2:
        problems.append("fewer than two evidence lines quote a measured number")
    if facts.get("ratio", 0) <= 1.25 and t.severity == "stop-and-inspect":
        problems.append("severity too high for the score")
    return problems


def write(facts: dict, language: str) -> tuple[Ticket, str]:
    """Return (ticket, source). Raises RuntimeError when no LLM is configured or no draft passes."""
    cfg = llm_config()
    if not cfg:
        raise RuntimeError("no LLM configured")
    prompt = f"language: {language}\nfacts:\n{json.dumps(facts, ensure_ascii=False, indent=1)}"
    for _ in range(2):
        try:
            t = Ticket.model_validate_json(_call(prompt))
        except (ValidationError, requests.RequestException, KeyError, ValueError) as e:
            prompt += f"\n\nYour last reply could not be used ({type(e).__name__}). Reply with valid JSON only."
            continue
        problems = guardrails(t, facts)
        if not problems and t.language == language:
            return t, f"{cfg[0]}:{cfg[1]}"
        prompt += "\n\nYour last draft broke these rules, fix them: " + "; ".join(problems or ["wrong language"])
    raise RuntimeError("no draft passed the guardrails")
