---
name: tactile-ui-clarity
description: Visual affordance, confirmation safety, mobile responsiveness, and clean Uzbek UI standards for BIS Education.
---

# Tactile UI Clarity

1. **Clear affordances**: Every clickable button, tab, link, or table action MUST look unmistakably interactive (distinct border/fill, contrast >= 4.5:1, hover/active transition, `cursor: pointer`). Static text/badges must stay clearly passive.
2. **Confirmation before critical actions**: Require an explicit Uzbek confirmation modal (`Tasdiqlaysizmi?`) before delete, archive, transfer group, password reset, freeze/unfreeze, status change, or payment edits.
3. **Mobile-first clean layouts**: Test/design Reception, Teacher, and Student screens for 375px–430px viewports with zero horizontal overflow, clean profile headers, no duplicated identity blocks, and no truncated nav labels.
4. **Card scannability & matte polish**: Follow `DESIGN.md` — matte surfaces, zero neon glows, custom popover selects (never native `<select>`), side-by-side responsive cards for schedules/lessons.
5. **Theme & language**: All user-facing text in crisp, natural Uzbek. Keep dark/light theme toggles strictly inside Settings/profile menus — never prominent header pills.

