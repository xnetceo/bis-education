# Blue Education — O'z serveringizda (VPS / Ofis serveri) mustaqil ishga tushirish qo'llanmasi

Ushbu qo'llanma yordamida **Blue** platformasini Supabase va Cloudflare R2 ga bog'lanmasdan, **100% o'z Linux serveringizda** (PostgreSQL 16 + MinIO S3 + Caddy avtomatik HTTPS) 10 daqiqa ichida ishga tushirishingiz mumkin.

---

## 1. Server (VPS) tanlash talablari

| Ko'rsatkich | Minimal (1–300 o'quvchi) | Tavsiya etiladigan (300–2000 o'quvchi) |
|---|---|---|
| Operatsion tizim | Ubuntu 22.04 / 24.04 LTS | Ubuntu 24.04 LTS |
| CPU | 2 vCPU | 4 vCPU |
| RAM | 2 GB (+ 2 GB swap) | 4 GB |
| Disk (NVMe SSD) | 40 GB | 80–160 GB (PDF va media fayllar uchun) |
| Ochiladigan portlar | `22` (SSH), `80` (HTTP), `443` (HTTPS) | `22`, `80`, `443` |

> **Maslahat:** Hetzner, DigitalOcean, Contabo yoki O'zbekiston mahalliy VPS provayderlaridan (UZINFOCOM / Eskiz / Servers.uz) foydalanishingiz mumkin.

---

## 2. Docker o'rnatish va DNS ulash

1. Domeningizning DNS panelida **A-yozuv** qo'shing:
   - **Host/Name:** `app` (yoki `@`)
   - **Value:** Serveringizning ommaviy IP manzili (masalan: `185.100.200.50`)
   - **TTL:** Auto / 300

2. Serverga SSH orqali kiring va Docker hamda Docker Compose o'rnating:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker
docker compose version
```

---

## 3. Loyihani sozlash va 1 buyruq bilan ishga tushirish

```bash
# Loyiha papkasiga kiring
cd /opt/blue-education

# Sozlamalar shablonidan ishchi .env.selfhost faylini yarating
cp deploy/.env.selfhost.example .env.selfhost
nano .env.selfhost
```

`.env.selfhost` ichida kamida quyidagilarni to'ldiring:
- `DOMAIN` — domeningiz (masalan: `app.blue-edu.uz`)
- `POSTGRES_PASSWORD` — kuchli baza paroli
- `MINIO_ROOT_PASSWORD` va `R2_SECRET_ACCESS_KEY` — bir xil kuchli parol
- `JWT_SECRET` — kamida 32 belgili tasodifiy kalit
- `NVIDIA_API_KEY` — AI Yordamchi uchun (ixtiyoriy)

So'ng butun tizimni ishga tushiring:

```bash
docker compose --env-file .env.selfhost up -d --build
```

Holatni tekshiring:

```bash
docker compose ps
curl -fsS https://app.blue-edu.uz/api/health
```

Caddy avtomatik tarzda bepul **Let's Encrypt HTTPS** sertifikatini oladi, WebSocket (`/api/ws`) ni ulaydi va `100 MB` gacha PDF/media yuklashni qo'llab-quvvatlaydi.

---

## 4. Supabase'dan barcha ma'lumotlarni ko'chirish

Agar ilgari Supabase ishlatgan bo'lsangiz, barcha jadvallar va ma'lumotlarni xavfsiz ko'chirish uchun:

```bash
chmod +x deploy/migrate-from-supabase.sh deploy/backup-postgres.sh

# 1) Avval sinov (dry-run) — hech narsa o'zgarmaydi, faqat ulanish va jadvallar tekshiriladi:
SOURCE_DATABASE_URL="postgresql://postgres.<REF>:<PAROL>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require" \
  ./deploy/migrate-from-supabase.sh --dry-run

# 2) Haqiqiy ko'chirish (avtomatik zaxira nusxa ham oladi):
SOURCE_DATABASE_URL="postgresql://postgres.<REF>:<PAROL>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require" \
  ./deploy/migrate-from-supabase.sh
```

Ko'chirish yakunlangach ilovani qayta ishga tushiring:

```bash
docker compose restart app
```

---

## 5. Kunlik avtomatik zaxira nusxa (Backup) sozlash

Har kecha soat `03:00` da baza siqilgan `.sql.gz` ko'rinishida saqlanadi va oxirgi **14 kunlik** nusxalar ushlab turiladi:

```bash
crontab -e
```

Quyidagi qatorni qo'shing:

```cron
0 3 * * * /opt/blue-education/deploy/backup-postgres.sh >> /var/log/blue-pg-backup.log 2>&1
```

---

## 6. Android Traccar SMS Gateway ulash (O'z SIM-kartangiz orqali SMS)

Qabulxona ota-onalarga va o'quvchilarga SMS (davomat, to'lov eslatmasi, kirish kodi) yuborishi uchun eski Android telefoningizdan **Traccar SMS Gateway** sifatida foydalanishingiz mumkin:

1. Android telefonga **Traccar SMS Gateway** ilovasini o'rnating (Google Play yoki GitHub Releases) va markaz SIM-kartasini soling.
2. Ilovani oching, **Enable** tugmasini yoqing va ekranda ko'ringan **Local/Public URL** (masalan `http://192.168.1.50:8082` yoki Cloudflare Tunnel URL) hamda **API Token** ni nusxalang.
3. `.env.selfhost` fayliga kiriting:
   ```env
   SMS_PROVIDER=traccar
   TRACCAR_SMS_URL=http://192.168.1.50:8082
   TRACCAR_SMS_TOKEN=sizning_traccar_tokeningiz
   ```
4. Ilovani yangilang:
   ```bash
   docker compose --env-file .env.selfhost up -d app
   ```

> **Eslatma:** Agar server bulutli VPS da bo'lsa, Android telefon bilan xavfsiz bog'lanish uchun **Tailscale** yoki **Cloudflare Tunnel** orqali doimiy ichki manzil ulash tavsiya etiladi.
