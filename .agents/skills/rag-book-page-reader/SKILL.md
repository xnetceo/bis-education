# Skill: NotebookLM-Style Book & Page-Range RAG
1. Every uploaded book (Course book OR Library book) MUST be parsed page-by-page (`page_number`, `unit_number`, `content`, `embedding`) and stored in `library_chunks` with `teacher_id` and `book_id`.
2. Support TWO precision scoping modes when asking AI or generating tests:
   - **By Group's Current Unit** (auto-selected from the active group's progress, e.g., Laser A2+ Unit 1).
   - **By Exact Page Range or Section** (e.g., `14–18-bet` from any course book or supplementary Library book).
3. Retrieval pipeline: Filter by `book_id` + (`unit_number` OR `page_number BETWEEN start AND end`) -> vector similarity -> rerank -> inject exact page excerpts into prompt with mandatory `[bet X]` citations.
4. If chunks for a book are empty or still indexing, trigger on-demand parsing immediately rather than hallucinating book content.
