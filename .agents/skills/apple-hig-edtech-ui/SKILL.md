# Skill: Apple HIG + Vibrant Modern EdTech Design System
1. **Visual Energy & Craft (No Lifeless Flat Gray)**:
   - Use refined Apple-inspired surfaces (warm/crisp layered light mode `#F5F7FB` canvas with elevated `#FFFFFF` cards, soft tinted shadows, subtle indigo/cobalt/emerald/amber semantic accents) and rich deep-slate dark mode.
   - **KPI Cards**: NEVER render bare dashes (`—`) as placeholders. Each metric card MUST have a crisp colored icon badge (Lucide icon inside a soft tinted rounded container), tabular numerals, and clear interactive hover/empty states.
2. **Strict Geometry Consistency**:
   - Eliminate ALL stray square buttons (`border-radius: 0`, e.g., tab pills like "Video darslar"). Every button, tab, pill, input, and card MUST use unified radius tokens (`rounded-xl` / `rounded-full`).
   - NEVER add new styles to `src/styles/legacy.css`; override conflicting legacy rules cleanly in `src/styles/design-system.css`.
3. **Clear Information Architecture**:
   - **Darslarim (Group Teaching Hub)**: Active group's course book (e.g., Laser A2+), current Unit progress, "Add extra unit / advance unit", today's teaching launch, lesson videos.
   - **Kutubxona (Reference & Supplementary Library)**: Pure curated books/materials (teacher's personal + center library) WITHOUT fake "Bugungi dars Unit 12" banners. Teachers can still open any book in Reader or select specific pages for AI explanation/tests.
   - **Uyga vazifalar (Homework & AI Studio)**: Always bound to (1) Target Group (auto-detecting its current Unit) AND (2) Source Book (Course book or Library book + Unit or Page range), plus Video/Test attachments and Student Submission AI Review.
