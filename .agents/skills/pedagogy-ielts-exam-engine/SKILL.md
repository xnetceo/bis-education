# Skill: Pedagogy, IELTS Exam & Homework Engine (Google LearnLM + CEFR/IELTS Standards)
1. SEPARATE CONTEXTS STRICTLY:
   - **In-class Lesson Plan (`lesson_plan`)**: Warm-up, concept explanation from the book, pair/team classroom activities, teacher tips, board examples, timing breakdown.
   - **Individual Take-Home Homework (`homework`)**: Designed for a single student on their phone at home. NEVER include "jamoaviy o'yin" (team classroom games) in take-home homework! Support randomized question/option order per student so students cannot trivially copy.
2. THREE CALIBRATED DIFFICULTY TIERS (must genuinely change cognitive load, not just label):
   - **Standart (A1–A2 / Fundamental)**: Direct comprehension, gap-fill, matching, clear vocabulary recall from selected pages/unit.
   - **O'rtacha (B1–B2 / Applied)**: Contextual grammar transformation, error correction, short paragraph reading with inference, collocations.
   - **Chuqurlashtirilgan / IELTS Qiyin (B2–C1 / Exam Rigor)**: IELTS-style True/False/Not Given, Matching Headings, Distractor-heavy Multiple Choice, Sentence Completion with strict word limits ("NO MORE THAN TWO WORDS"), Academic paraphrasing, and Band 7+ Writing/Speaking prompts.
3. MANDATORY STRUCTURED OUTPUT (JSON + Teacher Preview):
   Every generated test/homework MUST return full structured items: `title`, `source_book`, `unit_or_pages`, `difficulty`, `questions[]` (each with `id`, `type`, `prompt`, `options`, `correct_answer`, `explanation_uz`, `source_page`), and `answer_key`. Teacher MUST inspect, edit, or regenerate before clicking "Guruhga vazifa sifatida yuborish".
