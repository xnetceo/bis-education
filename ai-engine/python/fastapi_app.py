"""
Production FastAPI ASGI entrypoint for BIS Python Smart AI Router.
Delegates cleanly to server.py handlers so routing, guardrails, and XML/native tool calls stay unified.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from server import handle_chat_request, handle_grade_test_request, refresh_nvidia_model_catalog

app = FastAPI(title="BIS Smart AI Router (Python)", version="4.0.0")


@app.on_event("startup")
def startup_catalog() -> None:
    refresh_nvidia_model_catalog()


class ChatRequest(BaseModel):
    message: str = ""
    prompt: str = ""
    mode: str = "chat"
    groupId: str = ""
    bookId: str = ""
    activeUnit: Optional[int] = None
    adaptiveMode: str = "standard"
    memoryFacts: List[Dict[str, Any]] = []
    imageDataUrl: Optional[str] = None
    messages: List[Dict[str, Any]] = []
    user: Dict[str, Any] = {}
    platformState: Dict[str, Any] = {}


@app.get("/health")
def health() -> Dict[str, Any]:
    return {"ok": True, "engine": "python-fastapi-ai-router"}


@app.post("/v1/ai/chat")
def ai_chat(req: ChatRequest) -> Dict[str, Any]:
    status, data = handle_chat_request(req.model_dump())
    if status >= 400:
        raise HTTPException(status_code=status, detail=data.get("error") or "AI xatoligi")
    return data


@app.post("/v1/ai/grade-test")
def grade_test(body: Dict[str, Any]) -> Dict[str, Any]:
    status, data = handle_grade_test_request(body)
    if status >= 400:
        raise HTTPException(status_code=status, detail=data.get("error") or "Test tahlili xatoligi")
    return data
