# Blue Education

O'quv markazlari uchun yagona ta'lim, boshqaruv, moliya, real-vaqt aloqa va AI yordamchi platformasi.

Ushbu tizim o'z serverida (self-hosted) **Docker + PostgreSQL 17 (`pgvector`) + MinIO / Cloudflare R2 + Caddy HTTPS + Node.js/TypeScript + React/Vite** asosida ishlaydi va tashqi bulutli Supabase qaramligisiz to'liq mustaqil boshqariladi.

---

## Portallar va rollar (RBAC)

| Portal | Yo'nalish | Rollar | Asosiy imkoniyatlar |
|---|---|---|---|
| **O'qituvchi** | `/app/*` | `main_teacher`, `support_teacher` | Jonli dars va PDF darslik o'quvchi (sahifa kalibratsiyasi bilan), davomat va jurnal, uyga vazifa, kutubxona, reyting, messenger, Blue AI agent |
| **Reception / Rahbariyat** | `/reception/*` | `reception`, `admin`, `director`, `owner` | Lidlar va qo'ng'iroq qidiruvi (oxirgi raqamlar bo'yicha), kanallar (Telegram Bot, Target, Instagram Direct), guruhlar (3 tagacha ustoz), o'quvchilar, ustozlar, jadval, moliya, Telegram cheklarini tasdiqlash, SMS jurnal, tangalar, faollik nazorati, Reception AI agent |
| **O'quvchi** | `/student/*` | `student` | O'quv yo'li (Unitlar), imtihon va mashqlar, lug'at/reading/speaking AI, darsliklar, uyga vazifalar, battle, tangalar va do'kon, support yozuvlari, chat |
| **Ota-ona Telegram Bot** | Bot API | Ota-onalar (telefon raqami orqali) | Farzand natijasi/davomat/vazifa/zaif mavzular, dars jadvali, bir nechta farzand qo'shish, markaz kartasi orqali to'lov va chek yuborish, oldindan to'lov, vaqt/guruh o'zgartirish so'rovi, 3 ta ustoz bilan 2 tomonlama xabar almashish |

---

## Texnologik stek

- **Frontend:** React 18, Vite 6, React Router 6, Tailwind CSS 3, Lucide Icons, `pdfjs-dist` (PDF ko'ruvchi), `react-markdown`
- **Backend:** Node.js 22, Express 4, TypeScript (`tsx`), WebSocket (`ws`)
- **Ma'lumotlar bazasi:** PostgreSQL 17 (`pgvector/pgvector:pg17`) + `server/pgFallback.ts` orqali Supabase-mos REST ko'prigi (`sbRest` / `sbOptionalGet`)
- **Fayl saqlash:** MinIO (S3-mos self-host) yoki Cloudflare R2 (`@aws-sdk/client-s3`), imzolangan `/uploads/:filename` va `/api/media/stream` oqimlari
- **AI qatlami:** NVIDIA NIM / ExpLabs / Groq / ixtiyoriy Gemini & OpenAI zaxira provayderlari (`server/nvidiaClient.ts`, `server/chatActionTools.ts`, `server/receptionAiTools.ts`)
- **SMS shlyuzi:** Android Traccar SMS Gateway (3s anti-spam navbati), Eskiz.uz, PlayMobile yoki xavfsiz `simulated_queued` zaxira rejimi (`server/smsService.ts`)
- **Reverse Proxy:** Caddy 2 (avtomatik Let's Encrypt HTTPS, `/api/ws` WebSocket, `100 MB` yuklash)
- **Mobil / Desktop:** Capacitor 8 (Android), Tauri 2 (Desktop), PWA (`public/manifest.webmanifest`, `public/sw.js`)

---

## Loyiha tuzilishi

```text
bis-education/
├── server.ts                       # Asosiy HTTP/WS gateway, AI chat, upload/media stream
├── server/
│   ├── pgFallback.ts               # Mahalliy PostgreSQL REST ko'prigi va yordamchi jadvallar DDL
│   ├── supabaseFallback.ts         # Auth/sessiya, messenger, kutubxona va profil endpointlari
│   ├── supabaseFallbackMutations.ts# Guruh, o'quvchi, davomat va to'lov mutatsiyalari
│   ├── fastPathHandlers.ts         # Tezkor chat, guruh, live dars, kutubxona va notification route'lari
│   ├── receptionRoutes.ts          # Reception/Admin/Director CRM, moliya, cheklar, SMS, user-activity API
│   ├── leadsRoutes.ts              # Multi-center lidlar, kanallar, Meta/TG webhook, caller-lookup
│   ├── parentTelegramBot.ts        # 2 tomonlama ota-ona Telegram bot dvigateli (webhook + polling)
│   ├── chatActionTools.ts          # O'qituvchi AI agent vositalari (real PG mutatsiyalari + tasdiq)
│   ├── receptionAiRoutes.ts        # Reception AI sessiyalar, tarix va chat API
│   ├── receptionAiTools.ts         # Reception AI vositalari va UI clientActions
│   ├── nvidiaClient.ts             # Multi-provider LLM router va tool-loop
│   ├── teacherMemory.ts            # O'qituvchi AI xotirasi va sessiya tarixi
│   ├── wsHub.ts                    # WebSocket hub, onlayn holat, faollik sessiyalari, data:changed bus
│   ├── smsService.ts               # Traccar / Eskiz / PlayMobile unified SMS xizmati
│   ├── r2Storage.ts                # S3 / MinIO / Cloudflare R2 presign va upload
│   ├── catalogBooksRoutes.ts       # Markaz katalog kitoblari va sahifa kalibratsiyasi
│   ├── bookPageAiRoutes.ts         # Kitob sahifasi bo'yicha AI tahlil va mashqlar
│   ├── studentPortalRoutes.ts      # O'quvchi kabineti, vazifalar, kitoblar, support
│   ├── studentLearningRoutes.ts    # O'quv yo'li, server-tomonli imtihon baholash
│   ├── studentEconomyRoutes.ts     # Tangalar, do'kon, tadbirlar va referallar
│   └── studentBattleRoutes.ts      # Real-vaqt Battle xonalari va natijalar
├── src/
│   ├── app/                        # Router, AppLayout va rol-asosli himoya
│   ├── features/
│   │   ├── auth/                   # Enterprise 2-ustunli Login, AuthContext, Reception murojaat modali
│   │   ├── ai/                     # Blue Agent paneli, xabar bloklari va yordamchilar
│   │   ├── messenger/              # Telegram uslubidagi chat, download gate, ovoz, reaksiyalar
│   │   ├── reception/              # Barcha 17 Reception/Director/Admin sahifalari
│   │   ├── lessons/                # Fullscreen PDF reader, kalibratsiya, kutubxona
│   │   ├── student/                # O'quvchi portali sahifalari
│   │   └── platform/               # PlatformContext, WebSocket sinxronizatsiya va overlaylar
│   ├── services/                   # API klientlar, chatMediaCache, socket
│   └── shared/                     # UI komponentlar (UserAvatar, ConfirmModal, Select, AiAgentCursor)
├── backend/migrations/             # SQL migratsiyalar
├── supabase/migrations/            # Kengaytirilgan SQL migratsiyalar (025–030+)
├── deploy/                         # Caddyfile, .env.selfhost.example, backup/migrate skriptlar
├── Dockerfile
└── docker-compose.yml
```

---

## Ishga tushirish (Docker Self-Host)

1. Muhit faylini tayyorlang:

```bash
cp deploy/.env.selfhost.example .env.selfhost
nano .env.selfhost
```

2. Barcha xizmatlarni (`postgres`, `minio`, `minio-init`, `app`, `caddy`) ishga tushiring:

```bash
docker compose --env-file .env.selfhost up -d --build
```

3. Salomatlik holatini tekshiring:

```bash
docker ps
curl -fsS http://127.0.0.1:3000/api/health
```

Batafsil VPS, DNS/HTTPS, zaxira nusxa (backup), Supabase migratsiya va SMS gateway sozlash qo'llanmasi: [deploy/SELF_HOSTING_UZ.md](deploy/SELF_HOSTING_UZ.md).

---

## Asosiy muhit o'zgaruvchilari (`.env.selfhost`)

| O'zgaruvchi | Vazifasi |
|---|---|
| `DOMAIN` | Domen nomi (`Caddyfile` HTTPS uchun) |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | PostgreSQL 17 ulanishi |
| `DATABASE_URL` | Node.js server uchun to'liq Postgres URI |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `R2_BUCKET_NAME` | MinIO / S3 fayl ombori |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | S3 yoki Cloudflare R2 ulanishi |
| `JWT_SECRET` | Sessiya va imzolangan fayl havolalari kaliti |
| `NVIDIA_API_KEY`, `EXPLABS_API_KEY`, `GROQ_API_KEY` | AI provayder kalitlari (kamida bittasi tavsiya etiladi) |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENAI_API_KEY` | Ixtiyoriy zaxira AI provayderlar |
| `SMS_PROVIDER`, `TRACCAR_SMS_URL`, `TRACCAR_SMS_TOKEN` | SMS yuborish shlyuzi |
| `META_APP_SECRET` | Instagram/Meta webhook HMAC tekshiruvi |

> **Muhim:** `.env.selfhost`, kalitlar va `backups/` fayllarini hech qachon Git repozitoriyga yuklamang.

---

## Asosiy skriptlar

```bash
npm run dev        # Serverni development rejimida ishga tushirish (tsx server.ts)
npm run build      # Frontend production yig'ish (vite build)
npm run test       # Asosiy unit testlar
npm run test:all   # Barcha server va src unit testlar
```

Docker ichida testlarni ishlatish:

```bash
docker exec blue-app sh -c 'npm run test'
```

---

## Xavfsizlik va arxitektura tamoyillari

- **Qat'iy RBAC:** `student`, `main_teacher`, `support_teacher`, `reception`, `admin`, `director` rollari backend va frontendda alohida himoyalangan.
- **Imzolangan media:** Public avatarlardan tashqari `/uploads/*` fayllar Bearer token yoki muddati cheklangan HMAC imzosi (`?exp=&sig=`) bilan beriladi.
- **Chat o'chirish siyosati:** Xabarni hamma uchun (`scope: 'everyone'`) faqat muallif o'chira oladi; qolganlar faqat o'zi uchun (`scope: 'me'`).
- **Haqiqiy ma'lumotlar (Zero Mock Data):** Barcha reyting, davomat, qarz, xavf signallari va to'lovlar faqat PostgreSQL jadvalidan hisoblanadi; ulanmagan tashqi kanallar (Telegram / Instagram / SMS) halol `"Ulanmagan"` yoki `"simulyatsiya"` holatida ko'rsatiladi.
- **Xavfsiz parol tiklash:** Vaqtinchalik parollar `crypto.randomInt` bilan kamida 8 belgi uzunlikda yaratiladi va `bcryptjs` bilan xeshlanadi.
- **Dizayn tizimi:** `DESIGN.md` va `GEMINI.md` asosidagi matte Linear uslubi (neon porlashsiz, mahalliy `<select>` siz, WCAG AA kontrast).

---

## Yangi markazni ishga tushirgandan keyin sozlash

1. **Kirish sahifasi (`/`):** Staff yoki Student ID bilan tizimga kiring. Kirishda muammo bo'lsa **Receptionga xabar yuborish** tugmasi orqali murojaat yuboriladi (`POST /api/public/inquiries`).
2. **Reception → Kanallar:** Haqiqiy Telegram Bot Token kiriting (webhook yoki avtomatik 5s polling ishlaydi). Instagram Direct uchun Meta Page Access Token va IG Business Account ID ulang.
3. **Reception → Moliya → Markaz kartasi:** Ota-onalarga Telegram botda ko'rsatiladigan karta raqami, karta egasi, bank va oylik to'lov kunini kiriting.
4. **Reception → Guruhlar:** Zarurat bo'lsa har bir guruhga Asosiy, Support va 3-ustozni biriktiring.
