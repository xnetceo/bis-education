---
name: systematic-bug-hunter
description: Root-cause debugging protocol for BIS Education full-stack issues across PostgreSQL, Express/Node APIs, WebSockets, and React UI.
---

# Systematic Bug Hunter

Before patching any bug:
1. **Verify DB schema first**: Inspect real columns, types, enums, and constraints in `blue-postgres` before writing or editing SQL/PostgREST calls. Never guess column names.
2. **Trace the full path**: Network request -> auth/RBAC middleware -> route handler -> `sbRest`/PG query -> WS event -> React state/UI render.
3. **Check response & error shapes**: Confirm exact JSON keys and `sbRest(method, relPath, body, prefer)` argument order (`{ ok, status, data, errorText }`). Never treat `{ ok, data }` as raw rows.
4. **Zero silent failures**: Always exit loading states in `finally`, return honest HTTP status codes and Uzbek error messages, and never mask failures with fake `ok: true` or infinite spinners.
5. **Prove with live checks**: After edits, rebuild/run against the real container and DB and verify logs show zero `42703`, `405`, or unhandled rejections.

