# Skill: Production Multi-Model Router & Automatic Failover (NVIDIA NIM)
1. **Single API Key (`NVIDIA_API_KEY`) + Code Defaults**:
   - NEVER require separate secrets for model IDs. Keep defaults in code with `process.env` overrides.
2. **Task-Based Routing Matrix**:
   - `FAST_ROUTER / CASUAL_SHORT / MEMORY_EXTRACT` -> `nvidia/nemotron-3.5-bolt-e4b` -> fallback `z-ai/glm-5-3-flash`
   - `MAIN_CHAT / TOOL_CALLING / UZBEK_PEER` -> `google/gemma-4-31b-it` -> fallback `mistralai/mistral-large-4`
   - `PROFESSOR_DEEP / IELTS_EXAM / LESSON_PLAN` -> `deepseek-ai/deepseek-v4.1-flash` -> fallback `moonshotai/kimi-k3.1-pro` -> fallback `nvidia/nemotron-3-ultra-550b-a55b`
   - `BOOK_OCR_PARSE` -> `nvidia/nemotron-3.5-parse`
   - `RAG_EMBED` -> `nvidia/nemotron-3.5-embed-8b` -> fallback `nvidia/nemotron-3.5-embed-1b`
   - `RAG_RERANK` -> `nvidia/nemotron-3.5-rerank-8b`
   - `VOICE_GRADING` -> `nvidia/nemotron-3-nano-omni-30b-a3b`
   - `TTS_DICTATION` -> `nvidia/magpie-tts-zeroshot` (client Web Speech fallback)
3. **Resilience & Self-Healing**:
   - On server startup, cache available model IDs from `${NVIDIA_NIM_BASE_URL}/models` so any renamed/deprecated ID resolves automatically to the nearest active free model instead of failing with 404.
   - On HTTP 429/5xx or timeout, immediately failover to the next model in the tier chain.
   - Keep intent routing local/fast (<150ms heuristic first, fast LLM only when ambiguous) and cache repeated read-only book queries.
