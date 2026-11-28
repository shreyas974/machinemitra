"""MachineMitra server: serves the website and the app, and offers an LLM ticket writer to the app.

Detection never runs here: every recording is scored on the phone. The app sends only the measured facts
(scores, the changed frequency bands, the machine's name) when it asks this server for a ticket.

Run:  uvicorn server.main:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import ticket

load_dotenv()
ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DOCS = ROOT / "docs"

app = FastAPI(title="MachineMitra", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")


class TicketRequest(BaseModel):
    facts: dict
    language: str = "en"


@app.get("/api/health")
def health() -> dict:
    cfg = ticket.llm_config()
    return {"service": "machinemitra", "llm": bool(cfg), "model": cfg[1] if cfg else None}


@app.post("/api/ticket")
def write_ticket(req: TicketRequest) -> dict:
    if req.language not in ("en", "hi"):
        raise HTTPException(422, "language must be en or hi")
    try:
        t, source = ticket.write(req.facts, req.language)
    except RuntimeError as e:
        raise HTTPException(503, str(e)) from e
    return {"ticket": t.model_dump(), "source": source}


@app.get("/api/benchmark")
def benchmark() -> dict:
    """The benchmark reports in docs/, as Markdown, for anyone checking the numbers."""
    return {p.stem: p.read_text(encoding="utf-8") for p in sorted(DOCS.glob("results_*.md"))}


@app.get("/app/config.json")
def app_config() -> JSONResponse:
    # the static site ships {"server": false}; here the app learns that this server answers
    return JSONResponse({"server": True}, headers={"Cache-Control": "no-store"})


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
