# Skill: Go, PostgreSQL/Supabase RLS & Cloudflare R2
- Enforce `teacher_id = auth.uid()` in RLS and API queries; keep `Asia/Tashkent` (UTC+5) real time.
- Persist all media (chat images, books, homework audio) in Cloudflare R2 with automatic Supabase Storage fallback.
- Ensure `server.ts` handles auth/session/chat directly against Supabase whenever local Go (`127.0.0.1:4080`) is unavailable (zero 502 errors).
