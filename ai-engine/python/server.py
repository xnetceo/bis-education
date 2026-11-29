"""
BIS English School — Python AI Sidecar (:4090)
Provides:
  - Env-driven NVIDIA NIM model routing with /v1/models catalog discovery & fallback chains
  - Real OpenAI-format Tool Calling execution (mark_attendance, get_teacher_summary, search_book_rag)
  - pgvector + NVIDIA Embed/Rerank RAG retrieval
  - Homework AI review (text + Omni Audio) & RAG-grounded generation (+ Magpie TTS)
  - Zero model-name or DB-table leakage in all API responses
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Tuple

from router_logic import (
    DEFAULT_AI_ENGINE_PORT,
    DEFAULT_NVIDIA_NIM_BASE_URL,
    DEFAULT_TIMEZONE,
    EMPTY_DATA_UZ,
    OTHER_TEACHER_REFUSAL_UZ,
    build_system_prompt,
    build_teacher_scoped_context,
    choose_ai_route,
    detect_guardrail_refusal,
    get_bis_tool_definitions,
    get_fast_local_reply,
    get_model_chain,
    get_model_config,
    get_tashkent_today_iso,
    normalize_canonical_role,
    parse_tool_calls_from_message,
    sanitize_ai_reply,
    should_attach_tools,
    validate_catalog_model_map,
)

os.environ.setdefault("TZ", os.getenv("TZ", DEFAULT_TIMEZONE))
HOST = os.getenv("AI_ENGINE_HOST", "127.0.0.1")
PORT = int(os.getenv("AI_ENGINE_PORT", str(DEFAULT_AI_ENGINE_PORT)))
NVIDIA_NIM_BASE = os.getenv("NVIDIA_NIM_BASE_URL", DEFAULT_NVIDIA_NIM_BASE_URL).rstrip("/")

_CATALOG_LOCK = threading.Lock()
_CACHED_MODELS: List[str] = []
_CATALOG_LOADED = False

_TEACHER_CACHE_LOCK = threading.Lock()
_TEACHER_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
TEACHER_CACHE_TTL_SEC = 30.0


def resolve_supabase_config() -> Tuple[str, str]:
    raw_url = (
        os.getenv("SUPABASE_URL", "")
        or os.getenv("VITE_SUPABASE_URL", "")
        or os.getenv("NEXT_PUBLIC_SUPABASE_URL", "")
    ).strip()
    if raw_url and not raw_url.startswith(("http://", "https://")):
        raw_url = "https://" + raw_url.lstrip("/")
    raw_url = raw_url.rstrip("/")
    idx = raw_url.find(".supabase.co")
    if idx != -1:
        raw_url = raw_url[: idx + len(".supabase.co")]
    key = (
        os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
        or os.getenv("SUPABASE_SECRET_KEY", "")
        or os.getenv("SUPABASE_KEY", "")
    ).strip()
    return raw_url, key


def get_nvidia_api_key() -> str:
    return (
        os.getenv("NVIDIA_API_KEY", "")
        or os.getenv("VITE_NVIDIA_API_KEY", "")
    ).strip()


def http_json(
    url: str,
    method: str = "GET",
    headers: Optional[Dict[str, str]] = None,
    payload: Optional[Any] = None,
    timeout: int = 20,
) -> Tuple[int, Any]:
    data_bytes = None
    req_headers = dict(headers or {})
    if payload is not None:
        data_bytes = json.dumps(payload).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data_bytes, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            try:
                return resp.status, json.loads(raw) if raw else {}
            except json.JSONDecodeError:
                return resp.status, {"raw": raw}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace") if e.fp else ""
        try:
            return e.code, json.loads(raw) if raw else {"error": raw}
        except json.JSONDecodeError:
            return e.code, {"error": raw}
    except Exception as exc:
        return 0, {"error": str(exc)}


def refresh_nvidia_model_catalog(force: bool = False) -> List[str]:
    global _CACHED_MODELS, _CATALOG_LOADED
    with _CATALOG_LOCK:
        if _CATALOG_LOADED and not force:
            return list(_CACHED_MODELS)
    api_key = get_nvidia_api_key()
    if not api_key:
        return []
    status, data = http_json(
        f"{NVIDIA_NIM_BASE}/models",
        method="GET",
        headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
        timeout=8,
    )
    if status == 200 and isinstance(data, dict) and isinstance(data.get("data"), list):
        ids = [
            str(m.get("id") or "").strip()
            for m in data["data"]
            if isinstance(m, dict) and m.get("id")
        ]
        with _CATALOG_LOCK:
            _CACHED_MODELS = ids
            _CATALOG_LOADED = True
        resolved_map = validate_catalog_model_map(ids)
        print(
            f"[BIS AI Router] Verified {len(ids)} live NVIDIA models -> "
            f"chat={resolved_map.get('chat')} reasoning={resolved_map.get('reasoning')} "
            f"embed={resolved_map.get('embed')}",
            flush=True,
        )
        return list(ids)
    with _CATALOG_LOCK:
        _CATALOG_LOADED = True
    return list(_CACHED_MODELS)


def sb_rest(
    path_query: str,
    method: str = "GET",
    payload: Optional[Any] = None,
    prefer: str = "",
) -> Tuple[bool, Any]:
    url, key = resolve_supabase_config()
    if not url or not key:
        return False, []
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Accept": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    status, data = http_json(
        f"{url}/rest/v1/{path_query}",
        method=method,
        headers=headers,
        payload=payload,
        timeout=8,
    )
    return 200 <= status < 300, data


def invalidate_teacher_cache(uid: str) -> None:
    if not uid:
        return
    with _TEACHER_CACHE_LOCK:
        _TEACHER_CACHE.pop(uid, None)


def fetch_teacher_personal_data(user: Dict[str, Any], live_state: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Fetch strictly teacher-owned rows from Supabase in parallel with short 30s TTL cache."""
    uid = str(user.get("uuid") or user.get("user_id") or "").strip()
    enc_uid = urllib.parse.quote(uid, safe="")

    if uid:
        with _TEACHER_CACHE_LOCK:
            cached = _TEACHER_CACHE.get(uid)
            if cached and (time.time() - cached[0]) < TEACHER_CACHE_TTL_SEC:
                return cached[1]

    groups: List[Dict[str, Any]] = []
    students: List[Dict[str, Any]] = []
    schedules: List[Dict[str, Any]] = []
    payouts: List[Dict[str, Any]] = []
    kpi_rows: List[Dict[str, Any]] = []
    attendance_records: List[Dict[str, Any]] = []

    if uid:
        with ThreadPoolExecutor(max_workers=4) as pool:
            f_groups = pool.submit(
                sb_rest,
                f"groups?or=(main_teacher_id.eq.{enc_uid},support_teacher_id.eq.{enc_uid})&is_active=neq.false&select=group_id,group_code,level,schedule_type,lesson_start_time,lesson_end_time,room_number&limit=30",
            )
            f_payouts = pool.submit(
                sb_rest,
                f"teacher_monthly_payouts?teacher_id=eq.{enc_uid}&select=billing_month,teacher_amount_som,net_payout_som,status&order=created_at.desc&limit=6",
            )
            f_kpi = pool.submit(
                sb_rest,
                f"teacher_kpi_and_leaderboard?teacher_id=eq.{enc_uid}&select=period_month,total_kpi_pct,active_paid_students_count&order=calculated_at.desc&limit=3",
            )

            ok_g, g_rows = f_groups.result()
            ok_p, p_rows = f_payouts.result()
            ok_k, k_rows = f_kpi.result()

        if ok_g and isinstance(g_rows, list):
            groups = g_rows
        if ok_p and isinstance(p_rows, list):
            payouts = p_rows
        if ok_k and isinstance(k_rows, list):
            kpi_rows = k_rows

        group_ids = [str(g.get("group_id") or "") for g in groups if g.get("group_id")]
        group_code_by_id = {
            str(g.get("group_id") or ""): str(g.get("group_code") or "") for g in groups
        }

        if group_ids:
            in_groups = ",".join(urllib.parse.quote(gid, safe="") for gid in group_ids[:25])
            with ThreadPoolExecutor(max_workers=2) as pool:
                f_enr = pool.submit(
                    sb_rest,
                    f"group_enrollments?group_id=in.({in_groups})&select=group_id,student_id,status&limit=200",
                )
                f_sc = pool.submit(
                    sb_rest,
                    f"group_lesson_schedule?group_id=in.({in_groups})&select=schedule_id,group_id,lesson_date,lesson_status,category&order=lesson_date.desc&limit=25",
                )
                ok_e, enr_rows = f_enr.result()
                ok_s, sc_rows = f_sc.result()

            active_enr = [
                e
                for e in (enr_rows if ok_e and isinstance(enr_rows, list) else [])
                if str(e.get("status") or "").lower() not in ("dropped", "archived", "inactive")
            ]
            student_ids = list({str(e.get("student_id") or "") for e in active_enr if e.get("student_id")})
            sc_list = sc_rows if ok_s and isinstance(sc_rows, list) else []
            sc_ids = [str(sc.get("schedule_id") or "") for sc in sc_list if sc.get("schedule_id")]

            user_name_map: Dict[str, str] = {}
            rec_rows_out: List[Dict[str, Any]] = []
            with ThreadPoolExecutor(max_workers=2) as pool:
                f_u = (
                    pool.submit(
                        sb_rest,
                        f"users?user_id=in.({','.join(urllib.parse.quote(sid, safe='') for sid in student_ids[:80])})&select=user_id,full_name&limit=100",
                    )
                    if student_ids
                    else None
                )
                f_r = (
                    pool.submit(
                        sb_rest,
                        f"lesson_student_records?schedule_id=in.({','.join(urllib.parse.quote(x, safe='') for x in sc_ids[:15])})&select=schedule_id,student_id,attendance_status,homework_done&order=created_at.desc&limit=30",
                    )
                    if sc_ids
                    else None
                )
                if f_u:
                    ok_u, u_rows = f_u.result()
                    if ok_u and isinstance(u_rows, list):
                        for u in u_rows:
                            user_name_map[str(u.get("user_id") or "")] = str(u.get("full_name") or "O'quvchi")
                if f_r:
                    ok_r, r_rows = f_r.result()
                    if ok_r and isinstance(r_rows, list):
                        rec_rows_out = r_rows

            seen_pairs = set()
            for e in active_enr:
                sid = str(e.get("student_id") or "")
                gid = str(e.get("group_id") or "")
                if not sid or (sid, gid) in seen_pairs:
                    continue
                seen_pairs.add((sid, gid))
                students.append(
                    {
                        "student_id": sid,
                        "group_id": gid,
                        "name": user_name_map.get(sid, "O'quvchi"),
                        "group": group_code_by_id.get(gid, ""),
                    }
                )
            for sc in sc_list:
                sc["group_code"] = group_code_by_id.get(str(sc.get("group_id") or ""), "")
                schedules.append(sc)
            for r in rec_rows_out:
                r["student_name"] = user_name_map.get(str(r.get("student_id") or ""), "")
                attendance_records.append(r)

    if not groups and isinstance(live_state, dict) and isinstance(live_state.get("groups"), list):
        for g in live_state["groups"]:
            if not isinstance(g, dict):
                continue
            mt = str(g.get("main_teacher_id") or g.get("teacherId") or "")
            st = str(g.get("support_teacher_id") or "")
            if not uid or not mt or mt == uid or st == uid:
                groups.append(g)

    if not students and isinstance(live_state, dict) and isinstance(live_state.get("students"), list):
        allowed_codes = {str(g.get("group_code") or g.get("name") or "") for g in groups}
        for s in live_state["students"]:
            if not isinstance(s, dict):
                continue
            grp = str(s.get("group") or "")
            if not allowed_codes or grp in allowed_codes:
                students.append(
                    {
                        "student_id": str(s.get("id") or s.get("student_id") or ""),
                        "group_id": str(s.get("groupId") or s.get("group_id") or ""),
                        "name": str(s.get("name") or ""),
                        "group": grp,
                    }
                )

    result = {
        "groups": groups,
        "students": students,
        "schedules": schedules,
        "payouts": payouts,
        "kpi_rows": kpi_rows,
        "attendance_records": attendance_records,
    }
    if uid:
        with _TEACHER_CACHE_LOCK:
            _TEACHER_CACHE[uid] = (time.time(), result)
    return result


def call_nvidia_embeddings(texts: List[str], input_type: str = "query") -> Optional[List[List[float]]]:
    api_key = get_nvidia_api_key()
    if not api_key or not texts:
        return None
    models = get_model_chain("embed", available_models=_CACHED_MODELS)
    for model in models:
        status, data = http_json(
            f"{NVIDIA_NIM_BASE}/embeddings",
            method="POST",
            headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            payload={"model": model, "input": texts, "input_type": input_type, "truncate": "END"},
            timeout=20,
        )
        if status == 200 and isinstance(data, dict) and isinstance(data.get("data"), list):
            vecs = [item.get("embedding") for item in data["data"] if isinstance(item, dict)]
            if len(vecs) == len(texts):
                return vecs
    return None


def call_nvidia_rerank(query: str, passages: List[Dict[str, Any]], top_k: int = 5) -> List[Dict[str, Any]]:
    if not passages:
        return []
    api_key = get_nvidia_api_key()
    if not api_key:
        return passages[:top_k]
    models = get_model_chain("rerank", available_models=_CACHED_MODELS)
    for model in models:
        status, data = http_json(
            f"{NVIDIA_NIM_BASE}/ranking",
            method="POST",
            headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            payload={
                "model": model,
                "query": {"text": query},
                "passages": [{"text": str(p.get("content") or "")[:1200]} for p in passages[:20]],
            },
            timeout=15,
        )
        if status == 200 and isinstance(data, dict) and isinstance(data.get("rankings"), list):
            ordered: List[Dict[str, Any]] = []
            for rank_item in data["rankings"][:top_k]:
                idx = rank_item.get("index")
                if isinstance(idx, int) and 0 <= idx < len(passages):
                    copy_p = dict(passages[idx])
                    copy_p["rerank_score"] = rank_item.get("logit", 0)
                    ordered.append(copy_p)
            if ordered:
                return ordered
    return passages[:top_k]


def execute_tool_mark_attendance(
    args: Dict[str, Any],
    user: Dict[str, Any],
    personal_data: Dict[str, Any],
) -> Tuple[Dict[str, Any], Optional[Dict[str, Any]]]:
    """Find student strictly inside this teacher's groups and write attendance to Supabase."""
    student_query = str(args.get("student_name") or "").strip()
    requested_group = str(args.get("group_id") or "").strip().lower()
    target_date = str(args.get("date") or "").strip() or get_tashkent_today_iso()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", target_date):
        target_date = get_tashkent_today_iso()
    status = str(args.get("status") or "absent").strip().lower()
    if status not in ("present", "absent", "excused"):
        status = "absent"
    reason = str(args.get("reason") or "").strip()[:240]

    students = personal_data.get("students") or []
    groups = personal_data.get("groups") or []
    low_q = student_query.lower()

    matched_student = None
    for s in students:
        name = str(s.get("name") or "").strip()
        grp_id = str(s.get("group_id") or "").lower()
        grp_code = str(s.get("group") or "").lower()
        if requested_group and requested_group not in (grp_id, grp_code):
            continue
        if low_q and (low_q == name.lower() or low_q in name.lower() or any(part in name.lower() for part in low_q.split() if len(part) >= 3)):
            matched_student = s
            break

    if not matched_student:
        return (
            {
                "ok": False,
                "message": f"Sizning guruhlaringizda '{student_query}' ismli o'quvchi topilmadi.",
            },
            None,
        )

    student_id = str(matched_student.get("student_id") or "")
    student_name = str(matched_student.get("name") or student_query)
    group_id = str(matched_student.get("group_id") or "")
    group_code = str(matched_student.get("group") or "")
    if not group_id and groups:
        for g in groups:
            if str(g.get("group_code") or "").lower() == group_code.lower():
                group_id = str(g.get("group_id") or "")
                break

    persisted = False
    schedule_id = ""
    if group_id and student_id:
        enc_gid = urllib.parse.quote(group_id, safe="")
        enc_date = urllib.parse.quote(target_date, safe="")
        ok_sc, sc_rows = sb_rest(
            f"group_lesson_schedule?group_id=eq.{enc_gid}&lesson_date=eq.{enc_date}&select=schedule_id&limit=1"
        )
        if ok_sc and isinstance(sc_rows, list) and sc_rows:
            schedule_id = str(sc_rows[0].get("schedule_id") or "")
        else:
            ok_ins, ins_rows = sb_rest(
                "group_lesson_schedule",
                method="POST",
                payload={
                    "group_id": group_id,
                    "lesson_date": target_date,
                    "lesson_status": "in_progress",
                    "category": "main",
                },
                prefer="return=representation",
            )
            if ok_ins and isinstance(ins_rows, list) and ins_rows:
                schedule_id = str(ins_rows[0].get("schedule_id") or "")

        if schedule_id:
            enc_sid = urllib.parse.quote(student_id, safe="")
            enc_scid = urllib.parse.quote(schedule_id, safe="")
            ok_ex, ex_rows = sb_rest(
                f"lesson_student_records?schedule_id=eq.{enc_scid}&student_id=eq.{enc_sid}&select=record_id&limit=1"
            )
            rec_payload: Dict[str, Any] = {
                "schedule_id": schedule_id,
                "student_id": student_id,
                "attendance_status": status,
            }
            if reason:
                rec_payload["teacher_comment"] = reason
            if ok_ex and isinstance(ex_rows, list) and ex_rows:
                ok_upd, _ = sb_rest(
                    f"lesson_student_records?schedule_id=eq.{enc_scid}&student_id=eq.{enc_sid}",
                    method="PATCH",
                    payload={"attendance_status": status, **({"teacher_comment": reason} if reason else {})},
                    prefer="return=minimal",
                )
                persisted = ok_upd
            else:
                ok_post, _ = sb_rest(
                    "lesson_student_records",
                    method="POST",
                    payload=rec_payload,
                    prefer="return=minimal",
                )
                persisted = ok_post

    status_uz = {"present": "keldi", "absent": "kelmadi", "excused": "sababli"}[status]
    action_entry = {
        "tool": "mark_attendance",
        "studentName": student_name,
        "groupCode": group_code,
        "date": target_date,
        "status": status,
        "reason": reason,
        "persisted": persisted,
    }
    return (
        {
            "ok": True,
            "persisted": persisted,
            "summary": f"{student_name} ({group_code or 'guruh'}) — {target_date} sanasiga '{status_uz}' deb belgilandi.",
        },
        action_entry,
    )


def execute_tool_get_teacher_summary(
    args: Dict[str, Any], personal_data: Dict[str, Any]
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    scope = str(args.get("scope") or "all").strip().lower()
    today = get_tashkent_today_iso()
    today_lessons = [
        sc for sc in (personal_data.get("schedules") or []) if str(sc.get("lesson_date") or "") == today
    ]
    result: Dict[str, Any] = {"date": today, "scope": scope}
    if scope in ("all", "groups"):
        result["groups"] = [
            {
                "code": g.get("group_code") or g.get("name") or "",
                "level": g.get("level") or "",
                "schedule": g.get("schedule_type") or "",
                "startTime": g.get("lesson_start_time") or "",
            }
            for g in (personal_data.get("groups") or [])
        ]
        result["studentsCount"] = len(personal_data.get("students") or [])
    if scope in ("all", "today_lessons"):
        result["todayLessons"] = today_lessons
    if scope in ("all", "attendance"):
        result["recentAttendance"] = (personal_data.get("attendance_records") or [])[:15]
    if scope in ("all", "salary"):
        result["salary"] = personal_data.get("payouts") or []
        result["kpi"] = personal_data.get("kpi_rows") or []

    return result, {"tool": "get_teacher_summary", "scope": scope}


def execute_tool_search_book_rag(
    args: Dict[str, Any],
    user: Dict[str, Any],
    default_book_id: str = "",
    default_unit: Optional[int] = None,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Dict[str, Any]]:
    uid = str(user.get("uuid") or user.get("user_id") or "").strip()
    book_id = str(args.get("book_id") or default_book_id or "").strip()
    unit_number = args.get("unit_number") if args.get("unit_number") is not None else default_unit
    page_start = args.get("page_start")
    page_end = args.get("page_end")
    query = str(args.get("query") or "").strip()

    candidates: List[Dict[str, Any]] = []
    if query and uid and page_start is None and page_end is None:
        vecs = call_nvidia_embeddings([query], input_type="query")
        if vecs and vecs[0]:
            rpc_payload: Dict[str, Any] = {
                "p_query_embedding": vecs[0],
                "p_teacher_id": uid,
                "p_match_count": 10,
            }
            if book_id:
                rpc_payload["p_book_id"] = book_id
            if isinstance(unit_number, int):
                rpc_payload["p_unit_number"] = unit_number
            ok_rpc, rpc_rows = sb_rest("rpc/match_library_chunks", method="POST", payload=rpc_payload)
            if ok_rpc and isinstance(rpc_rows, list):
                candidates = rpc_rows

    # Lexical / page-range fallback strictly scoped to teacher_id
    if not candidates and uid:
        filters = [f"teacher_id=eq.{urllib.parse.quote(uid, safe='')}"]
        if book_id:
            filters.append(f"book_id=eq.{urllib.parse.quote(book_id, safe='')}")
        if isinstance(unit_number, int):
            filters.append(f"unit_number=eq.{unit_number}")
        if isinstance(page_start, int):
            filters.append(f"page_number=gte.{page_start}")
        if isinstance(page_end, int):
            filters.append(f"page_number=lte.{page_end}")
        ok_c, rows = sb_rest(
            f"library_chunks?{'&'.join(filters)}&select=id,book_id,unit_number,page_number,content,metadata&order=page_number.asc&limit=40"
        )
        if ok_c and isinstance(rows, list):
            q_tokens = [t for t in re.split(r"[^a-z0-9']+", query.lower()) if len(t) >= 3]
            scored = []
            for row in rows:
                content_low = str(row.get("content") or "").lower()
                score = sum(content_low.count(tok) for tok in q_tokens) if q_tokens else 1
                if score > 0 or not q_tokens or page_start is not None:
                    scored.append((score, row))
            scored.sort(key=lambda x: x[0], reverse=True)
            candidates = [r for _, r in scored[:10]]

    reranked = call_nvidia_rerank(query, candidates, top_k=5) if candidates else []
    citations = [
        {
            "bookId": str(c.get("book_id") or book_id),
            "unitNumber": c.get("unit_number"),
            "pageNumber": c.get("page_number"),
            "excerpt": str(c.get("content") or "")[:240],
        }
        for c in reranked
    ]
    return (
        {
            "ok": True,
            "matchesCount": len(reranked),
            "passages": [
                {
                    "unit": c.get("unit_number"),
                    "page": c.get("page_number"),
                    "text": str(c.get("content") or "")[:900],
                }
                for c in reranked
            ],
        },
        citations,
        {"tool": "search_book_rag", "query": query, "matchesCount": len(reranked)},
    )


def call_nim_completion(
    models: List[str],
    messages: List[Dict[str, Any]],
    max_tokens: int = 900,
    temperature: float = 0.2,
    tools: Optional[List[Dict[str, Any]]] = None,
    has_image: bool = False,
    fast_mode: bool = True,
) -> Optional[Dict[str, Any]]:
    api_key = get_nvidia_api_key()
    if not api_key:
        return None

    for idx, model in enumerate(models[:3]):
        payload: Dict[str, Any] = {
            "model": model,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": False,
        }
        if fast_mode:
            payload["chat_template_kwargs"] = {"enable_thinking": False}
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"

        timeout_sec = 14 if idx == 0 else 10
        status, data = http_json(
            f"{NVIDIA_NIM_BASE}/chat/completions",
            method="POST",
            headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            payload=payload,
            timeout=timeout_sec,
        )
        # Retry once cleanly without optional fields if model rejects tool_choice or chat_template_kwargs
        if status in (400, 422) and (tools or "chat_template_kwargs" in payload):
            payload.pop("tools", None)
            payload.pop("tool_choice", None)
            payload.pop("chat_template_kwargs", None)
            status, data = http_json(
                f"{NVIDIA_NIM_BASE}/chat/completions",
                method="POST",
                headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
                payload=payload,
                timeout=10,
            )

        if status == 200 and isinstance(data, dict) and data.get("choices"):
            msg = data["choices"][0].get("message") or {}
            if msg.get("tool_calls") or msg.get("content"):
                return msg
        if status in (401, 403):
            break
    return None


def handle_chat_request(body: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
    prompt = str(body.get("message") or body.get("prompt") or "").strip()
    mode = str(body.get("mode") or "chat").strip()
    group_id = str(body.get("groupId") or "").strip()
    book_id = str(body.get("bookId") or "").strip()
    active_unit = body.get("activeUnit")
    if active_unit is not None:
        try:
            active_unit = int(active_unit)
        except (TypeError, ValueError):
            active_unit = None

    image_src = str(body.get("imageDataUrl") or body.get("imageUrl") or "").strip()
    user = body.get("user") if isinstance(body.get("user"), dict) else {}
    live_state = body.get("platformState") if isinstance(body.get("platformState"), dict) else None
    history = body.get("messages") if isinstance(body.get("messages"), list) else []
    role = normalize_canonical_role(user.get("role"))

    if not prompt and not image_src:
        return 400, {"ok": False, "error": "Savol matnini kiriting"}

    effective_prompt = prompt or "Ushbu rasmni ko'rib chiqib, o'quv jarayoni bo'yicha izoh bering."

    # 1. Instant deterministic fast-path for greetings & capability questions (<5ms)
    if not image_src:
        fast_reply = get_fast_local_reply(effective_prompt, user)
        if fast_reply:
            return 200, {
                "ok": True,
                "reply": fast_reply,
                "actionsExecuted": [],
                "citations": [],
            }

    # 2. Deterministic fast guardrail check
    refusal = detect_guardrail_refusal(effective_prompt, role=role)
    if refusal:
        return 200, {
            "ok": True,
            "reply": refusal,
            "actionsExecuted": [],
            "citations": [],
        }

    # 3. Fetch strictly teacher-scoped personal workspace data (parallel + 30s cached)
    personal_data = fetch_teacher_personal_data(user, live_state)
    context_snapshot = build_teacher_scoped_context(
        user=user,
        groups=personal_data["groups"],
        students=personal_data["students"],
        schedules=personal_data["schedules"],
        payouts=personal_data["payouts"],
        kpi_rows=personal_data["kpi_rows"],
        attendance_records=personal_data["attendance_records"],
        active_book_id=book_id,
        active_group_id=group_id,
        active_unit=active_unit,
    )
    adaptive_mode = str(body.get("adaptiveMode") or "standard").strip()
    memory_facts = body.get("memoryFacts") if isinstance(body.get("memoryFacts"), list) else []
    system_prompt = build_system_prompt(
        context_snapshot,
        role=role,
        adaptive_mode=adaptive_mode,
        memory_facts=memory_facts,
    )

    # 4. Build conversation messages
    messages: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for item in history[-10:]:
        if not isinstance(item, dict):
            continue
        txt = str(item.get("content") or item.get("text") or "").strip()
        if not txt:
            continue
        r = "assistant" if item.get("role") in ("assistant", "model") else "user"
        messages.append({"role": r, "content": txt})

    if image_src:
        messages.append(
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": effective_prompt},
                    {"type": "image_url", "image_url": {"url": image_src}},
                ],
            }
        )
    else:
        messages.append({"role": "user", "content": effective_prompt})

    route = choose_ai_route(
        effective_prompt,
        mode=mode,
        has_image=bool(image_src),
        available_models=_CACHED_MODELS,
    )
    models = [route["model"]] + list(route["fallbacks"])
    use_tools = role == "teacher" and should_attach_tools(effective_prompt, book_id)
    tools = get_bis_tool_definitions() if use_tools else None

    actions_executed: List[Dict[str, Any]] = []
    citations: List[Dict[str, Any]] = []

    # 5. Call LLM with up to 2 tool-calling rounds (supports native OpenAI + XML <tool_call>)
    reply_text = ""
    for _round in range(2):
        msg = call_nim_completion(
            models=models,
            messages=messages,
            max_tokens=route["max_tokens"],
            temperature=route["temperature"],
            tools=tools if _round == 0 else None,
            has_image=bool(image_src),
            fast_mode=(route["tier"] != "reasoning"),
        )
        if not msg:
            break

        parsed_calls = parse_tool_calls_from_message(msg)
        if parsed_calls and _round == 0:
            native_tcs = msg.get("tool_calls")
            if isinstance(native_tcs, list) and native_tcs:
                messages.append(
                    {
                        "role": "assistant",
                        "content": msg.get("content") or "",
                        "tool_calls": native_tcs,
                    }
                )
            else:
                messages.append(
                    {
                        "role": "assistant",
                        "content": sanitize_ai_reply(msg.get("content")) or "Ma'lumot tekshirilmoqda.",
                    }
                )

            tool_summaries: List[str] = []
            for tc in parsed_calls[:4]:
                fn_name = str(tc.get("name") or "")
                parsed_args = tc.get("arguments") if isinstance(tc.get("arguments"), dict) else {}

                if fn_name == "mark_attendance":
                    tool_out, act = execute_tool_mark_attendance(parsed_args, user, personal_data)
                    if act:
                        actions_executed.append(act)
                        invalidate_teacher_cache(str(user.get("uuid") or user.get("user_id") or ""))
                elif fn_name == "get_teacher_summary":
                    tool_out, act = execute_tool_get_teacher_summary(parsed_args, personal_data)
                    actions_executed.append(act)
                elif fn_name == "search_book_rag":
                    tool_out, cites, act = execute_tool_search_book_rag(
                        parsed_args, user, default_book_id=book_id, default_unit=active_unit
                    )
                    citations.extend(cites)
                    actions_executed.append(act)
                else:
                    tool_out = {"ok": False, "error": "Noma'lum amal"}

                if isinstance(native_tcs, list) and native_tcs:
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": str(tc.get("id") or fn_name),
                            "content": json.dumps(tool_out, ensure_ascii=False),
                        }
                    )
                else:
                    tool_summaries.append(f"{fn_name}: {json.dumps(tool_out, ensure_ascii=False)}")

            if tool_summaries:
                messages.append(
                    {
                        "role": "user",
                        "content": (
                            "Quyidagi tekshirilgan natijalar asosida ustozga toza adabiy o'zbek tilida, "
                            "hech qanday texnik teglarsiz javob yoz:\n"
                            + "\n".join(tool_summaries)
                        ),
                    }
                )
            continue

        raw_content = msg.get("content")
        if isinstance(raw_content, list):
            reply_text = sanitize_ai_reply(
                "".join(str(p.get("text") or "") for p in raw_content if isinstance(p, dict))
            )
        else:
            reply_text = sanitize_ai_reply(raw_content)
        break

    if not reply_text:
        if actions_executed:
            reply_text = "So'ralgan amal muvaffaqiyatli bajarildi."
        else:
            return 502, {"ok": False, "error": "AI javob qaytarmadi, qayta urinib ko'ring."}

    return 200, {
        "ok": True,
        "reply": reply_text,
        "actionsExecuted": actions_executed,
        "citations": citations,
    }


def handle_grade_test_request(body: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
    title = str(body.get("testTitle") or "Elektron test")
    subject = str(body.get("subject") or "Ingliz tili")
    level = str(body.get("level") or "B1")
    score_pct = body.get("scorePct", 0)
    pass_score_pct = body.get("passScorePct", 70)
    wrong_questions = body.get("wrongQuestions") if isinstance(body.get("wrongQuestions"), list) else []

    wrong_lines = (
        "\n".join(
            f"{i + 1}. {w.get('question') or 'Savol'} — Tanlangan: {w.get('chosen')}, To'g'ri: {w.get('correct')}"
            for i, w in enumerate(wrong_questions[:15])
            if isinstance(w, dict)
        )
        if wrong_questions
        else "Barcha savollarga to'g'ri javob berilgan."
    )

    models = get_model_chain("reasoning", available_models=_CACHED_MODELS)
    msg = call_nim_completion(
        models=models,
        messages=[
            {
                "role": "system",
                "content": (
                    "You are a BIS English School methodologist. Reply strictly in fluent literary Uzbek (Latin script) "
                    "without emojis. Never mention model names or database identifiers."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Test: {title} ({subject}, {level})\n"
                    f"Natija: {score_pct}% (O'tish bali: {pass_score_pct}%)\n"
                    f"Xatolar:\n{wrong_lines}\n\n"
                    "Qisqa va aniq tahlil yozing: 1) Zaif mavzular; 2) Xatolar sababi; 3) Keyingi mashq tavsiyasi."
                ),
            },
        ],
        max_tokens=1100,
        temperature=0.2,
    )
    feedback = sanitize_ai_reply(msg.get("content") if isinstance(msg, dict) else "")
    if not feedback:
        return 502, {"ok": False, "error": "Test tahlilini olib bo'lmadi."}
    return 200, {"ok": True, "feedback": feedback}


class BisAiRequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, status: int, data: Dict[str, Any]) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > 15 * 1024 * 1024:
            return {}
        raw = self.rfile.read(length).decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except json.JSONDecodeError:
            return {}

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"ok": True, "engine": "python-ai-router"})
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        body = self._read_json()
        if self.path == "/v1/ai/chat":
            status, data = handle_chat_request(body)
            self._send_json(status, data)
            return
        if self.path == "/v1/ai/grade-test":
            status, data = handle_grade_test_request(body)
            self._send_json(status, data)
            return
        if self.path == "/v1/ai/route-preview":
            route = choose_ai_route(
                str(body.get("prompt") or ""),
                str(body.get("mode") or "chat"),
                bool(body.get("hasImage")),
                bool(body.get("hasAudio")),
                available_models=_CACHED_MODELS,
            )
            self._send_json(200, {"ok": True, "tier": route["tier"]})
            return
        self._send_json(404, {"ok": False, "error": "Endpoint not found"})


def main() -> None:
    threading.Thread(target=refresh_nvidia_model_catalog, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), BisAiRequestHandler)
    print(f"[BIS AI Router] Python sidecar listening on http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
