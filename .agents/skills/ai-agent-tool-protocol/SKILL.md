# Skill: AI Agent, Tool-Calling & Zero-Stub Protocol (Anthropic + OpenAI Standards)
1. NEVER leak raw tool markup (`<tool_call>`, `<function=...>`, JSON tool payloads) into user-visible chat messages.
2. Backend MUST parse both native OpenAI-style `tool_calls` AND fallback XML `<tool_call><function=...>` tags from open models (Nemotron/Mistral/DeepSeek/Gemma), execute the tool server-side, feed tool results back to the LLM, and return ONLY clean natural Uzbek prose.
3. ZERO STUBS / ZERO PLACEHOLDERS: Never return generic filler like "Unit 12 uchun lesson_plan tayyorlandi." If generation fails, retry with fallback model or return an explicit actionable error — never fake success.
4. Strict language & persona: Respond in crisp, natural literary Uzbek (understand user typos/slang silently). Never expose model IDs, DB table names, or speculate about "test mode".
