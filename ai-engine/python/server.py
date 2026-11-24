#!/usr/bin/env python3
"""
BIS Python Smart AI Router Microservice (Zero-dependency stdlib HTTP server)

Runs live alongside Express/Go on 127.0.0.1:4090 (configurable via AI_ENGINE_PORT).
Uses ONLY NVIDIA_API_KEY + https://integrate.api.nvidia.com/v1/chat/completions
and verifies caller role/context directly against Supabase PostgreSQL REST API.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Tuple

from router_logic import (
    MODEL_KIMI_PRO,
    MODEL_NEMOTRON_LIGHTNING,
    NVIDIA_NIM_ENDPOINT,
    RouteDecision,
    build_role_scoped_system_prompt,
    choose_ai_route,
    normalize_role,
    strip_think_blocks,
)

AI_PORT = int(os.environ.get("AI_ENGINE_PORT", "4090"))
AI_HOST = os.environ.get("AI_ENGINE_HOST", "127.0.0.1")


def get_supabase_config() -> Tuple[str, str]:
    raw_url = (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("VITE_SUPABASE_URL")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
        or ""
    ).strip()
    if raw_url and not raw_url.startswith(("http://", "https://")):
        raw_url = "https://" + raw_url.lstrip("/")
    raw_url = raw_url.rstrip("/")
    idx = raw_url.find(".supabase.co")
    if idx != -1:
        raw_url = raw_url[: idx + len(".supabase.co")]
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_SECRET_KEY")
        or os.environ.get("SUPABASE_KEY")
        or ""
    ).strip()
    return raw_url, key


def supabase_get(table_query: str, timeout: float = 5.0) -> List[Dict[str, Any]]:
    url, key = get_supabase_config()
    if not url or not key:
        return []
    req = urllib.request.Request(
        f"{url}/rest/v1/{table_query}",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
            return data if isinstance(data, list) else []
    except Exception:
        return []


from concurrent.futures import ThreadPoolExecutor

def enrich_supabase_role_context(
    user: Dict[str, Any],
    platform_state: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Loads verified user role from Supabase `users` table + strictly role-scoped rows from
    `teacher_monthly_payouts`, `group_lesson_schedule`, and `lesson_student_records` in parallel.
    Merges cleanly with live platform state if supplied by the gateway.
    """
    state = platform_state if isinstance(platform_state, dict) else {}
    user_uuid = str(user.get("uuid") or user.get("user_id") or "").strip()

    verified_user = dict(user)
    payouts: List[Dict[str, Any]] = []
    schedules: List[Dict[str, Any]] = []
    lesson_records: List[Dict[str, Any]] = []

    if user_uuid:
        prelim_role = normalize_role(verified_user.get("dbRole") or verified_user.get("role"))
        with ThreadPoolExecutor(max_workers=4) as pool:
            f_user = pool.submit(
                supabase_get,
                f"users?user_id=eq.{urllib.parse.quote(user_uuid)}&select=user_id,display_code,role,full_name,branch_name,base_salary_share_pct&limit=1",
                3.0,
            )
            f_payouts = None
            f_schedules = None
            f_records = None
            if prelim_role in ("teacher", "admin"):
                p_query = (
                    "teacher_monthly_payouts?select=*&order=created_at.desc&limit=12"
                    if prelim_role == "admin"
                    else f"teacher_monthly_payouts?teacher_id=eq.{urllib.parse.quote(user_uuid)}&select=*&order=created_at.desc&limit=12"
                )
                f_payouts = pool.submit(supabase_get, p_query, 3.0)
                f_schedules = pool.submit(supabase_get, "group_lesson_schedule?select=*&order=lesson_date.desc&limit=20", 3.0)
                f_records = pool.submit(supabase_get, "lesson_student_records?select=*&order=created_at.desc&limit=20", 3.0)

            rows = f_user.result()
            if rows:
                db_u = rows[0]
                verified_user["dbRole"] = db_u.get("role") or verified_user.get("dbRole")
                verified_user["name"] = db_u.get("full_name") or verified_user.get("name")
                verified_user["branch"] = db_u.get("branch_name") or verified_user.get("branch")
                if db_u.get("base_salary_share_pct") is not None:
                    verified_user["sharePct"] = db_u.get("base_salary_share_pct")

            final_role = normalize_role(verified_user.get("dbRole") or verified_user.get("role"))
            if final_role in ("teacher", "admin"):
                payouts = f_payouts.result() if f_payouts else []
                schedules = f_schedules.result() if f_schedules else []
                lesson_records = f_records.result() if f_records else []
    else:
        final_role = normalize_role(verified_user.get("dbRole") or verified_user.get("role"))

    groups = state.get("groups") or []
    students = state.get("students") or []
    library = state.get("libraryMaterials") or state.get("library") or []
    chats = state.get("chats") or state.get("chatMessages") or {}

    if final_role == "student":
        # Strict student isolation: strip teacher payouts, staff chats, and other students
        payouts = []
        students = []
        chats = {}

    return {
        "user": verified_user,
        "groups": groups,
        "schedules": schedules or state.get("lessonPlans") or [],
        "students": students,
        "payouts": payouts,
        "lesson_records": lesson_records,
        "library": library,
        "chats": chats,
    }


def call_nvidia_nim(
    api_key: str,
    route: RouteDecision,
    messages: List[Dict[str, Any]],
) -> Tuple[str, str]:
    """Calls NVIDIA NIM OpenAI-compatible chat/completions with fast automatic model fallback."""
    last_status = 502
    last_error = "NVIDIA NIM javob bermadi"

    for idx, model_name in enumerate(route.model_chain):
        payload_messages = messages
        # Only multimodal models accept list content with image_url; strip image parts on text-only fallback
        if route.has_image and model_name != MODEL_KIMI_PRO:
            payload_messages = []
            for m in messages:
                c = m.get("content")
                if isinstance(c, list):
                    txt_parts = [p.get("text", "") for p in c if isinstance(p, dict) and p.get("type") == "text"]
                    payload_messages.append(
                        {"role": m["role"], "content": ("\n".join(txt_parts).strip() or "Rasm yuborildi.")}
                    )
                else:
                    payload_messages.append(m)

        def build_req_body(use_no_think: bool) -> bytes:
            payload: Dict[str, Any] = {
                "model": model_name,
                "messages": payload_messages,
                "max_tokens": route.max_tokens if use_no_think else max(route.max_tokens, 1800),
                "temperature": route.temperature,
                "stream": False,
            }
            if use_no_think:
                payload["chat_template_kwargs"] = {"enable_thinking": False}
            return json.dumps(payload).encode("utf-8")

        prefer_no_think = "nemotron" in model_name.lower()
        no_think_modes = [True, False] if prefer_no_think else [False]
        model_timeout = 14 if idx == 0 else 18

        for use_no_think in no_think_modes:
            req_body = build_req_body(use_no_think)
            should_try_next_mode = False
            req = urllib.request.Request(
                NVIDIA_NIM_ENDPOINT,
                data=req_body,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=model_timeout) as resp:
                    raw = resp.read().decode("utf-8", errors="replace")
                    parsed = json.loads(raw)
                    choice_msg = (parsed.get("choices") or [{}])[0].get("message") or {}
                    content = choice_msg.get("content")
                    if content is None:
                        content = ""
                    elif isinstance(content, list):
                        content = "".join(
                            str(p.get("text") or "")
                            for p in content
                            if isinstance(p, dict)
                        )
                    clean = strip_think_blocks(str(content))
                    if clean:
                        return clean, model_name
                    last_error = "Bo'sh javob qaytdi"
            except urllib.error.HTTPError as e:
                last_status = e.code
                try:
                    last_error = e.read().decode("utf-8", errors="replace")[:300]
                except Exception:
                    last_error = str(e)
                if e.code in (401, 403):
                    raise RuntimeError(f"AUTH:{e.code}:{last_error}")
                if e.code in (400, 422) and use_no_think:
                    should_try_next_mode = True
            except Exception as e:
                last_error = str(e)[:250]
            if not should_try_next_mode:
                break

    raise RuntimeError(f"NIM:{last_status}:{last_error}")


class AIRouterHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        # Keep stdout clean
        return

    def _send_json(self, status: int, payload: Dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > 16 * 1024 * 1024:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def do_GET(self) -> None:
        if self.path.startswith("/health"):
            self._send_json(
                200,
                {
                    "ok": True,
                    "engine": "python-ai-router",
                    "pythonVersion": sys.version.split()[0],
                    "models": {
                        "deepAnalysis": MODEL_KIMI_PRO,
                        "fastChat": MODEL_NEMOTRON_LIGHTNING,
                    },
                    "nvidiaKeyConfigured": bool(
                        (os.environ.get("NVIDIA_API_KEY") or os.environ.get("VITE_NVIDIA_API_KEY") or "").strip()
                    ),
                },
            )
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        body = self._read_json()

        if self.path.startswith("/v1/ai/route-preview"):
            route = choose_ai_route(
                prompt=str(body.get("prompt") or ""),
                mode=str(body.get("mode") or "chat"),
                image_data_url=body.get("imageDataUrl") or body.get("imageUrl"),
                has_images=bool(body.get("hasImages")),
            )
            self._send_json(
                200,
                {
                    "ok": True,
                    "tier": route.tier,
                    "primaryModel": route.primary_model,
                    "reason": route.reason,
                    "hasImage": route.has_image,
                },
            )
            return

        if self.path.startswith("/v1/ai/chat"):
            self._handle_chat(body)
            return

        if self.path.startswith("/v1/ai/grade-test"):
            self._handle_grade_test(body)
            return

        self._send_json(404, {"ok": False, "error": "Unknown route"})

    def _handle_chat(self, body: Dict[str, Any]) -> None:
        prompt = str(body.get("prompt") or body.get("message") or "").strip()
        image_data_url = str(body.get("imageDataUrl") or body.get("imageUrl") or "").strip()
        mode = str(body.get("mode") or "chat").strip()
        history = body.get("messages") if isinstance(body.get("messages"), list) else []
        user = body.get("user") if isinstance(body.get("user"), dict) else {}
        platform_state = body.get("platformState") if isinstance(body.get("platformState"), dict) else {}

        if not prompt and not image_data_url:
            self._send_json(400, {"ok": False, "error": "Savol matnini kiriting"})
            return

        api_key = (os.environ.get("NVIDIA_API_KEY") or os.environ.get("VITE_NVIDIA_API_KEY") or "").strip()
        if not api_key:
            self._send_json(
                503,
                {"ok": False, "error": "AI kaliti ulanmagan. Settings > Secrets bo'limida NVIDIA_API_KEY ni kiriting."},
            )
            return

        route = choose_ai_route(
            prompt=prompt,
            mode=mode,
            image_data_url=image_data_url,
            has_images=bool(image_data_url),
        )
        include_db = body.get("includeDbContext")
        if include_db is False:
            enriched = {"user": user}
        else:
            enriched = enrich_supabase_role_context(user, platform_state)
        system_prompt = build_role_scoped_system_prompt(enriched["user"], enriched, route)

        nim_messages: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for item in history[-14:]:
            if not isinstance(item, dict):
                continue
            txt = str(item.get("content") or item.get("text") or "").strip()
            if not txt:
                continue
            role_key = "assistant" if item.get("role") in ("assistant", "model") else "user"
            nim_messages.append({"role": role_key, "content": txt})

        # Append current prompt (multimodal if image attached)
        if image_data_url:
            user_content: Any = [
                {"type": "text", "text": prompt or "Ushbu rasmni batafsil tahlil qilib ber."},
                {"type": "image_url", "image_url": {"url": image_data_url}},
            ]
            nim_messages.append({"role": "user", "content": user_content})
        else:
            last = nim_messages[-1] if nim_messages else None
            if not last or last.get("role") != "user" or last.get("content") != prompt:
                nim_messages.append({"role": "user", "content": prompt})

        try:
            reply_text, model_used = call_nvidia_nim(api_key, route, nim_messages)
            self._send_json(
                200,
                {
                    "ok": True,
                    "reply": reply_text,
                    "model": model_used,
                    "routedModel": route.primary_model,
                    "routeTier": route.tier,
                    "routeReason": route.reason,
                    "engine": "python-ai-router",
                },
            )
        except RuntimeError as exc:
            msg = str(exc)
            if msg.startswith("AUTH:"):
                self._send_json(
                    401,
                    {"ok": False, "error": "NVIDIA_API_KEY faol emas. Settings > Secrets bo'limini tekshiring."},
                )
            elif ":429:" in msg:
                self._send_json(
                    429,
                    {"ok": False, "error": "AI so'rovlar limiti vaqtincha tugadi. Birozdan so'ng urining."},
                )
            else:
                self._send_json(502, {"ok": False, "error": "AI javob berishda xatolik yuz berdi. Qaytadan urining."})

    def _handle_grade_test(self, body: Dict[str, Any]) -> None:
        api_key = (os.environ.get("NVIDIA_API_KEY") or os.environ.get("VITE_NVIDIA_API_KEY") or "").strip()
        if not api_key:
            self._send_json(503, {"ok": False, "error": "NVIDIA_API_KEY ulanmagan."})
            return

        test_title = str(body.get("testTitle") or "Elektron test")
        subject = str(body.get("subject") or "Ingliz tili")
        level = str(body.get("level") or "B1")
        score_pct = body.get("scorePct", 0)
        pass_pct = body.get("passScorePct", 70)
        wrongs = body.get("wrongQuestions") if isinstance(body.get("wrongQuestions"), list) else []

        if wrongs:
            formatted_wrongs = []
            for i, w in enumerate(wrongs[:15]):
                if not isinstance(w, dict):
                    continue
                q_num = int(w.get("index", i)) + 1
                q_text = w.get("question") or f"Savol #{q_num}"
                chosen = w.get("chosen", "-")
                correct = w.get("correct", "-")
                formatted_wrongs.append(f"{i + 1}. {q_text} - Tanlangan: {chosen}, To'g'ri: {correct}")
            wrong_lines = "\n".join(formatted_wrongs)
        else:
            wrong_lines = "Barcha savollarga to'g'ri javob berilgan."

        analysis_prompt = (
            f"Test: {test_title} ({subject}, {level})\n"
            f"Natija: {score_pct}% (O'tish balli: {pass_pct}%)\n"
            f"{wrong_lines}\n\n"
            "Toza adabiy o'zbek tilida, emojilarsiz, qisqa va aniq pedagogik tahlil bering: "
            "1) Zaif mavzular; 2) Xatolar sababi; 3) Keyingi mashq tavsiyasi."
        )

        route = choose_ai_route(prompt=analysis_prompt, mode="grade_test")
        messages = [
            {
                "role": "system",
                "content": "Siz BIS o'quv markazining metodist AI yordamchisisiz. Faqat toza adabiy o'zbek tilida, emojilarsiz, qisqa va foydali tahlil yozing.",
            },
            {"role": "user", "content": analysis_prompt},
        ]
        try:
            feedback, model_used = call_nvidia_nim(api_key, route, messages)
            self._send_json(
                200,
                {
                    "ok": True,
                    "feedback": feedback,
                    "model": model_used,
                    "routedModel": route.primary_model,
                    "engine": "python-ai-router",
                },
            )
        except Exception:
            self._send_json(502, {"ok": False, "error": "Test tahlilini olib bo'lmadi. Qaytadan urining."})


def main() -> None:
    server = ThreadingHTTPServer((AI_HOST, AI_PORT), AIRouterHandler)
    print(
        f"[BIS Python AI Router] Listening on http://{AI_HOST}:{AI_PORT} "
        f"(deep={MODEL_KIMI_PRO}, fast={MODEL_NEMOTRON_LIGHTNING})",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
