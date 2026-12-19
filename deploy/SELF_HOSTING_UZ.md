# Blue Education — O'z serveringizda (Self-Host) ishga tushirish qo'llanmasi

Ushbu qo'llanma **Blue** platformasini o'z Linux serveringizda (**PostgreSQL 17 + `pgvector` + MinIO S3 + Caddy HTTPS + Node.js/React**) xavfsiz ishga tushirish va saqlab turish bosqichlarini tavsiflaydi.

---

## 1. Server talablari

| Ko'rsatkich | Minimal (1–300 o'quvchi) | Tavsiya etiladigan (300–2000 o'quvchi) |
|---|---|---|
| OT | Ubuntu 22.04 / 24.04 LTS | Ubuntu 24.04 LTS |
| CPU | 2 vCPU | 4 vCPU |
| RAM | 2 GB (+ 2 GB swap) | 4–8 GB |
| Disk (SSD/NVMe) | 40 GB | 80–160 GB (PDF va media) |
| Portlar | `22` (SSH), `80` (HTTP), `443` (HTTPS/HTTP3) | `22`, `80`, `443` |

---

## 2. Docker va DNS sozlash

1. Domen DNS panelida server IP manziliga **A-yozuv** yo'naltiring (`app` yoki `@`).
2. Docker o'rnating:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker
docker compose version
```

---

## 3. Ishga tushirish

```bash
cd /home/ubuntu/bis-education
cp deploy/.env.selfhost.example .env.selfhost
nano .env.selfhost
```

`.env.selfhost` ichida majburiy maydonlar:
- `DOMAIN` — domeningiz (masalan: `app.example.uz`)
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `R2_BUCKET_NAME`
- `JWT_SECRET` — kamida 32 belgili tasodifiy sir kalit
- AI uchun: `NVIDIA_API_KEY`, `EXPLABS_API_KEY` yoki `GROQ_API_KEY` (ixtiyoriy zaxira: `GEMINI_API_KEY`, `OPENAI_API_KEY`)

Containerlarni yig'ish va ishga tushirish:

```bash
docker compose --env-file .env.selfhost up -d --build
docker ps
docker logs --tail 60 blue-app
```

---

## 4. Ma'lumotlar bazasi sxemasi va yangilanishlar

`blue-postgres` ichida `pgvector/pgvector:pg17` ishlaydi. Server ishga tushganda `server/pgFallback.ts` (`ensureAuxiliaryTablesOnce()`) quyidagi yordamchi jadvallarni avtomatik tekshiradi va yaratadi:
- `center_payment_settings` (markaz to'lov kartasi)
- `payment_receipt_submissions` (Telegram cheklar navbati)
- `telegram_bot_sessions` (ota-ona bot sessiyalari)
- `parent_change_requests` (vaqt/guruh o'zgartirish so'rovlari)
- `user_online_status` va `user_activity_sessions` (jonli onlayn va faollik davomiyligi)
- `groups.third_teacher_id` va `student_parent_contacts.extra_phones`

---

## 5. Ota-ona Telegram Boti va Markaz kartasi

1. **@BotFather** orqali bot yarating va tokenni oling.
2. **Reception → Kanallar → Telegram bot** bo'limiga tokenni kiriting va saqlang.
   - HTTPS domen bo'lsa webhook ulang (`POST /api/webhooks/telegram/:webhookKey`).
   - Aks holda serverdagi `startTelegramBotPollingLoop()` har 5 soniyada yangilanishlarni avtomatik oladi (overlap mutex bilan).
3. **Reception → Moliya → Markaz kartasi** tugmasida karta raqami, karta egasi, bank va oylik to'lov kunini saqlang.
4. Ota-onalar yuborgan cheklar **Moliya → Cheklar (TG)** bo'limiga tushadi; tasdiqlanganda `student_tuition_payments` yoziladi, `paid_until_date` uzaytiriladi va ota-onaga Telegram orqali xabar yuboriladi.

---

## 6. SMS Gateway (Android Traccar / Eskiz / PlayMobile)

```env
SMS_PROVIDER=traccar
TRACCAR_SMS_URL=http://192.168.1.50:8082
TRACCAR_SMS_TOKEN=sizning_tokeningiz
```

Eskiz (`ESKIZ_EMAIL`, `ESKIZ_PASSWORD`) yoki PlayMobile (`PLAYMOBILE_LOGIN`, `PLAYMOBILE_PASSWORD`) ham qo'llab-quvvatlanadi. Hech biri sozlanmagan bo'lsa SMS xavfsiz `simulated_queued` holatda `sms_delivery_logs` jadvaliga yoziladi.

---

## 7. Kunlik zaxira nusxa (Backup) va Supabase migratsiyasi

```bash
chmod +x deploy/backup-postgres.sh deploy/migrate-from-supabase.sh
./deploy/backup-postgres.sh
```

Har kecha `03:00` da avtomatik zaxira olish (`crontab -e`):

```cron
0 3 * * * /home/ubuntu/bis-education/deploy/backup-postgres.sh >> /var/log/blue-pg-backup.log 2>&1
```

Supabase'dan migratsiya qilishdan oldin doim `--dry-run` bilan tekshiring:

```bash
SOURCE_DATABASE_URL="postgresql://..." ./deploy/migrate-from-supabase.sh --dry-run
```

---

## 8. Yangilash va nosozliklarni tekshirish

```bash
# Yangilash
docker compose --env-file .env.selfhost up -d --build app

# Loglar va sog'liq
docker logs --tail 100 blue-app
curl -fsS http://127.0.0.1:3000/api/health
```

- `blue-app` **healthy** bo'lishi va loglarda `42703`, `405` yoki `TransformError` bo'lmasligi kerak.
- `.env.selfhost` faylini o'zgartirgandan so'ng `docker compose --env-file .env.selfhost up -d app` buyrug'ini bering.
