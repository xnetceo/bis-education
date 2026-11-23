"""
BIS Smart AI Router — Pure Routing & Role-Scoped Context Logic (Python 3.11+)

Routing rules (single NVIDIA_API_KEY -> https://integrate.api.nvidia.com/v1/chat/completions):
- Vision / Image attached OR deep-analysis actions ("Tahlil", "Yaxshilash", "Oylik hisoboti",
  grade-test, or explicit analysis keywords) -> moonshotai/kimi-k3.1-pro
- Fast everyday chat & timetable/schedule queries -> nvidia/nemotron-3.5-lightning-30b-a3b
Each route carries a resilient NVIDIA NIM fallback chain so live chats never break if
a preview model ID is temporarily unavailable on the endpoint.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

NVIDIA_NIM_ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions"

# Primary model constants (hardcoded as requested — no separate model env vars needed)
MODEL_KIMI_PRO = "moonshotai/kimi-k3.1-pro"
MODEL_NEMOTRON_LIGHTNING = "nvidia/nemotron-3.5-lightning-30b-a3b"

# Resilient fallback chains on the same NVIDIA_API_KEY
KIMI_FALLBACK_CHAIN: List[str] = [
    MODEL_KIMI_PRO,
    "moonshotai/kimi-k2-instruct",
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/llama-3.3-nemotron-super-49b-v1.5",
    "meta/llama-3.3-70b-instruct",
]

LIGHTNING_FALLBACK_CHAIN: List[str] = [
    MODEL_NEMOTRON_LIGHTNING,
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/llama-3.3-nemotron-super-49b-v1.5",
    "meta/llama-3.3-70b-instruct",
]

DEEP_ANALYSIS_MODES = {
    "analysis",
    "tahlil",
    "improve",
    "yaxshilash",
    "salary",
    "oylik",
    "monthly_report",
    "grade_test",
    "vision",
}

DEEP_ANALYSIS_PATTERNS = [
    re.compile(r"\btahlil\b", re.IGNORECASE),
    re.compile(r"\byaxshilash\b", re.IGNORECASE),
    re.compile(r"\boylik\s*(hisobot|maosh|ulush|daromad)", re.IGNORECASE),
    re.compile(r"\bhisobot\b", re.IGNORECASE),
    re.compile(r"\bmoliya\b", re.IGNORECASE),
    re.compile(r"\bdaromat|daromad\b", re.IGNORECASE),
    re.compile(r"\bstrategiya\b", re.IGNORECASE),
    re.compile(r"\bdiagnostika\b", re.IGNORECASE),
    re.compile(r"\bxatolarini\b", re.IGNORECASE),
    re.compile(r"\bchuqur\b", re.IGNORECASE),
    re.compile(r"\bmonthly\s+report\b", re.IGNORECASE),
    re.compile(r"\banaly[sz]e\b", re.IGNORECASE),
]

PRIVILEGED_ROLES = {"admin", "director", "super_admin", "owner", "accountant"}
TEACHER_ROLES = {"main_teacher", "support_teacher", "teacher", "staff"}


@dataclass(frozen=True)
class RouteDecision:
    tier: str  # "deep_analysis" | "fast_chat"
    primary_model: str
    model_chain: List[str]
    reason: str
    has_image: bool
    max_tokens: int
    temperature: float


def normalize_role(raw_role: Optional[str]) -> str:
    role = (raw_role or "").strip().lower()
    if role in PRIVILEGED_ROLES:
        return "admin"
    if role in TEACHER_ROLES or not role:
        return "teacher"
    if "student" in role or "oquvchi" in role:
        return "student"
    return "teacher"


def choose_ai_route(
    prompt: str,
    mode: str = "chat",
    image_data_url: Optional[str] = None,
    has_images: bool = False,
) -> RouteDecision:
    """Deterministic Smart AI Router: Kimi K3.1 Pro vs Nemotron 3.5 Lightning."""
    clean_prompt = (prompt or "").strip()
    clean_mode = (mode or "chat").strip().lower()
    attached_image = bool(has_images or (image_data_url and image_data_url.strip()))

    if attached_image:
        return RouteDecision(
            tier="deep_analysis",
            primary_model=MODEL_KIMI_PRO,
            model_chain=list(KIMI_FALLBACK_CHAIN),
            reason="vision_image_attached",
            has_image=True,
            max_tokens=2048,
            temperature=0.35,
        )

    if clean_mode in DEEP_ANALYSIS_MODES:
        return RouteDecision(
            tier="deep_analysis",
            primary_model=MODEL_KIMI_PRO,
            model_chain=list(KIMI_FALLBACK_CHAIN),
            reason=f"explicit_mode:{clean_mode}",
            has_image=False,
            max_tokens=2200,
            temperature=0.35,
        )

    for pattern in DEEP_ANALYSIS_PATTERNS:
        if pattern.search(clean_prompt):
            return RouteDecision(
                tier="deep_analysis",
                primary_model=MODEL_KIMI_PRO,
                model_chain=list(KIMI_FALLBACK_CHAIN),
                reason="analysis_intent_detected",
                has_image=False,
                max_tokens=2000,
                temperature=0.4,
            )

    return RouteDecision(
        tier="fast_chat",
        primary_model=MODEL_NEMOTRON_LIGHTNING,
        model_chain=list(LIGHTNING_FALLBACK_CHAIN),
        reason="fast_chat_default",
        has_image=False,
        max_tokens=1400,
        temperature=0.5,
    )


def strip_think_blocks(text: str) -> str:
    return re.sub(r"<think>[\s\S]*?</think>", "", text or "", flags=re.IGNORECASE).strip()


def format_som(amount: Any) -> str:
    try:
        val = int(round(float(amount or 0)))
    except (TypeError, ValueError):
        val = 0
    return f"{val:,}".replace(",", " ") + " so'm"


def build_role_scoped_system_prompt(
    user: Dict[str, Any],
    context: Dict[str, Any],
    route: RouteDecision,
) -> str:
    """
    Constructs a strict role-scoped Uzbek system prompt from Supabase records.
    Teachers only receive their own groups, students, schedules, and payouts.
    Students never receive teacher payouts or other students' private records.
    """
    role = normalize_role(user.get("dbRole") or user.get("role"))
    user_name = str(user.get("name") or user.get("full_name") or "Foydalanuvchi")
    user_code = str(user.get("id") or user.get("display_code") or "—")
    branch = str(user.get("branch") or user.get("branch_name") or "BIS English School")
    share_pct = user.get("sharePct") or user.get("base_salary_share_pct") or 50

    groups = context.get("groups") or []
    schedules = context.get("schedules") or []
    students = context.get("students") or []
    payouts = context.get("payouts") or []
    records = context.get("lesson_records") or []
    library = context.get("library") or []
    chats = context.get("chats") or {}

    role_label = {
        "admin": "Administrator / Direktor",
        "teacher": "O'qituvchi",
        "student": "O'quvchi",
    }.get(role, "O'qituvchi")

    mode_directive = (
        "CHUQUR TAHLIL REJIMI: Aniq raqamlar, zaif nuqtalar, bosqichma-bosqich yaxshilash rejasi va moliyaviy/pedagogik xulosalar bilan strukturali javob ber."
        if route.tier == "deep_analysis"
        else "TEZKOR YORDAM REJIMI: Qisqa, aniq, samimiy va darhol foydali javob ber."
    )

    lines: List[str] = [
        "Sen BIS English School o'quv markazi ERP/LMS tizimining aqlli, samimiy va professional AI yordamchisisiz (BIS AI).",
        mode_directive,
        "QAT'IY QOIDALAR:",
        "1. Har doim sof, tabiiy va professional o'zbek tilida javob ber (agar foydalanuvchi ingliz/rus tilida so'rasa o'sha tilda yordam ber).",
        "2. Foydalanuvchi o'z guruhlari, dars jadvali, o'quvchilari, baholari, oylik hisoboti, kutubxona yoki chatlar haqida so'rasa — FAQAT quyidagi real ma'lumotlarga tayan, yo'q raqam yoki ismni to'qib chiqarma.",
        "3. Rol cheklovi: foydalanuvchiga faqat o'ziga ruxsat etilgan ma'lumotlarni ko'rsat. Boshqa o'qituvchilarning shaxsiy maoshi yoki yopiq ma'lumotlarini hech qachon aytma.",
        "4. Texnik so'zlarni ('Supabase', 'PostgreSQL', 'REST API', 'backend', 'JSON', 'router') foydalanuvchiga aytma.",
        "",
        f"FOYDALANUVCHI: {user_name} | Rol: {role_label} | Kod: {user_code} | Filial: {branch}",
    ]

    if role in ("teacher", "admin"):
        lines.append(f"O'QITUVCHI ULUSHI: {share_pct}%")

    # 1. Groups
    if groups:
        lines.append("")
        lines.append(f"GURUHLAR ({len(groups)} ta):")
        for g in groups[:25]:
            code = g.get("group_code") or g.get("name") or g.get("id") or "—"
            lvl = g.get("level") or "—"
            days = g.get("daysUz") or g.get("schedule_type") or "—"
            tm = g.get("time") or g.get("lesson_start_time") or "—"
            room = g.get("room") or g.get("room_number") or "1-xona"
            rating = g.get("rating") or g.get("group_rating_pct") or 0
            lines.append(f"- {code} ({lvl}) | Kunlar: {days} | Vaqt: {tm} | Xona: {room} | Reyting: {rating}%")

    # 2. Lesson Schedule (group_lesson_schedule)
    if schedules:
        lines.append("")
        lines.append(f"DARS JADVALI VA REJALAR ({len(schedules)} ta yozuv):")
        for sc in schedules[:20]:
            dt = sc.get("lesson_date") or sc.get("date") or "—"
            topic = sc.get("topic_title") or sc.get("unit_title") or sc.get("title") or "Dars"
            st = sc.get("status") or "scheduled"
            lines.append(f"- [{dt}] {topic} (holat: {st})")

    # 3. Students & Grades (only for teacher/admin, or self for student)
    if students and role in ("teacher", "admin"):
        paid_cnt = sum(1 for s in students if s.get("finance") not in ("unpaid", "black") and s.get("pay") != "debt")
        debtors = [
            s for s in students
            if s.get("status") != "new_trial"
            and (s.get("finance") in ("unpaid", "black") or s.get("pay") == "debt" or float(s.get("debtAmount") or 0) > 0)
        ]
        lines.append("")
        lines.append(f"O'QUVCHILAR ({len(students)} nafar | To'lagan: {paid_cnt} | Qarzdor: {len(debtors)}):")
        for st in students[:45]:
            lines.append(
                f"- {st.get('name', '—')} (Guruh: {st.get('group', '—')}) | Ball: {st.get('rating', 0)}% | "
                f"Davomat: {st.get('att', 'unmarked')} | Vazifa: {'Ha' if st.get('hwDone') else 'Yoq'} | "
                f"Qarz: {format_som(st.get('debtAmount', 0))}"
            )

    # 4. Lesson Student Records (grades & attendance history)
    if records and role in ("teacher", "admin"):
        lines.append("")
        lines.append(f"BAHOLAR VA DAVOMAT JURNALI ({len(records)} ta oxirgi yozuv):")
        for rec in records[:25]:
            att = rec.get("attendance_status") or rec.get("attendance") or "—"
            score = rec.get("lesson_score") or rec.get("score") or rec.get("activity_score") or 0
            hw = rec.get("homework_done")
            lines.append(f"- Davomat: {att} | Ball: {score} | Vazifa: {'Bajarilgan' if hw else 'Bajarilmagan'}")

    # 5. Teacher Monthly Payouts (STRICTLY excluded for student role!)
    if role in ("teacher", "admin"):
        if payouts:
            lines.append("")
            lines.append("OYLIK HISOBOTLARI (teacher_monthly_payouts):")
            for p in payouts[:12]:
                month = p.get("month_label") or p.get("payout_month") or p.get("period") or "Joriy oy"
                gross = p.get("gross_collected_som") or p.get("gross_amount") or 0
                net = p.get("net_payout_som") or p.get("payout_amount") or p.get("teacher_share_som") or 0
                status = p.get("status") or "hisoblanmoqda"
                lines.append(f"- {month}: Jami tushum {format_som(gross)} | Ustoz ulushi {format_som(net)} ({status})")
        elif students:
            # Compute live estimate from teacher's own students when monthly payout table has no rows yet
            paid_sum = sum(
                float(s.get("price") or 500000)
                for s in students
                if s.get("status") != "new_trial"
                and s.get("finance") not in ("unpaid", "black")
                and s.get("pay") != "debt"
            )
            debt_sum = sum(
                float(s.get("debtAmount") or s.get("price") or 500000)
                for s in students
                if s.get("status") != "new_trial"
                and (s.get("finance") in ("unpaid", "black") or s.get("pay") == "debt" or float(s.get("debtAmount") or 0) > 0)
            )
            est_share = round(paid_sum * (float(share_pct) / 100.0))
            lines.append("")
            lines.append(
                f"JORIY OY MOLIYAVIY HISOBI: Jami to'langan {format_som(paid_sum)} | "
                f"Ustozning {share_pct}% ulushi: {format_som(est_share)} | "
                f"Qarzdorlik: {format_som(debt_sum)}"
            )

    # 6. Library materials
    if library:
        lines.append("")
        lines.append(f"KUTUBXONA ({len(library)} ta material):")
        for mat in library[:15]:
            lines.append(
                f"- [{mat.get('kind', 'book')}] {mat.get('title', '—')} ({mat.get('level', '—')}, layklar: {mat.get('likes', 0)})"
            )

    # 7. Recent chats (for teacher/admin)
    if isinstance(chats, dict) and chats and role in ("teacher", "admin"):
        chat_blocks: List[str] = []
        for chat_key, msgs in list(chats.items())[:8]:
            if not isinstance(msgs, list) or not msgs:
                continue
            recent_lines = []
            for m in msgs[-5:]:
                txt = m.get("text") or "[Media]"
                recent_lines.append(f"  * {m.get('sender', 'Foydalanuvchi')}: {txt}")
            chat_blocks.append(f"Chat «{chat_key}»:\n" + "\n".join(recent_lines))
        if chat_blocks:
            lines.append("")
            lines.append("OXIRGI CHATLAR:")
            lines.extend(chat_blocks)

    return "\n".join(lines)
