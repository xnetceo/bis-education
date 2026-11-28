# Skill: Cloudflare Pages, R2 & Vite 6+
- Maintain Vite >= 6.0.0, modern `@vitejs/plugin-react`, and Node 22 LTS (`.nvmrc`) for Cloudflare automatic builds.
- Include SPA fallback (`public/_redirects` or `wrangler.jsonc`) so client routes never return 404 on reload.
- Store all chat media, books, and audio persistently in Supabase Storage or Cloudflare R2 using durable paths (never ephemeral `blob:` URLs or local `uploads/`).
