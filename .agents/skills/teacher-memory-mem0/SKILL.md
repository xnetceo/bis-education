# Skill: Teacher Long-Term Memory Engine (Mem0 Extraction-First Pattern)
1. **Per-Teacher Isolated Memory Tables** (Supabase PostgreSQL + RLS `teacher_id = auth.uid()`):
   - `teacher_chat_sessions` & `teacher_chat_messages`: Persist full conversation history per teacher so context survives page reloads and sessions.
   - `teacher_memory_facts` (`id`, `teacher_id`, `category ['style','preference','teaching_pace','group_note','personal_habit']`, `fact_text`, `confidence`, `embedding vector`, `updated_at`): Compact distilled facts about how THIS teacher likes to work and communicate.
2. **Async Background Extraction (Zero Hot-Path Latency)**:
   - After each meaningful conversation turn, asynchronously invoke the fast router model (`AI_FAST_ROUTER_MODEL`) to extract/update/deduplicate durable facts (e.g., "Ustoz qisqa va lo'nda javoblarni yoqtiradi", "Laser A2+ guruhida ko'proq speaking mashqlari beradi").
3. **Memory Injection**:
   - On every new turn, retrieve the top 6 most relevant `teacher_memory_facts` + last 8 messages for that `teacher_id` and inject them silently into system context. NEVER say "Xotiramga qarasam siz..." — just naturally adapt like a colleague who knows them well.
4. **Privacy**:
   - Strictly isolated per `teacher_id`. Never cross-contaminate memories between teachers.
