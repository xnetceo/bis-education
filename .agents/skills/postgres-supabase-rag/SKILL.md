# Skill: PostgreSQL, Supabase RLS & pgvector RAG
- Enforce strict tenant/teacher isolation (`teacher_id = auth.uid()`) in BOTH Supabase RLS policies and backend SQL queries.
- Never leak cross-teacher counts, empty internal table names, or hardcoded future dates; always use `Asia/Tashkent` (UTC+5).
- Use `SECURITY DEFINER` with explicit `SET search_path = public` for `auth.users` -> `public.profiles` sync triggers.
- Index `pgvector` embeddings with HNSW and filter by `teacher_id`, `group_id`, and `book_id` before similarity search.
