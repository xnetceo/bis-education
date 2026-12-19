---
name: zero-mock-data-integrity
description: Strict policy forbidding fake, hardcoded, or seed metrics and requiring honest unconnected states across BIS Education.
---

# Zero Mock Data Integrity

1. **Real PostgreSQL data only**: Every KPI, student count, attendance %, ranking %, skill score, risk/churn badge, and top-performer flag MUST be computed from real PostgreSQL rows or verified external APIs.
2. **No fake fallbacks**: Never substitute `100%`, `97%`, `60%`, dummy students, or mock chats when data is empty. Render `0%`, `—`, `"Ma'lumot yo'q"`, or `"Rejalashtirilgan"` (for future lessons) honestly.
3. **Transparent criteria**: Every risk/churn/top-performer badge must explain exact DB-backed reasons on hover/click.
4. **Honest external integrations**: If Telegram Bot, SMS gateway, or Meta Instagram Direct API credentials are not configured/verified, show clear `"Ulanmagan"` state with real Save + Test Connection controls. Never fake delivery or username-only mock inboxes.
5. **Preserve dates & history**: Never penalize attendance before `joined_at`/`enrolled_at` or score future scheduled lessons as `0`.

