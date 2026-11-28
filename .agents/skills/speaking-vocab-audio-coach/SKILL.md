# Skill: Speaking, Dictation & Vocabulary Mastery Coach
1. **Step-by-Step Vocabulary & Dictation Mode**:
   - Extract target words/phrases directly from the selected book Unit or page range.
   - Deliver words one-by-one: play pronunciation audio (TTS `magpie-tts-zeroshot` or Web Speech fallback) -> student either **types what they heard (Dictation)** OR **records their voice (Pronunciation/Speaking)**.
2. **IELTS Speaking & Voice Homework Mode**:
   - Structured Part 1 (short Q&A), Part 2 (Cue card with 1-min prep + 2-min recording), or Part 3 (follow-up).
   - Store student audio persistently in Cloudflare R2 (`homework-files/`).
3. **Evidence-Based AI Grading (Zero Hallucination)**:
   - Analyze submitted text/audio with `AI_OMNI_AUDIO_MODEL` against the exact target vocabulary/rubric.
   - Return concrete metrics: `vocab_mastery_pct` (0-100), `missed_words[]`, `grammar_or_pronunciation_issues[]`, and 2-3 actionable teacher recommendations grounded strictly in student output.
