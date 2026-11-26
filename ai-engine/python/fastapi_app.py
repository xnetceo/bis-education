"""
Production FastAPI ASGI entrypoint for BIS Python Smart AI Router.
Run in production with: uvicorn fastapi_app:app --host 0.0.0.0 --port 4090
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from router_logic import (
    MODEL_KIMI_PRO,
    MODEL_MISTRAL_LARGE,
    MODEL_PRIMARY_TEXT,
    MODEL_PRIMARY_VISION,
    build_role_scoped_system_prompt,
    choose_ai_route,
)
from server import call_nvidia_nim, enrich_supabase_role_context

app = FastAPI(title="BIS Smart AI Router (Python)", version="3.0.0")


class ChatRequest(BaseModel):
    prompt: str = ""
    mode: str = "chat"
    imageDataUrl: Optional[str] = None
    messages: List[Dict[str, Any]] = []
    user: Dict[str, Any] = {}
    platformState: Dict[str, Any] = {}


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "ok": True,
        "engine": "python-fastapi-ai-router",
        "models": {
            "primaryText": MODEL_PRIMARY_TEXT,
            "primaryVision": MODEL_PRIMARY_VISION,
            "fallbackLarge": [MODEL_MISTRAL_LARGE, MODEL_KIMI_PRO],
        },
    }


@app.post("/v1/ai/chat")
def ai_chat(req: ChatRequest) -> Dict[str, Any]:
    api_key = (os.environ.get("NVIDIA_API_KEY") or "").strip()
    if not api_key:
        raise HTTPException(status_code=503, detail="NVIDIA_API_KEY is not configured")

    route = choose_ai_route(
        prompt=req.prompt,
        mode=req.mode,
        image_data_url=req.imageDataUrl,
        has_images=bool(req.imageDataUrl),
    )
    enriched = enrich_supabase_role_context(req.user, req.platformState)
    system_prompt = build_role_scoped_system_prompt(enriched["user"], enriched, route)

    nim_messages: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for item in req.messages[-14:]:
        txt = str(item.get("content") or item.get("text") or "").strip()
        if txt:
            nim_messages.append(
                {"role": "assistant" if item.get("role") in ("assistant", "model") else "user", "content": txt}
            )
    if req.imageDataUrl:
        nim_messages.append(
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": req.prompt or "Ushbu rasmni tahlil qilib ber."},
                    {"type": "image_url", "image_url": {"url": req.imageDataUrl}},
                ],
            }
        )
    elif req.prompt:
        nim_messages.append({"role": "user", "content": req.prompt})

    reply_text, model_used = call_nvidia_nim(api_key, route, nim_messages)
    db_counts = enriched.get("db_counts") or {}
    return {
        "ok": True,
        "reply": reply_text,
        "model": model_used,
        "routedModel": route.primary_model,
        "routeTier": route.tier,
        "routeReason": route.reason,
        "engine": "python-fastapi-ai-router",
        "dbStats": {
            "studentsCount": int(db_counts.get("students_count", 0)),
            "teachersCount": int(db_counts.get("teachers_count", 0)),
            "groupsCount": int(db_counts.get("active_groups_count", 0)),
            "dbConnected": bool(enriched.get("db_connected")),
        },
    }
