# BIS Education — Mandatory Engineering & Design Contract
Before editing ANY file, you MUST read:
1. `./DESIGN.md` (Primary Visual System — Linear-inspired crisp matte UI, ZERO neon glow, ZERO blurry glassmorphism)
2. `./SKILL.md` (BIS Frontend Design standards)
3. `./.claude/skills/frontend-design/SKILL.md`
4. `./.claude/skills/web-design-guidelines/SKILL.md`
5. `./.claude/skills/supabase/SKILL.md`
6. `./.claude/skills/supabase-postgres-best-practices/SKILL.md`
7. `./.claude/skills/systematic-bug-hunter/SKILL.md`
8. `./.claude/skills/tactile-ui-clarity/SKILL.md`
9. `./.claude/skills/zero-mock-data-integrity/SKILL.md`

HARD DESIGN BANS:
- NEVER use neon box-shadows / glowing buttons (e.g., glowing green or glowing indigo aura).
- NEVER use native OS `<select>` dropdowns in styled forms — build crisp custom popover selects matching Light/Dark tokens.
- NEVER ship low-contrast text (all captions/labels >= 4.5:1 WCAG AA contrast in both Light and Dark themes).
- NEVER ship truncated mobile nav labels (`O'quvchil...`) or duplicate page headers.
- ALWAYS keep Login screen matching the clean 2-column split (dark `#090D16` left brand hero + clean white card on `#F4F6FA` right canvas).
- NEVER ship fake/mock metrics, dummy students, or fake channel/SMS delivery confirmations.