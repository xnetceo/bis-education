# Skill: Go Backend Pro
- Write idiomatic Go (1.24+) with strict `handler -> service -> repository` separation.
- Always propagate `context.Context` with explicit timeouts on DB and external HTTP calls.
- Use `pgxpool` safely, guard WebSocket hubs against data races (`go test -race ./...`), and return structured JSON errors.
- Keep `server.ts` TypeScript endpoints synchronized with Go routes so environments without a Go compiler never fail with 502.
