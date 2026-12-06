# BIS Education — PostgreSQL / Supabase Migration Order

All migrations in this directory are designed to be **idempotent** and should be executed sequentially on top of the base schema (`supabase_schema.sql`).

## Duplicate Number Prefix Resolution

Two legacy numeric prefixes (`001_*` and `011_*`) contain two distinct files each. To preserve git history and avoid breaking existing deployment scripts, filenames were kept stable and must be executed in the exact order below:

| Order | File | Purpose |
| --- | --- | --- |
| 0 | `../../supabase_schema.sql` | Base BIS tables (`users`, `groups`, `group_enrollments`, etc.) |
| 1 | `001_extend_schema.sql` | Profile & schedule column extensions on base tables |
| 2 | `001_library_materials.sql` | Initial `library_materials` table (runs **after** `001_extend_schema.sql`) |
| 3 | `002_complete_platform_schema.sql` | Full LMS/CRM tables (sessions, audit logs, payments, chat, notifications) |
| 4 | `007_views_rpc_realtime.sql` | Reporting views (`v_*`), `fn_record_tuition_payment` RPC, Realtime publications |
| 5 | `008_ai_message_feedback.sql` | `ai_message_feedback` table & ratings |
| 6 | `009_rag_homework_profile_sync.sql` | Initial RAG documents, pacing plans, homework tables & auth full_name sync |
| 7 | `010_bis_production_core.sql` | Production `library_books`, `library_chunks`, pgvector search, storage buckets & core RLS |
| 8 | `011_chat_messenger_pro.sql` | Messenger edit/delete metadata, `chat_messages_archive` & composite indexes |
| 9 | `011_teacher_memory_and_progress.sql` | Teacher chat sessions/messages, Mem0 `teacher_memory_facts` & `group_unit_progress` (runs **after** `011_chat_messenger_pro.sql`) |
| 10 | `012_books_frozen_kits_notifications_feedback.sql` | `notifications`, `book_unit_kits`, `ai_feedback_lessons` |
| 11 | `015_library_extra_homework.sql` | `library_book_comments` & extra homework metadata |
| 12 | `016_live_lessons_reception.sql` | `live_lesson_sessions` & `reception_alerts` |
| 13 | `018_catalog_books_system.sql` | Centralized 10-book catalog (`catalog_books`, `catalog_book_units`) |
| 14 | `019_rls_auth_uid_hardening.sql` | **Required final hardening pass:** `private` schema `auth_uid <-> user_id` bridge, `TO authenticated` + `(select auth.uid())` initPlan RLS policies across all tables, duplicate 009/010 policy cleanup, `WITH CHECK` enforcement, `security_invoker = true` views, and function `search_path` hardening |

## Applying Migrations

Using `psql`:

```bash
for f in \
  001_extend_schema.sql \
  001_library_materials.sql \
  002_complete_platform_schema.sql \
  007_views_rpc_realtime.sql \
  008_ai_message_feedback.sql \
  009_rag_homework_profile_sync.sql \
  010_bis_production_core.sql \
  011_chat_messenger_pro.sql \
  011_teacher_memory_and_progress.sql \
  012_books_frozen_kits_notifications_feedback.sql \
  015_library_extra_homework.sql \
  016_live_lessons_reception.sql \
  018_catalog_books_system.sql \
  019_rls_auth_uid_hardening.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "backend/migrations/$f"
done
```

## Security Verification Checklist

After applying `019_rls_auth_uid_hardening.sql`:

1. Verify every public table has RLS enabled:
   ```sql
   SELECT tablename, rowsecurity
   FROM pg_tables
   WHERE schemaname = 'public'
   ORDER BY tablename;
   ```
2. Verify no `anon` access exists on user tables and that `private.current_bis_user_id()` is not executable by `anon`:
   ```sql
   SELECT has_function_privilege('anon', 'private.current_bis_user_id()', 'EXECUTE'); -- expected: false
   ```
3. Verify an authenticated teacher only reads their own `public.users`, `public.groups`, `public.teacher_monthly_payouts`, and `public.live_lesson_sessions` rows, and cannot elevate their own `role` via `UPDATE public.users`.
