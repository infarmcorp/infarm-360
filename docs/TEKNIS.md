# TEKNIS — Infarm 360° Performance Appraisal System

Dokumen teknis untuk developer dan pengelola app: alur kerja, env var, aktivasi, rumus, akses,
migrasi, pengujian, backup. Aturan tetap untuk Claude Code ada di [CLAUDE.md](../CLAUDE.md).
Status & pekerjaan terbuka di [RENCANA.md](RENCANA.md). Riwayat di [CHANGELOG.md](CHANGELOG.md).

## Daftar isi
1. [Alur kerja: branch, staging, migrasi](#1-alur-kerja-branch-staging-migrasi)
2. [Environment variable](#2-environment-variable)
3. [Aktivasi fitur dorman & Mode Maintenance](#3-aktivasi-fitur-dorman--mode-maintenance)
4. [Rumus skor & klasifikasi](#4-rumus-skor--klasifikasi)
5. [Manajemen Akses — model & penegakan](#5-manajemen-akses--model--penegakan)
6. [Daftar migrasi 0001–0080](#6-daftar-migrasi-00010080)
7. [Pengujian](#7-pengujian)
8. [Backup & restore](#8-backup--restore)
9. [PDF panduan in-app](#9-pdf-panduan-in-app)
10. [Skrip operasional](#10-skrip-operasional)

---

## 1. Alur kerja: branch, staging, migrasi

**Kenapa dipisah.** Production berisi data pegawai **nyata**. Pengembangan langsung ke production
berisiko mengubah skema, menjalankan reset ke data nyata, atau menampilkan fitur setengah jadi.

### Branch
- **`main`** = production. Vercel auto-deploy `main` → domain production. **Jangan push langsung ke `main`.**
- **`dev`** = branch kerja. Vercel membuat **Preview deployment** untuk tiap push ke branch non-`main`
  (termasuk `dev` dan turunan seperti `dev/nama-fitur`).
- Alur: kerja di `dev` (atau feature branch dari `dev`) → push → cek URL Preview → **PR `dev` → `main`**
  → review → merge → Vercel deploy production. Selalu lewat PR, walau kecil — PR adalah titik terakhir
  memastikan CI (test + typecheck + build, `.github/workflows/ci.yml`) hijau. `main` dilindungi di GitHub
  (sejak 2026-10-16): wajib PR + status check lulus.
- **Sinkron `main` → `dev`:** setiap PR yang masuk `main` (rilis, fitur dirilis lebih awal, hotfix) langsung disusul
  PR "sinkron main → dev". Satu fitur = satu branch; jangan membuat versi `-main` terpisah.
- Repo `infarmcorp/infarm-360` **publik**. Jangan pernah commit data pegawai, backup mentah, atau `.env*`.

### Dua environment Supabase
| | Production | Dev/Staging |
|---|---|---|
| Project ref | `beajoczjpywozavatzmf` | project terpisah, **akun Supabase berbeda** (free tier: 2 project per akun) |
| Data | nyata | data uji, boleh direset |
| Dipakai oleh | Vercel scope **Production** | `.env.local` developer + Vercel scope **Preview** |
| Migrasi | manual, setelah teruji di dev | tempat pertama menguji migrasi |

**Setup project dev (sekali):** buat project dengan akun kedua → catat `Project URL`, `anon key`,
`service_role key` (Settings → API) dan connection string `SUPABASE_DB_URL` (Settings → Database) →
isi `.env.local` dari template `.env.example` (jangan commit) → terapkan semua migrasi → `npm install && npm run dev`.

### Menerapkan migrasi
Repo **tidak** memakai `supabase db push` secara baku (CLI sempat tak cocok di platform pengembang).
Sumber tunggal: `supabase/migrations/*.sql` (bernomor urut, idempoten).

- **Jalur A (bila Supabase CLI jalan):** `supabase init` → `supabase link --project-ref <dev-ref>` →
  `supabase db push` (cek `supabase db diff` dulu bila ragu).
- **Jalur B (terbukti jalan):**
  ```bash
  npm install --no-save pg
  node scripts/apply-migration.mjs supabase/migrations/0001_init.sql
  # ...lanjutkan berurutan sampai file terbaru...
  npm uninstall --no-save pg
  ```
  Membaca `SUPABASE_DB_URL` dari `.env.local` — pastikan menunjuk ke DB yang dimaksud.
- Cek migrasi mana yang sudah terpasang di sebuah DB: jalankan `scripts/check-migrations.sql` di SQL Editor.

**Menambah migrasi:** buat `supabase/migrations/00XX_nama.sql` (lanjutkan nomor) → terapkan ke dev →
uji → setelah PR di-merge, terapkan **file yang sama** ke production secara manual (tak ada auto-migrate di CI).
Perubahan yang dibuat di dashboard/Studio dev **wajib** dituliskan jadi file `.sql` (pola idempoten:
`drop ... if exists` / `create or replace`) dan dijalankan ulang dari nol di dev sebelum merge — production
harus dibangun dari file yang sama persis.

**Kode vs skema = dua rel.** `git merge` membawa file migrasi, bukan eksekusinya.
```
Di dev: ubah kode + tulis 00XX.sql → jalankan ke DB dev → uji di Preview → PR dev→main
Di main: file 00XX.sql ikut → JALANKAN ke DB production (manual) → Vercel auto-deploy kode
```
- **Aditif** (tambah kolom/tabel/policy): migrasi production **dulu**, baru merge kode.
- **Destruktif** (hapus/rename/ubah tipe): expand-then-contract — kode kompatibel lama+baru → migrasi → bersihkan.
- **Pengecualian tercatat:** 0041 → 0042 harus **deploy kode dulu** baru migrasi (kode lama bergantung
  pada izin yang dicabut). 0045 diterapkan **setelah** 0044. 0011 terpisah dari 0012.
- Dua branch membuat nomor sama → rename salah satu sebelum merge.

### Env var per scope di Vercel
Untuk `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: entri
**Production** = project production; tambahkan entri scope **Preview** = project dev → redeploy `dev` →
verifikasi Preview menampilkan data dev (bukan nama pegawai nyata).

### Checklist sebelum merge `dev` → `main`
- [ ] `npm run build`, `npm test`, `npm run typecheck` hijau.
- [ ] Migrasi baru sudah diuji di dev.
- [ ] Fitur dicoba di URL Preview (bukan hanya localhost).
- [ ] `git status` bebas file `.env*`.
- [ ] Setelah merge: terapkan migrasi ke production, verifikasi cepat (smoke test §7.3).
- [ ] Migrasi berisiko saat pegawai sedang mengisi → nyalakan **Mode Maintenance** dulu (§3.3), verifikasi lewat `/?bypass=<kode>`, matikan.
- [ ] Perbarui [RENCANA.md](RENCANA.md), [CHANGELOG.md](CHANGELOG.md), dan CLAUDE.md bila menyentuh aturan.

---

## 2. Environment variable

Semua di Vercel Dashboard (jangan commit). Hanya `NEXT_PUBLIC_*` yang boleh sampai ke browser.

| Variabel | Sisi | Fungsi |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | publik | URL project Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | publik | anon key (tunduk RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | server | menembus RLS — **jangan pernah** ke client |
| `SUPABASE_DB_URL` | lokal / secret GitHub | connection string untuk `scripts/*` (migrasi, backup). Untuk GitHub Actions pakai **Session pooler** (runner tanpa IPv6) |
| `SMTP_USER` · `SMTP_PASS` · `SMTP_FROM` | server | Gmail SMTP (App Password, butuh 2FA). `SMTP_FROM` opsional, mis. `Infarm 360 <email>` |
| `SMTP_HOST` · `SMTP_PORT` | server, opsional | default `smtp.gmail.com` · `465` |
| `RESEND_API_KEY` · `RESEND_FROM` | server | jalur Resend (butuh domain). Dipakai bila SMTP tak diset |
| `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL` | publik, opsional | override basis tautan "Buka Portal" di email. Prioritas: env ini → `VERCEL_PROJECT_PRODUCTION_URL` → host request |
| `NEXT_PUBLIC_ENABLE_PW_RESET` | publik | `'true'` = tampilkan "Lupa sandi?" (dibakukan saat build → redeploy) |
| `ONBOARDING_GMAIL_ONLY` | server | `'false'` = undangan ke semua domain. Default: hanya `@gmail.com` (alamat lain dilewati **tanpa** mengubah sandi) |
| `EDGE_CONFIG` | server | diisi **otomatis** saat Edge Config di-Connect; tempat saklar `maintenance` |
| `MAINTENANCE_BYPASS_TOKEN` | server, opsional | kode ≥ 16 karakter untuk developer masuk saat maintenance. Kosong/pendek = tak ada yang lolos |
| `CRON_SECRET` | server + secret GitHub | kode rahasia pemanggil `/api/cron/*`. **Wajib** untuk Email Rilis terjadwal (§3.5): nilai sama di Vercel (Production) & secret GitHub. Kosong = semua route cron menolak |
| `TASK_MANAGER_URL` · `TASK_MANAGER_TOKEN` | server, opsional | alamat & kode penerima pengingat penilaian di Infarm Task Manager (§3.7). Kosong = tidak mengirim apa pun. Kode ≥ 32 karakter, berbeda untuk staging dan production |
| `APP_URL` | secret GitHub | alamat production untuk workflow Email Rilis terjadwal (§3.5), tanpa `/` di akhir |
| `VERCEL_ENV` · `VERCEL_PROJECT_PRODUCTION_URL` | otomatis Vercel | `VERCEL_ENV=production` = satu-satunya kondisi maintenance ditegakkan |
| `BACKUP_PASSPHRASE` | secret GitHub | kata sandi enkripsi backup harian (§8.2) |
| `ALLOW_PROD`, `VU`, dll. | skrip uji beban | lihat §7.5 |
| `SEED_DEMO_PASSWORD` | lokal saja | sandi akun contoh untuk `seed.ts` & `ganti-sandi-contoh.ts` (≥ 12 karakter). Jangan dipasang di Vercel |
| `GEMINI_API_KEY` · `ANTHROPIC_API_KEY` | server, **Preview saja, khusus branch `fitur/ringkas-ai`** | "Ringkas otomatis" + halaman Pengaturan AI. Fitur ini dipisah dari `dev` (2026-12-30) dan kodenya hanya ada di branch itu; di `dev` kedua kunci tidak dibaca. Yang tetap di `dev`: `lib/ai/summary-prompt.ts` (penyusun bahan & penyamar nama) karena dipakai Koneksi Claude; aturan penulisan untuk Claude ada di database (`summary_rules`, 0077), bukan kode. Jangan set di scope Production |
| `MCP_ENABLED`, `MCP_CLIENT_IDS` | server | Koneksi Claude (§5.7). Client ID dipisah koma, dari `scripts/mcp-staging.ts daftar` (staging) atau `scripts/mcp-production.ts daftar` (production). Di production nyalakan hanya setelah langkah aktivasi §5.7 |
| `VIOLATION_REPORTER_SECRET` | server (Preview/staging **dan** Production, nilai berbeda per lingkungan boleh) | kunci rahasia penanda pelapor Laporkan Pelanggaran (§5.4, 0062), ≥ 32 karakter acak (mis. `openssl rand -hex 32`). **Jangan pernah diganti** setelah dipakai — laporan lama hilang dari Laporan Saya pelapornya. Kosong → laporan terkirim tanpa penanda, Laporan Saya "belum aktif" |

---

## 3. Aktivasi fitur dorman & Mode Maintenance

### 3.1 Email pengingat & undangan (aktif via Gmail SMTP)
Pengirim = akun Gmail sendiri, limit ~500/hari (cukup ~100 pegawai).
1. Aktifkan 2-Step Verification → https://myaccount.google.com/security
2. Buat App Password (16 karakter) → https://myaccount.google.com/apppasswords
3. Set `SMTP_USER`, `SMTP_PASS`, (opsional) `SMTP_FROM` di Vercel → Redeploy.

**Email Rilis Laporan** (Review & Finalisasi) memakai jalur yang sama: template `lib/email/release-template.ts`,
aksi `app/(app)/admin/laporan/release-email-actions.ts` (HRD Mode Admin; penerima = laporan Final + Folder
Laporan terisi + email akun; per gelombang 20; log `laporan.release_email` dengan `meta.sent_ids`). Gambar
pendamping per periode di bucket `email-assets` (migrasi 0051) disisipkan inline lewat CID. Unggahan lewat
Server Action → `experimental.serverActions.bodySizeLimit = 3mb` di `next.config.ts`.

Kode: `lib/email/mailer.ts` (prioritas SMTP > Resend; dorman bila keduanya kosong). Email selalu
**multipart** (HTML + teks dari `htmlToText`) untuk menurunkan skor spam. Solusi spam permanen: domain
sendiri → verifikasi di Resend (SPF/DKIM/DMARC) → `RESEND_API_KEY` + `RESEND_FROM`. Tanpa domain, Resend
hanya mengirim ke email pemilik akun.

### 3.2 Lupa Sandi via email (dorman)
Aktifkan **hanya bila** Reset Sandi oleh HRD mulai merepotkan. Email reset dikirim **Supabase Auth**
(`resetPasswordForEmail`), **bukan** `lib/email/mailer.ts` — `SMTP_*` di Vercel tak dipakai di sini.
Prasyarat: tiap pegawai punya email asli (sudah, sejak 2026-07-16).
1. **Supabase → Authentication → SMTP Settings:** Custom SMTP Gmail (host `smtp.gmail.com`, port `465`,
   user = alamat Gmail, password = App Password). Tanpa ini Supabase hanya mengirim ke anggota tim project
   dan dibatasi beberapa email per jam.
2. **Supabase → Authentication → URL Configuration:** Site URL = domain produksi; Redirect URL `https://<domain>/auth/callback`.
3. **Vercel** (bukan Supabase): `NEXT_PUBLIC_ENABLE_PW_RESET=true` → **Redeploy**.

Uji: "Lupa sandi?" → email akun uji → buka tautan → set sandi baru → login.
Kode: `app/auth/lupa-sandi`, `app/auth/callback`, `app/auth/perbarui-sandi`.

### 3.3 Mode Maintenance
Saat aktif, **semua** route production me-rewrite ke `/maintenance` (status 503 + `Retry-After`); `/api/*`
dapat 503 JSON. Satu-satunya pengecualian = developer lewat tautan rahasia (HRD pun terkunci). Saklar =
item **`maintenance`** di **Vercel Edge Config** → nyala/mati seketika, **tanpa redeploy**. Dicek paling
awal di `proxy.ts` (`lib/maintenance.ts`), **sebelum menyentuh Supabase**, jadi tetap jalan walau DB mati.
Hanya `VERCEL_ENV=production` — Preview `dev` & lokal tak pernah terkunci (Edge Config dibaca bersama
production & Preview). Edge Config gagal dibaca / belum di-Connect → dianggap **mati**. Bypass: banding
waktu-konstan, cookie httpOnly 12 jam. Diuji `tests/maintenance.test.ts`.

**A. Rilis kode (sekali):** PR `dev` → `main` → merge → tunggu deploy.

**B. Persiapan Edge Config (sekali, setelah A):**
1. Vercel → project → **Storage** → **Create Database** → **Edge Config** → nama mis. `infarm-maintenance` → **Create**.
2. **Connect** ke project (minimal **Production**). Env `EDGE_CONFIG` otomatis ditambahkan.
3. Store → **Items** → isi `{ "maintenance": false, "maintenance_until": "" }` → **Save**.
4. **Settings → Environment Variables** → `MAINTENANCE_BYPASS_TOKEN` (scope Production) = kode acak ≥ 16 karakter. Simpan untuk developer saja.
5. **Redeploy** production sekali. Selanjutnya tak perlu redeploy.

**C. Uji coba pertama (di luar jam pengisian):**
1. Items → `"maintenance": true` → Save.
2. Jendela incognito → domain app harus tampil "Sedang Maintenance" (coba juga `/login`, `/penilaian`).
3. Browser biasa → `https://<domain>/?bypass=<kode>` → app normal (diminta login).
4. URL Preview `dev` → tetap normal.
5. `"maintenance": false` → Save → incognito dimuat ulang → app terbuka.
   Tak sesuai? Cek `EDGE_CONFIG` ada di scope Production, nilai `true` tanpa tanda kutip, Redeploy B.5 sudah.

**D. Saat maintenance:**
1. **Nyalakan:** Items → `"maintenance": true` (opsional `"maintenance_until": "pukul 15.00 WIB"`, tampil
   sebagai "Perkiraan selesai") → Save. ⚠️ Harus boolean `true` **tanpa kutip** — `"true"` (teks) dianggap mati.
2. **Developer masuk:** `https://<domain>/?bypass=<kode>` sekali → cookie 12 jam (tetap harus login).
3. **Matikan:** `"maintenance": false` → Save. Pengguna di `/maintenance` otomatis diarahkan ke `/`.
4. (Opsional) `/?bypass=off` hapus cookie. Kode bocor → ganti `MAINTENANCE_BYPASS_TOKEN` + Redeploy.

### 3.4 Cron potongan keterlambatan (DINONAKTIFKAN)
Route `app/api/cron/late-penalty/route.ts` memanggil `refreshLatePenalties` (hanya memperbarui
`result_360` yang sudah ada, tak menghitung dari nol). `vercel.json` **sengaja tidak ada** sejak 2026-09-29.
Gantinya: potongan diterapkan otomatis saat HRD membuka Flag Kepatuhan / Review & Finalisasi dan sebelum
`computeFinal` (simpan/rilis/finalisasi); cadangan tombol "Terapkan Potongan ke Skor 360°".
**Aktifkan lagi:** buat ulang `vercel.json` berisi cron `late-penalty` + set `CRON_SECRET`.
Catatan: `/api/cron/` kini dikecualikan dari cek sesi (`lib/supabase/middleware.ts`), jadi route ini juga
benar-benar bisa dipanggil penjadwal (dulu akan dibelokkan ke /login).

### 3.5 Email Rilis terjadwal (GitHub Actions, migrasi 0053)
HRD menjadwalkan Email Rilis di dialog langkah ③ (penerima & isi dikunci bersama jadwal; `release_email_schedules`).
Pengirim = route `app/api/cron/release-email/route.ts` → `processDueReleaseSchedules` (`lib/release-schedule.ts`):
klaim atomik `scheduled → sending`, kirim ≤ 25 pegawai per panggilan lewat inti yang sama dengan tombol manual
(`lib/release-delivery.ts`), sisanya panggilan berikutnya; `sending` macet > 15 menit diambil ulang; tiap tahap
dicatat ke `hrd_audit_log` (`laporan.release_email`, `meta.sent_ids`) → tak ada kiriman ganda. Pemicu =
`.github/workflows/release-email-cron.yml` tiap 10 menit (GitHub bisa telat 5–30 menit; paket Vercel Hobby tak
mendukung cron per menit). Route menolak tanpa `Authorization: Bearer $CRON_SECRET` (gagal tertutup).

**Aktivasi (sekali):**
1. Jalankan migrasi **0053** di staging lalu production; cek `scripts/check-migrations.sql`.
2. Buat kode acak ≥ 32 karakter (mis. PowerShell:
   `-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | % {[char]$_})`).
3. Vercel → Settings → Environment Variables → `CRON_SECRET` = kode itu, scope **Production** (dan **Preview**
   bila ingin menguji jadwal di Preview) → **Redeploy**.
4. GitHub → repo → Settings → Secrets and variables → Actions → **New repository secret**: `CRON_SECRET` (kode
   yang sama) dan `APP_URL` (alamat production, tanpa `/` di akhir).
5. Uji: tab **Actions** → **Email Rilis Terjadwal** → **Run workflow** → log berisi `{"ok":true,...}`. `401` =
   kode beda/belum Redeploy; `{"ok":false,"error":"... 0053"}` = migrasi belum dijalankan.

Tanpa langkah 2–4 HRD tetap bisa membuat jadwal, tetapi email tidak terkirim (jadwal tetap "Terjadwal"). Uji di
staging tanpa GitHub: jalankan lokal (`npm run dev`, `.env.local` staging + `CRON_SECRET`), buat jadwal 5 menit
ke depan, lalu panggil `curl -H "Authorization: Bearer <kode>" http://localhost:3000/api/cron/release-email`.

### 3.6 Login Google (masa transisi, migrasi 0073)
Pintu kedua ke akun yang sama; login sandi tidak berubah. **Tanpa env/saklar aplikasi:** `googleLoginReady`
(`lib/auth/google-login.ts`) membaca pengaturan publik Supabase Auth (cache 5 menit), dan tombol tampil hanya bila Google aktif
**dan** pendaftaran akun baru dimatikan. Mematikan = nonaktifkan Google di Supabase.

Alur: `app/login/google-button.tsx` → Google → Supabase → `/auth/google` (`app/auth/google/route.ts`): tukar kode, pastikan pegawai
aktif dan email Google = email akun; gagal = sesi ditutup. Supabase menyambungkan ke akun lama lewat email yang sama, jadi
`employees.id` tetap. Supabase mengenali login berikutnya dari **ID akun Google, bukan email** → saat HRD mengganti email,
`updateEmployee` melepas Gmail lama lewat 0073 (cek di route saja tidak cukup: API Auth bisa dipanggil langsung).
Menyambungkan Claude tetap wajib login **sandi** (`isFreshLogin` hanya menghitung `amr` `password`), dan tombol Google
tidak tampil di alur itu. Diuji `tests/google-login.test.ts`.

**Aktivasi (sekali per lingkungan; staging dulu, urutannya penting):**
1. SQL Editor → jalankan `0073_unlink_google_login.sql`; cek `scripts/check-migrations.sql`.
2. Supabase → Authentication → Sign In / Providers → **matikan "Allow new users to sign up"**. Kelola Pegawai tetap bisa
   menambah akun (service_role). Biarkan **"Allow manual linking" mati**.
3. Google Cloud Console → Google Auth Platform → Clients → Create client → Web application. Authorized redirect URI:
   `https://<ref-project>.supabase.co/auth/v1/callback`. Pakai client berbeda untuk staging dan production.
4. Audience: staging boleh **Testing** (Gmail penguji didaftarkan di Test users); production wajib **In production**, kalau
   tidak pegawai di luar Test users ditolak Google. Tombol Publish butuh Branding lengkap, termasuk
   Privacy policy link = `https://<domain>/privasi` (`app/privasi/page.tsx`).
5. Supabase → Authentication → URL Configuration → Redirect URLs: tambah `https://<domain>/auth/google`
   (staging: alamat Preview `dev`, dan `http://localhost:3000/auth/google` bila perlu).
6. Supabase → Sign In / Providers → **Google** → isi Client ID & secret → Save. Tombol tampil dalam ±5 menit.

**Uji:** Gmail terdaftar masuk ke akunnya · Gmail asing ditolak dan tidak menambah baris di Authentication → Users · pegawai
nonaktif ditolak · login sandi tetap jalan · ganti email pegawai uji → Gmail lama ditolak, Gmail baru bisa.

Siapa yang sudah pernah masuk lewat Google (penentu kapan sandi ditutup):
```sql
select e.name, e.dept, exists (select 1 from auth.identities i where i.user_id = e.id and i.provider = 'google') as sudah_google
from employees e where e.is_active order by sudah_google, e.name;
```

### 3.7 Pengingat penilaian ke Infarm Task Manager
Aplikasi ini mengirim jumlah penilaian tiap penilai ke Infarm Task Manager (database & deploy terpisah), tampil di sana di **Tugas saya ›
Dari Infarm 360**, hanya untuk pemiliknya. Searah: Task Manager tidak bisa membaca atau mengubah apa pun di sini. Tanpa migrasi.

Dua pemicu: (1) **langsung** (`notifyTaskManager`, `lib/task-manager-notify.ts`, berjalan sesudah jawaban aksi) saat periode
diaktifkan/diakhiri, 360° atau form dibuka/ditutup, deadline diubah, pemetaan/ajuan/keabsahan penilaian berubah, email atau status aktif pegawai
berubah, dan setiap penilaian terkirim; dicoba sekali.
(2) **jadwal tiap jam** sebagai cadangan: pegawai yang baru terdaftar di Task Manager dan kiriman yang gagal.

Alur jadwal: `.github/workflows/task-manager-cron.yml` (menit 17, GitHub bisa telat) → `app/api/cron/task-manager/route.ts` (`Bearer $CRON_SECRET`) →
`lib/task-manager.ts` → Edge Function `terima-infarm360` di Supabase Task Manager. Isi kiriman hanya email, jumlah, jumlah yang sudah terkirim, tanda selesai, periode,
deadline (tanggal WIB), dan alamat halaman Penilaian. Yang dihitung = Wajib + ajuan disetujui (sama dengan potongan keterlambatan). Kiriman =
keadaan lengkap, jadi **gagal membaca = tidak mengirim**. Form ditutup / tanpa 360° = daftar kosong, pengingatnya hilang. Diuji `tests/task-manager.test.ts`.

**Aktivasi (sekali per lingkungan; kode staging dan production berbeda):**
1. Pasang penerimanya dulu (penerima versi lama menolak kiriman yang membawa jumlah terkirim): `docs/PANDUAN-INFARM-360.md` di repo Task Manager (secret `INFARM360_TOKEN`, ≥ 32 karakter).
2. Vercel → Environment Variables → `TASK_MANAGER_URL` = `https://<ref-task-manager>.supabase.co/functions/v1/terima-infarm360` dan
   `TASK_MANAGER_TOKEN` = kode yang sama → Redeploy. `CRON_SECRET` & secret GitHub memakai yang sudah ada (§3.5).
3. Uji: tab **Actions** → **Kirim Tugas ke Task Manager** → **Run workflow** → `{"ok":true,"sent":…,"saved":…}` (`saved` = yang terdaftar di Task
   Manager). `skipped` = langkah 2 belum terpasang. Jadwal hanya berjalan dari branch `main`; di staging panggil route-nya manual.

Mematikan: hapus `TASK_MANAGER_URL` dan `TASK_MANAGER_TOKEN` → Redeploy.

### 3.8 Administrator Sistem (migrasi 0078)
Akun developer/pengelola aplikasi, terpisah dari HRD Admin pegawai supaya Log Aktivitas menunjukkan siapa yang mengubah (pemilik 2027-01-02).
Baris `employees` biasa (kolom pelaku di database menunjuk ke sana) dengan `is_hrd_admin`, `is_external`, dan `hrd_sections = {aplikasi}`.
- **Izin** (`isAppAdmin`, `lib/auth/roles.ts`): semua bagian HRD; Review & Finalisasi hanya lihat lewat baris `page_grants` (`review`, semua pegawai,
  tanpa edit). Satu-satunya yang melihat dan mengatur tab Koneksi Claude di Manajemen Akses. Selalu Mode Admin (`/auth/mode-admin`).
- **Tidak tampil**: eksternal sudah dikecualikan di kebanyakan halaman; sisanya `withoutAppAdmin`. Pembacaan daftar pegawai baru yang tak menyaring
  digagalkan `tests/app-admin.test.ts`. Namanya tetap tampil sebagai pelaku di log.
- **Login** hanya Google: tanpa sandi, tak ada di dropdown, HRD tak bisa menyetel sandinya, undangan massal melewatinya. Lupa Sandi tetap bisa
  mengirim link ke Gmail-nya sendiri (diproses Supabase), jadi pengamannya = verifikasi 2 langkah di Gmail itu.

**Urutan pasang per lingkungan (staging dulu):** (1) Google aktif (§3.6) → (2) jalankan `0078_app_admin.sql` → (3)
`npx tsx scripts/buat-admin-aplikasi.ts --env <berkas env> --email <gmail>` (production: tambah `--production`) → (4) deploy kode. Kode terpasang
tanpa akun ini = tak ada yang bisa mengubah saklar Claude. Gmail dibobol: jalankan skrip yang sama dengan `--nonaktif`.

---

## 4. Rumus skor & klasifikasi

Sumber kebenaran: `lib/scoring.ts`, `lib/score360.ts`, `lib/late.ts`, `lib/trend.ts` (terkunci, diuji).
Bagian ini hanya menjabarkan. **Ubah ambang di kode → sinkronkan tabel ini + tes.** HRD hanya mengubah
*input* (KPI, bobot %, 360° aktif/nonaktif, potongan); cara blend & ambang ada di kode.

### 4.1 KPI
- `kpiAvgOf` = rerata bulan **terisi** (presisi penuh; bulatkan hanya di akhir). Bulan kosong tidak
  dihitung; **0 = nilai sungguhan**.
- **Trend KPI** (`trendOf`, input 3 bulan pertama `period_months` terurut, null = belum diisi):
  0 bulan terisi → `empty` · 1 → `unread` ("Belum terbaca") · 2 → `stable` (selisih ≤ 2) / `up` / `down`
  · 3 → `stable` (tiap selisih ≤ 2) / `up` / `down` / `volatile` (Fluktuatif hanya di sini).
  `unread` **hanya label fluktuasi** di kolom Trend KPI (pemilik 2026-11-10): pegawainya tetap dihitung di
  rerata/distribusi/ranking/heatmap KPI, Skor Akhir, 4-Box, kategori, dan ekspor — di semua halaman. Jangan
  pakai `trend === 'unread'` sebagai penyaring populasi.

### 4.2 Skor 360°
- Rating 1–5 per indikator → skala 0–100. **Self selalu dikecualikan** (dan Self Assessment nonaktif sejak Q3 2026).
- `weightedScore360` + `schemeFor`/`effectiveModel` — **jangan** menyuapkan model DB langsung.
  - **4 kelas** (Atasan/Peer/Cross/Bawahan): bobot % HRD, dinormalisasi ke kelas yang ada.
  - **2 kelas** (Atasan/Internal; Internal = rerata semua skor Peer+Cross+Bawahan): periode Q1–Q2 pakai bobot tersimpan.
  - **2 kelas otomatis (BR-10)** untuk periode mulai ≥ `AUTO_WEIGHT_FROM` (2026-07-01): dari jumlah penilai
    Internal **per orang** yang mengirim → Atasan + ≥ 2 Internal = **40/60** · Atasan + 1 Internal = **60/40**
    · satu sisi saja = **100%**. Contoh: Atasan 80, Peer 85, Cross 90 → 0,4×80 + 0,6×87,5 = **84,5**.
  - **Bobot khusus per pegawai** (`employee_weight_overrides`) berlaku apa adanya di semua perhitungan
    per pegawai. Agregat aspek org/divisi tetap skema periode.
  - Total bobot (tanpa Self) **wajib 100** (server, UI, dan invarian DB).
- `round2` → 2 desimal (`result_360.score` = `numeric(5,2)`).
- **Tak ada penilaian terkirim yang bisa dihitung** pada periode ber-360° → `NO_SCORE_LABEL` "No Score" (BR-09), bukan 0.
- Hanya `assessments.status='submitted'` yang dihitung (`invalidated` = arsip, tak pernah masuk skor).

### 4.3 Potongan keterlambatan menilai
`result_360.score` = `score_raw` − `late_penalty` (min 0). `latePenaltyOf`: flat **−3 sekali per periode**
bila penilai punya ≥ 1 kewajiban **belum selesai saat deadline** (terkirim sesudah deadline **atau** tak pernah
dikirim). Kewajiban = pemetaan **Wajib** + **AJUAN** (Opsional hasil `relation_correction_requests`
kind='add' approved), Ajuan hanya periode ≥ `AJUAN_PENALTY_FROM` (2026-07-01).
Tidak dihitung: Opsional biasa, Ad-Hoc lama, Paksa Selesai (`forced_by_hrd`), pemetaan dibuat sesudah
deadline, penilaian `invalidated`. Penilai tanpa Skor 360° sendiri → potongan gugur. HRD bisa menetapkan nilai
(`late_penalty_waivers.points`; 0 = dikecualikan; alasan ≥ 3 karakter).
`first_submitted_at` & `forced_by_hrd` diisi **trigger DB** (`assessments_stamp_submit`) — jangan tulis dari app.
Tepat waktu/terlambat (`progressStatusOf`, BR-07): Belum Mulai · Sedang Diisi · Selesai – Tepat Waktu ·
Selesai – Terlambat (+ "Dibatalkan – Tidak Valid"); Paksa Selesai & periode tanpa deadline = tepat waktu.

### 4.4 Skor Akhir — `finalScoreOf(kpi, s360, has360)`
| Kondisi | Skor Akhir |
|---|---|
| KPI & 360° ada (360° aktif) | `KPI × 0,5 + 360° × 0,5` |
| KPI ada, 360° nonaktif/kosong | `KPI` |
| KPI kosong, 360° ada (mis. Direksi) | `360°` |
| keduanya kosong | `null` |

Dibulatkan 2 desimal (`roundScore`, juga untuk tampilan via `fmt2` — bukan `toFixed`). Tidak ada pengurang
lain (Punishment manual dihapus). **Angka tampil** = `displayedFinalOf`: laporan final → `final_reports.final_score`
tersimpan; selain itu angka hidup. Selisih hanya ditampilkan di Review & Finalisasi (`hasScoreDrift`, ≥ 0.01).
Mode Dashboard "semua kuartal" = rerata Skor Akhir **per kuartal**.

### 4.5 Klasifikasi talenta
Input dikunci ke **satu kuartal** lewat filter periode Dashboard (KPI, 360°, Skor Akhir dari periode yang sama); klasifikasi atas nilai **terbulat**.

**4-Box — `playerClassOf(kpi, s360)`** (KPI × 360° langsung, ambang 80, **bukan** Skor Akhir, **tanpa D**):

| Kelas | Syarat |
|---|---|
| `null` | KPI **dan** 360° kosong |
| `A` | KPI ≥ 80 **dan** 360° ≥ 80 |
| `B_CULTURE` | KPI < 80 **dan** 360° ≥ 80 |
| `B_KPI` | KPI ≥ 80 **dan** 360° < 80 |
| `C` | keduanya < 80 |
| `HRD_REVIEW` (BR-11) | tepat **satu** sumbu kosong |

Kuartal tanpa 360° (`has_360=false`, pemanggil mengirim s360 `null`) → semua pegawai ber-KPI = **HRD Review**.

**9-Box — `talentBoxOf`, `kpiBandOf`, `s360BandOf`** (rumus tetap ada & diuji; **tidak ditampilkan** di dashboard).
Batas atas inklusif ke pita lebih tinggi. Butuh KPI & 360° keduanya ada.

| Band | KPI | 360° |
|---|---|---|
| hi | ≥ 90 | ≥ 80 |
| mid | 80 – 89,99 | 70 – 79,99 |
| lo | < 80 | < 70 |

| KPI ↓ \ 360° → | hi | mid | lo |
|---|---|---|---|
| hi | Star Talent | High Performer | Expert / Lone Wolf |
| mid | High Potential | Core Contributor | Needs Align |
| lo | Rough Diamond | Inconsistent Player | Underperformer |

**Kategori kinerja** (`perfCategoryOf`, juga palet diskrit dashboard): ≥ 90 Melampaui Ekspektasi (biru) ·
80–89,99 Memenuhi (hijau) · 70–79,99 Perlu Peningkatan (kuning) · < 70 Di Bawah (merah).
**Standar KPI** per periode (`periods.kpi_standard`, default 80) hanya untuk kartu "KPI Di Atas Standar" — bukan ambang rumus.
Kandidat suksesi = Skor Akhir ≥ 90.

---

## 5. Manajemen Akses — model & penegakan

Konsol `/admin/akses` (gate `isFullHrd` — HRD tak-terbatas saja). Prinsip: **augment, bukan replace** —
akses bawaan peran tetap; grant hanya menambah atau mencabut. Katalog **tetap** (bukan page-builder).

### 5.1 Lapisan izin
| Lapisan | Data | Sifat |
|---|---|---|
| Izin HRD Admin | `employees.is_hrd_admin` → `is_hrd()` = `role='hrd' OR is_hrd_admin` | penuh; hanya divisi HRD (`isHrdDept`: dept diawali "HRD"); pencabutan boleh untuk siapa pun |
| Batas rekan HRD ("Atur Akses") | `employees.hrd_sections text[]` (NULL = penuh), helper `canSection`, katalog `HRD_SECTIONS` | menu + **tulis** ditegakkan DB `hrd_can(bagian)` & Server Action; **baca** tetap `is_hrd()` penuh. Tak bisa ke akun sendiri |
| Koordinator | `employees.is_coordinator` + `coordinator_team_members` | grant non-RLS; baca/tulis via `service_role` berlingkup tim; anggota tim **wajib sedivisi** (`setCoordinatorTeam`). Bidang Koordinator `employees.coordinator_area` (0065) = keterangan saja, tulis `setCoordinatorArea` (HRD penuh) |
| Grant halaman berlingkup | `page_grants` | 1 grant = orang + halaman + lingkup + izin |

**Urutan atasan (pemilik 2026-12-24, 0075):** Pegawai → Koordinator → SPV → Manager → Direksi; tingkat yang tidak ada/nonaktif dilewati.
Tanpa tabel baru: `spv_team_members.spv_id` = atasan langsung apa pun perannya. Penentu tunggal `resolveSupervisor` + `loadTeamGraph`:
`ids` = penanggung jawab, `viewerIds` = hanya baca. Jangkauan Manager & Direksi untuk KPI/ACC/laporan = `lib/team-reach.ts`
(`managerReach`, `direksiReach`, `kpiHandled`), dibaca service_role. RLS `is_my_member` **tidak** diperluas ke manager.
- Nilai `'manager'` jangan dipakai di filter kueri (ditolak database sebelum 0075) → saring di JS (`belowManager`).
- Atasan manager hanya Direksi (`managerBossError`), manager tak boleh menjadi koordinator atau anggota tim koordinator.
- HRD Mode SPV tetap mencakup pegawai sedivisinya (kecuali Manager), jadi di divisi HRD persetujuannya bisa tumpang tindih dengan
  Manager/Direksi: siapa pun yang lebih dulu menyetujui, sah.

Mengubah izin (HRD Admin, bagian HRD, Koordinator + tim) & akun HRD/Direksi (ubah, nonaktifkan, reset sandi)
hanya HRD berakses penuh; tak ada yang bisa mengubah izin dirinya sendiri (trigger `employees_guard_privileges`).

**Penulis penilaian 360° (0079, pemilik 2027-01-02):** rating, komentar, dan esai hanya ditulis penilainya, dengan syarat yang sama untuk semua peran
termasuk HRD (`assessment_writable`: periode aktif, form terbuka, pemetaan aktif). Atas penilaian orang lain HRD hanya bisa **membaca** dan **Paksa Selesai**
(`forceComplete`, bagian Progress; belum ada/draf → terkirim, isi tak disentuh, ditolak untuk penilaiannya sendiri). Hapus draf dan batalkan/pulihkan validitas tetap
lewat service_role. Ditegakkan kebijakan RLS **dan** trigger (`assessments_guard_owner`, `ais_guard_row`, `aqa_guard_row`) — jalur tulis baru
wajib lewat Server Action, bukan pengecualian `hrd_can` di trigger.

### 5.0 Cek sesi per request (hemat Log Ingestion Supabase, 2026-11-05)
Kuota Log Ingestion organisasi habis oleh `GET /auth/v1/user` dari server. Diukur di staging (alur sama, akun HRD
Mode SPV): 105 → 17 panggilan. Pembagian tugas sekarang:
- **Proxy** (`lib/supabase/middleware.ts`) = gerbang redirect + refresh sesi: `auth.getClaims()` (verifikasi tanda tangan
  JWT lokal dengan JWKS ES256, cache ±10 menit; HS256/tanpa `kid` → otomatis jatuh ke `getUser()`), tolak bila tak ada
  `sub`. `setAll` meneruskan header anti-cache dari `@supabase/ssr`. Tak menangkap sesi yang dicabut sebelum token
  kedaluwarsa (≤ 1 jam) — karena itu:
- **Tiap halaman & Server Action tetap `auth.getUser()`** (terverifikasi ke server Auth) sebelum membaca data. Jangan
  ganti ke `getClaims`/`getSession` di sana. Layout + page dalam satu render otomatis digabung oleh memoisasi fetch Next
  (terukur: 1 panggilan per render) — `cache()` tak menambah hemat.
- **`<Link prefetch={false}>`** di menu sidebar, Tugas, tab halaman (`pillCls`), daftar target `/penilaian`, dan nama di
  `team-table.tsx`: tiap prefetch melewati proxy (dulu = 1 panggilan Auth; menu sidebar sendiri ±80% panggilan).
- `/api/version` publik (cocok persis, `isPublicPath`, diuji `tests/session-public-paths.test.ts`) — isinya hanya SHA
  commit. ActionGuard memberi jeda ≥ 60 detik antar-cek.
- Auto-simpan draf 360° tetap `revalidatePath` (sengaja): tanpa itu tombol Back browser menampilkan progres lama.

### 5.2 `page_grants`
- Kolom: `employee_id`, `section`, `scope` (lama, = `scopes[0]`, tetap ditulis sinkron), `scopes text[]`,
  `can_edit`, `can_finalize`, unique(employee_id, section).
- Katalog `GRANTABLE_PAGES` (`lib/auth/roles.ts`): `monitor`, `review`, Dashboard Organisasi, Struktur
  Organisasi, Progress 360, Flag Kepatuhan, Monitoring & Audit KPI. Jenis (`GRANTABLE_PAGE_KIND`):
  `pemantauan` (selalu Lihat; `can_edit` dinormalkan false) · `administrator` (saat ini hanya `review`).
- **Lingkup** (multi, digabung OR, `employeeInScopes(scopes, ownDept, ownId, emp, teamIds)`):
  `all` · `own_division` · `other_divisions` · `self` · `coordinator_team` (fail-closed tanpa `teamIds`;
  helper divisi `deptScopeFilter`/`allowedDeptsFor(Multi)`/`isDeptInScope` → `op:'none'` untuk self/team).
  Pola: ambil semua pegawai lalu saring di JS (~100 pegawai); query berat hanya untuk id yang lolos.
- **Izin 3 tingkat** (halaman administrator): Lihat = (edit false) · Meringkas = (edit true, finalize false)
  · Finalisasi = (edit true, finalize true). Backfill: `can_finalize = can_edit` untuk baris lama.
- **Grant per peran** (`setPageGrantForRole`) = materialisasi ke anggota **saat ini** (pegawai baru tak
  otomatis); konfirmasi saat memberi izin edit/finalisasi ke peran luas. Kartu "Pegawai Baru"
  (`joined_on` ≤ 30 hari & `access_reviewed_at` null, `markAccessReviewed`).
- **Peninjau Lintas Divisi** = grant `review` + lingkup `other_divisions` + Meringkas (`is_cross_reviewer`
  & `/peninjau` dipensiunkan; kolom dibiarkan vestigial).

### 5.3 Pola penegakan wajib (tiap halaman yang di-grant)
1. Gate **sadar-mode**: `isHrdFull = canSection(page) && hrdMode==='admin'`.
2. Jalur grant membaca via **`service_role`** berlingkup (`grantedScope`/`grantedAccess`/`deptScopeFilter`/
   `applyDeptScope`, diuji `tests/page-scope.test.ts`) — pemegang non-HRD ditolak RLS.
3. `?dept=` tak boleh menembus lingkup (`resolveDept` fallback aman; filter Divisi menyaring **di dalam** lingkup).
4. Tulis non-HRD ditegakkan server: `resolveReportWriteActor` (`admin/laporan/actions.ts`) cek
   `can_edit`/`can_finalize` + lingkup, tulis via `service_role`. Meringkas → `saveAspectSummaries`/
   `saveQualSummaries`; Finalisasi → + `saveOrFinalizeReport(true)`, `releaseToSpv`, kembalikan ke draf,
   `bulkFinalizeAccepted`. Pemegang grant tak bisa mengubah/memfinalisasi **laporannya sendiri**.
5. Untuk pemegang `is_hrd()` pembatasan izin = **tampilan**; gembok nyata hanya untuk non-HRD.
6. Progress 360 & Flag Kepatuhan untuk non-HRD: hanya **jumlah**; nama target dibuang di server.
7. Data sensitif (laporan/dashboard/ekspor/raw 360°) tidak boleh hanya disembunyikan di menu — wajib
   penyaringan server/RLS. Konfigurasi (pertanyaan/bobot/periode/pemetaan) cukup `canSection`.

### 5.4 Laporkan Pelanggaran (0054 + 0058 + 0061 + 0062 + 0074; dulu Catatan di Luar Pemetaan) — anonimitas & akses
- **Tabel** `outside_mapping_notes` = `id` (uuid acak) · `period_id` · `target_id` · `aspect_id` (hanya laporan
  sebelum 0061) · `category` (nama aspek budaya, 0061; kosong bila Lainnya) · `is_other` · `incident_date` · `body` · `note` · `reporter_ref` (0062) · `status` · `hrd_response` · `responded_at`.
  **Tanpa** id/email/nama penulis dan **tanpa** waktu kirim; `incident_date` = tanggal **kejadian** isian pelapor. Check `char_length(btrim(body))`
  20–2000, `note` ≤ 1000, `category` 1–100, kategori = tepat salah satu (`is_other` tanpa aspek/nama, **atau** aspek/nama), `incident_date` wajib untuk baris
  baru (`NOT VALID` → baris sebelum 0058 tetap sah tanpa tanggal); trigger `trg_outside_note_aspect_in_period` (aspek
  wajib milik periode; dilewati bila Lainnya); FK aspek `NO ACTION`, periode & target `cascade`. RLS aktif **tanpa
  policy** + `revoke all` dari `anon`/`authenticated` → hanya `service_role`. Nama tabel sengaja tidak diganti.
- **Anonim tersembunyi + tindak lanjut (0062, pemilik 2026-11-16; risiko diterima):** `reporter_ref` = HMAC-SHA256
  (`VIOLATION_REPORTER_SECRET`, `violation-reporter:<id>`) hex 64 (`lib/violation-ref.ts`; kunci kosong/< 32 karakter →
  null, laporan tetap terkirim tanpa penanda). Hanya dipakai server: tulis di `submitOutsideNote`, baca di tab **Laporan
  Saya** (`/lapor-pelanggaran?tab=saya`, `loadMyViolationReports` via service_role, filter penanda milik pengguna login).
  `loadViolationReports` (atasan/Direksi) tak pernah memilih kolom ini. Pemegang akses DB + kunci rahasia secara
  teori bisa mencocokkan penanda ke pegawai → kunci hanya di env server, **jangan diganti** (laporan lama lepas dari
  pelapornya). Kode laporan per laporan ditolak (merepotkan). Tindak lanjut: `status` received/in_progress/done
  (check) + `hrd_response` ≤ 2000 (nama kolom dipertahankan; kini diisi atasan/Direksi) + `responded_at`;
  `setViolationFollowUp` (`admin/pelanggaran/actions.ts`): Zod → `violationPageAllowed` → `violationAccessFor` = `handle` →
  `saveViolationFollowUp` (kolom tindak lanjut saja, service_role) → log `violation.followUp` lewat `logAuditAsService` (tanpa isi
  tanggapan/nama terlapor). Laporan sebelum 0062 tanpa penanda → tak tampil di Laporan Saya. Kolom 0062 belum ada → kirim tanpa penanda, Laporan Saya kosong, simpan tindak lanjut "belum aktif".
- **Lepas dari 360° (0061, pemilik 2026-11-16):** gerbang = periode aktif + saklar `periods.violation_open` (HRD,
  Kelola Periode → ⋯ → Buka/Tutup Laporkan Pelanggaran, `toggleViolationOpen`: Zod, `canSection('periode')`, buka hanya
  periode aktif, dicatat `period.toggleViolation` — log saklar saja). Bawaan kolom = tutup; saat kolom dibuat, periode
  aktif yang formulirnya terbuka ikut dibuka. Halaman pegawai sendiri `/lapor-pelanggaran` (Menu Utama, mode base,
  disembunyikan untuk eksternal). Kategori = **nama** aspek dari periode terbaru yang punya aspek
  (`loadViolationCategories`; aspek sama antarperiode, hanya indikatornya berganti), divalidasi `matchCategory`,
  disimpan sebagai teks → laporan baru tak terikat FK aspek. Kolom 0061 belum ada → gerbang lama (`has_360` +
  `form_open`, `loadViolationPeriod`) dan insert cara lama (aspek periode aktif bernama sama).
- **Tulis** `submitOutsideNote(target, kategori, tanggal, isi, catatan)` (`lapor-pelanggaran/actions.ts`): Zod
  (tanggal ISO valid & tidak setelah hari ini WIB, kategori = nama aspek atau `other`) → login → periode aktif +
  saklar terbuka (status 360°, formulir & tenggat tidak dicek) → pengirim bukan eksternal → target bukan diri/
  eksternal/nonaktif (Direksi **boleh**, pemilik 2026-12-24; rekan di `mappings` pelapor **boleh**, pemetaan tak dibaca — pemilik 2026-11-16) → kategori
  cocok dengan daftar (dilewati bila Lainnya) → insert service_role. Kolom 0058 belum ada → pesan "sedang diperbarui"
  (tidak menyimpan tanpa tanggal). Identitas
  pengirim **hanya** untuk validasi: tak ditulis ke tabel, `hrd_audit_log`, `console`, pesan error, atau notifikasi.
- **Baca & tindak lanjut (0074, pemilik 2026-12-24 — menggantikan HRD Mode Admin):** aturan tunggal di `lib/violation-access.ts`,
  satu-satunya pemanggil `loadViolationReports`. Penanggung jawab = `resolveSupervisor` (tim terkini): koordinator (SPV-nya `view`)
  → SPV / HRD Mode SPV (manager-nya `view`) → Manager untuk SPV/pemimpin tim & staf tanpa SPV → Direksi untuk manager, pegawai tanpa atasan aktif, atau atasan yang tak bisa membuka
  halamannya (`canLead`). Direksi membaca semua (`handle` hanya bila ia penanggung jawab). Terlapor tak melihat laporannya, kecuali Direksi (tak ada
  atasannya: dibaca & ditindaklanjuti sendiri; formulir memberi tahu pelapor saat Direksi dipilih).
  HRD Mode Admin ditolak di halaman & aksi. `for_leader=false` (sebelum 0074; pelapor dijanjikan "hanya HRD") → hanya
  Direksi. Halaman `admin/pelanggaran` memakai `loadVisibleViolations` (disaring di server), urut `sortViolations`; menu Supervisor,
  Koordinator, Direksi. Ekspor lembar "Laporan Pelanggaran" dicabut. Kolom 0074 belum ada → laporan dianggap lama (Direksi saja).
- **Isolasi** (diuji `tests/outside-notes.test.ts`): hanya dua file yang menyebut tabelnya; `loadViolationReports`
  hanya dipanggil `lib/violation-access.ts` (diuji `tests/violation-access.test.ts`) → skor 360°, Skor Akhir, Progress 360, Kepatuhan,
  potongan telat, tugas, laporan pegawai, `final_reports`/`final_report_history` tak terpengaruh.
- **Belum dibangun (keputusan pemilik 2026-11-10):** kode laporan + Cek Status untuk pelapor. Laporan yang masuk
  tanpa kode tidak pernah bisa dihubungkan kembali ke pelapornya.
  `clone-anon-to-staging` mengosongkan tabel di staging dan **tidak** menyalinnya dari production. Backup harian
  ikut mencakupnya (terenkripsi).
- **Sisa risiko (diterima, tanpa pengaman tambahan):** log permintaan Vercel/Supabase mencatat waktu & sesi pengirim;
  pihak berakses infrastruktur secara teori bisa mencocokkan waktu kirim. Isi catatan sendiri bisa mengungkap
  penulis — pegawai diingatkan di modal.

### 5.6 PDF Pegawai (0063) — format Laporan Performance Appraisal
- PDF dibuat **di server** dengan `@react-pdf/renderer` (`lib/pdf/pa-report.tsx`), bukan jendela cetak browser — agar
  kotak isian AcroForm bisa diketik, font Inter tertanam utuh (cetak Chrome dengan font web membuat huruf "i" rusak di
  Acrobat), dan kepala/kaki/margin persis `make_pdf.py` paket HRD (margin 16 mm, kepala berjalan mulai hlm 2, kaki +
  "Halaman x dari y", strip hijau tepi kiri). Font & logo di `lib/pdf/fonts|assets` (disertakan ke fungsi lewat
  `outputFileTracingIncludes` di `next.config.ts`).
- Laporan Hasil Saya: tombol Unduh PDF = route unduh dengan `allowSelf` — pegawai atas laporannya SENDIRI yang `finalized`
  (baca via service_role; raw & L3 tak masuk PDF). Halaman kontrol `pdf-pegawai` tetap HRD Mode Admin saja.
- Route `GET /laporan/[employeeId]/pdf-pegawai/unduh` (`?period=`, `?inline=1` untuk pratinjau) + halaman kontrol
  `/laporan/[employeeId]/pdf-pegawai`. Gerbang `loadPaPdf` (`lib/pdf/pa-load.ts`): `canSection(laporan)` + `hrd_mode=admin`.
  Hanya skor, `aspectSummaries`, `qualSummaries`, `pdfNotes` yang masuk ke dokumen — **tanpa** raw dan tanpa L3.
- Mode (Prompt PA v2.0): Direksi = "ringkasan" (Skor Akhir = 360°, hanya bagian 1–4); tanpa KPI = "KPI menyusul" (KPI &
  Skor Akhir "—"); selain itu normal. Kalimat "Skor 360 = rata-rata lima aspek (− potongan)" & baris "Rata-rata 360°"
  hanya bila rata-rata aspek − potongan = Skor 360° tersimpan (`aspectMean`), selain itu kalimat umum.
- Potong halaman: blok bermakna `wrap={false}`, judul bagian `minPresenceAhead`. Ukuran huruf Kekuatan/Perlu
  Dikembangkan 8,5 → 7,9 dipilih dengan render uji halaman 1 (seperti `fits_page1` make_pdf.py).
- Isian `final_reports.content.pdfNotes` (`Kesimpulan`, `Masukan Lain dari Penilai`) lewat `savePdfNotes` — helper bersama
  `saveContentRecord`. Pengaturan per periode `periods.pa_pdf` = `{reportDate, rows[1..8]{aksi,target,tenggat,pendamping,selesai}}`
  lewat `savePaPdfSettings`; kosong → `defaultPaPdfSettings` dari `end_date`.
- Bahan PDF dirakit `paInputFor` (tanpa gerbang; pemanggil menegakkan akses), periode lewat `loadPaPeriods`.

### 5.5 Rencana Pengembangan (0055–0056) — alur & akses
- **Tabel** `development_plans` (unik per `employee_id` + `source_period_id`; status `draft` → `waiting_supervisor` →
  `waiting_hrd` → `agreed`, cabang `revision`; 4 komentar atasan; persetujuan pegawai/atasan/HRD = id + nama + waktu)
  dan `development_plan_items` (prioritas berurutan). `periods.dev_plan_closed_at` (tutup rencana periode) &
  `dev_plan_due` (batas disepakati, **informasi saja** — keterlambatan tak dicatat).
- **Melekat ke periode LAPORAN**: terbuka bila `final_reports` pegawai di periode itu `finalized` dan
  `dev_plan_closed_at` kosong (`planWindow`, `lib/dev-plan-server.ts`). Periode aktif / terkunci tak berpengaruh.
  Judul = kuartal sesudahnya (`planTitle`: laporan Q3 → "Rencana Pengembangan Q4").
- **Atasan** (`resolveSupervisor`, `lib/dev-plan.ts`): Direksi → tanpa atasan (tanpa alur, label "Tersimpan") · Manager → Direksi · SPV /
  pemimpin tim `spv_team_members` → manager-nya, tanpa manager → Direksi · anggota `coordinator_team_members` → koordinator (SPV-nya
  `viewerIds`, lihat saja) · anggota `spv_team_members` → SPV (termasuk HRD Mode SPV; manager `viewerIds`) · tanpa koordinator & SPV aktif → manager · semua SPV-nya nonaktif tanpa manager → `caretaker` (Direksi atau HRD posisi di luar Mode Admin; `lib/orphan-team.ts`) · lainnya → Direksi. Dihitung ulang
  saat dibuka. Tak ada yang bertindak atas rencananya sendiri sebagai atasan.
- **Tulis** hanya `app/(app)/pengembangan/actions.ts` (Zod + service_role; tabel tanpa policy tulis): `saveMyPlan`
  (isi hanya di draft/revision; sisip baru dulu lalu hapus lama), `submitMyPlan` (= persetujuan pegawai; semua
  prioritas lengkap), `decideAsSupervisor` (Setujui butuh Konfirmasi Kinerja & Dukungan; Minta Perbaikan butuh alasan
  & membatalkan persetujuan), `withdrawMyPlan` (Tarik Kembali, pemilik, hanya `waiting_supervisor`), `approveAsHrd` (`canHrdSign` = **posisi**
  `role='hrd'` + Mode Admin + bagian `pengembangan`; boleh atas rencana sendiri setelah atasan — keputusan pemilik).
  **Tidak ada Buka Kembali**: setelah atasan menyetujui, rencana tak bisa dikembalikan siapa pun. **Pemisahan mode**
  (`inAdminView`): pemegang izin HRD di Mode Admin ditolak untuk aksi pemilik (simpan/kirim/tarik/tanggapan) dan
  bukan atasan SPV/Koordinator (`canActAsSupervisor`); `/pengembangan` di Mode Admin dialihkan ke Pantauan, rencana
  sendiri dibuka hanya-baca di `/pengembangan/[id]`. `setPlanWindow` (`canHrdManage` = bagian
  `pengembangan` + Mode Admin). Ganti status bersyarat status lama. Semua tercatat di Log Aktivitas (kategori
  `pengembangan`, `logAuditAsService`).
- **Baca**: RLS `dp_read`/`dpi_read`/`dps_read` = pemilik, `is_hrd()`, `dev_plan_direksi_reads(owner)` (0059: Direksi
  hanya rencana SPV / pemimpin tim `spv_team_members`, bukan Direksi — sama dengan `resolveSupervisor` kind `direksi`);
  atasan & SPV-pengamat via service_role setelah `canViewPlan`. Halaman: `/pengembangan` (Rencana Saya / Tim Saya),
  `/pengembangan/[employeeId]`, `/admin/pengembangan` (pantauan HRD saja; Direksi dicabut 2026-11-11 — `canViewPlan`
  Direksi = rencana sendiri + yang ia atasi). RLS Direksi tak boleh lebih longgar dari app (rencana `caretaker` dibaca lewat service_role, tak ada di RLS). Tugas & Notifikasi: `devPlanTodos` (`lib/todos/compute.ts`).
- **Tahap 2 (0056) — catatan sesi** `development_plan_sessions` (`kind` `one_on_one` | `hrd_monthly`, tanggal, catatan,
  `overall_status`, `item_progress` jsonb divalidasi Zod, `employee_note`). Hanya untuk rencana `agreed` & bukan Direksi
  (`sessionsOpen`), selama periode terbuka. 1-on-1 dicatat atasan (`canRecordSession` = `canActAsSupervisor`, termasuk
  HRD cadangan); tinjauan bulanan = `canHrdManage`. Ubah/hapus hanya pencatatnya (`canEditSession`); tanggapan hanya
  pemilik (`saveSessionResponse`). **Hanya mencatat** — tak ada hitungan/penanda terlambat (keputusan pemilik). Pantauan
  menampilkan jumlah + tanggal terakhir per jenis. RLS `dps_read` mengikuti rencana; tulis hanya service_role.
- **Pengaman DB (0057)**: `saveMyPlan` memanggil `dev_plan_replace_items` (atomik, `FOR UPDATE` → Kirim dari tab lain
  menunggu; tanpa isi setengah-tersimpan); trigger menolak perubahan prioritas di luar Draf/Perlu Perbaikan dan perubahan
  kolom `periods.dev_plan_*` dari pengguna mana pun (hanya server). Cadangan tanpa 0057: sisip baru lalu hapus lama.
- **Tahap 3 — ekspor** `exportDevPlans` (Ekspor Dataset, gerbang `ekspor` + **Mode Admin**): Rencana (per prioritas) · Komentar &
  Persetujuan · Sesi & Tinjauan. **Bernama**; filter = periode laporan asal.
- Tidak menyentuh skor, `final_reports`, kunci laporan Final. Diuji `tests/dev-plan.test.ts`, `tests/dev-plan-actions.test.ts`,
  `tests/ekspor-dev-plans.test.ts`.

### 5.7 Koneksi Claude / MCP
Alur: Claude → `/api/mcp` (401 + `WWW-Authenticate`) → `/.well-known/oauth-protected-resource` → OAuth Server Supabase →
`/oauth/consent` (login aplikasi, Izinkan/Tolak) → token → alat. Rencana lengkap: Notion "Rencana Koneksi Claude (MCP)".
- **Gerbang** `mcpEnabled` (`lib/mcp/config.ts`): `MCP_ENABLED` + `MCP_CLIENT_IDS`. Mati = 404. Production boleh sejak 2026-12-30 (uji coba di website live);
  pembatasnya blokir per pegawai (0076), bukan kode.
- **`authenticateMcp`**: tanda tangan JWT → `client_id` dikenal → `getUser(token)` (menangkap akses diputus) → pegawai aktif, bukan eksternal, **tidak diblokir**
  (`mcpEligibility`; halaman persetujuan memakai cek yang sama). Sejak 2026-12-29 (pemilik) semua pegawai aktif internal boleh tanpa diberi akses:
  tidak ada baris `mcp_access` = boleh, hanya baca. Baris ada untuk izin Tulis dan blokir (`blocked_at`/`blocked_by`, 0076; blokir mematikan izin Tulis).
- **Satu konektor, alat per hak akses** (`reachOf`, `lib/mcp/access.ts`; dibaca ulang tiap permintaan). Mode Admin/SPV hanya ada di browser, jadi HRD
  mendapat keduanya. Alat yang tidak berhak tidak didaftarkan sama sekali:
  - *Semua orang* (`server.ts`, `data.ts`; argumen hanya `kuartal`, hanya laporan Final, tanpa raw): `akun_tersambung` (nama, peran, akses dari
    token — website dan Claude bisa memegang akun berbeda), `daftar_kuartal`, `hasil_kuartal`,
    `bandingkan_kuartal` (≤ 4 kuartal), `rencana_pengembangan` (membawa `tanyakan_sebelum_membuat_draf`), `link_pdf` (tetap butuh login), `tugas_saya`
    (HRD posisi: tugas Mode SPV + `tugas_hrd_admin`).
  - *Atasan: SPV, HRD posisi, koordinator, Manager, Direksi* — hanya membaca + memberi saran (pemilik 2026-12-29; `lead-data.ts`):
    `persetujuan_laporan` (lingkup `setSpvAcc`, periode aktif: menunggu / sudah disetujui / belum dirilis), `kemajuan_penilaian_tim` (jumlah
    penilaian 360° wajib tiap anggota sebagai penilai, dibatalkan gugur, tanpa siapa yang dinilai), `kpi_belum_diisi` di dalam `tugas_saya`
    (lingkup `assertKpiScope`, bulan periode aktif s.d. bulan berjalan WIB), `laporan_pelanggaran` (bila `violationPageAllowed(row, 'spv')`; HRD dibaca
    seperti Mode SPV; via `loadVisibleViolations`, tanpa pelapor & waktu kirim, `untrusted`). Direksi: `status_laporan_perusahaan` (jumlah status
    laporan per divisi; tanpa kuartal = periode aktif + `kuartal_sebelumnya` dan `catatan_dua_kuartal` agar Claude menyebut keduanya) dan `dashboard_organisasi`. Jawaban menautkan halaman website; tak ada alat yang menyetujui, mengisi KPI, atau menindaklanjuti.
  - *Semua orang* juga mendapat `status_laporan_saya_periode_aktif` (status saja, tanpa angka) dan `laporan_pelanggaran_yang_saya_kirim` di
    `tugas_saya` (Laporan Saya via `reporterRef` dari id token — sengaja di dalam `tugas_saya` agar `mcp_usage` tak menandai pelapor).
  - *SPV, HRD posisi, koordinator, Manager, Direksi* (`team-server.ts`, `team-data.ts`): `dashboard_tim` dan `tren_tim` (lingkup Monitor Kinerja;
    `tren_tim` membawa KPI per bulan 12 bulan terakhir),
    `laporan_pegawai` (lingkup & gerbang rilis loader `lib/report.ts`, L3 dibuang; **tanpa** komentar/esai mentah — `RAW_HRD_ONLY`),
    `rencana_pegawai` (`canViewPlan`, dengan `menunggu_persetujuan_anda`). Direksi: jangkauan `direksiReach`, `laporan_pegawai` semua pegawai lewat
    `loadReportForDireksiReview` + `withoutRaw`.
  - *Pemegang izin HRD* (`hrd-server.ts`, `hrd-data.ts`) per bagian: Dashboard → `dashboard_organisasi`; Progress → `progress_360`; Laporan →
    `laporan_pegawai` semua pegawai/kuartal/status, `daftar_belum_diringkas`, `aturan_ringkasan` (isi `summary_rules` + versi & pengubah, kapan saja, hanya baca; petunjuk server memuat daftar syarat meringkas), `bahan_ringkasan` (periode aktif & belum Final; aturan penulisan dari
    `summary_rules` 0077 lewat `loadSummaryRules`: satu dokumen dari unggahan Word/.md HRD penuh di `/admin/aturan-ringkasan`, dikirim utuh + `cara_memakai_aturan` per jenis —
    **tanpa cadangan di kode**: kosong/tabel belum ada = ditolak dengan link; petunjuk server untuk HRD bagian Laporan mewajibkan Claude memanggil `bahan_ringkasan` setiap kali menulis ringkasan dan menulis persis menurut `aturan_penulisan`, dan `simpan_usulan_ringkasan` wajib membawa `versi_aturan` = versi `summary_rules` saat ini — beda versi/aturan kosong = ditolak tanpa menulis; versi tercatat di Log Aktivitas `meta.rules_version`; `bahan_ringkasan` & `simpan_usulan_ringkasan` juga memeriksa penilaian untuk pegawai itu (pemetaan aktif, kecuali diri sendiri & `invalidated`, belum `submitted`; pemilik 2026-12-31): Wajib (non-Ad-Hoc) belum masuk = ditolak; hanya Opsional/Ad-Hoc yang belum = ditolak sampai dipanggil dengan `lanjut_tanpa_opsional: true` setelah pengguna setuju (dicatat `meta.optional_pending`). Hanya jumlah, tanpa nama penilai; `daftar_belum_diringkas` memberi `siap_diringkas` + jumlah wajib/opsional yang belum masuk) dan `status_laporan_perusahaan` (link Review & Finalisasi); Rencana → `rencana_pegawai` semua pegawai; Kepatuhan → `kepatuhan_penilaian`
    (`loadLateSummaries`, jumlah per penilai, tanpa target & tanpa alasan pengecualian, tidak menerapkan potongan tertunda); Pegawai/Struktur/Pemetaan →
    `periksa_data_pegawai` (`loadTeamGraph`: tanpa atasan, pemimpin tim tanpa manager, `caretaker`, atasan nonaktif yang masih punya anggota, anggota
    koordinator beda divisi, tanpa penilai / tanpa tugas menilai di periode aktif). Semua hanya baca (pemilik 2026-12-30).
  - *Dua kapasitas*: HRD jabatan (dan SPV/Manager/koordinator ber-izin HRD) mendapat alat tim + alat HRD sekaligus. Petunjuk server mewajibkan
    menyebut kapasitas ("Sebagai supervisor divisi …" / "Sebagai HRD Admin") dan bertanya "Tim Anda atau seluruh perusahaan?" bila dua arti.
  - Belum ada alat: bagian HRD Periode, Pertanyaan, Bobot, Suksesi, Ekspor, Audit, Akses; pemegang grant halaman; catatan sesi 1-on-1.
- **Komentar mentah lewat Claude hanya HRD bagian Laporan** (pemilik 2026-12-22): server tidak bisa membedakan akun Claude pribadi dari akun
  kantor, jadi aturannya per peran. SPV, koordinator, Manager, Direksi, dan HRD posisi tanpa bagian Laporan mendapat skor + ringkasan HRD + `rating_per_indikator`
  (`indicatorRatings`, rerata tanpa Self; `null` bila penilai < `MIN_RATERS_PER_INDICATOR` = 3 agar penilai tak mudah ditebak; pemilik 2026-12-29) saja (website
  tetap seperti biasa). HRD bagian Laporan mendapat komentar anonim (tersamar, L3 tetap dibuang).
- **Nama sebagai argumen:** `findPerson` mencocokkan di dalam daftar yang boleh dilihat; di luar lingkup = pesan yang sama dengan nama yang tidak ada.
- **Tulisan orang lain** (audit MCP 2026-12-22): alat yang membawa komentar, esai, ringkasan, rencana, atau catatan orang lain
  (`hasil_kuartal`, `rencana_pengembangan`, `laporan_pegawai`, `rencana_pegawai`, `bahan_ringkasan`) memanggil `answer(..., { untrusted: true })`:
  jawabannya diawali kunci `PERINGATAN` (`UNTRUSTED_NOTE`, `lib/mcp/answer.ts`). Alat baru sejenis wajib ikut. Komentar & esai di
  `laporan_pegawai`/`bahan_ringkasan` lewat `nameMasker` (`lib/mcp/mask.ts`): semua pegawai yang dikenal (nama lengkap, tiap kata ≥ 3 huruf,
  panggilan) → `[nama]`, pegawai yang dinilai → `[pegawai]`; sengaja kelebihan menyamarkan. Urutan komentar per indikator & jawaban esai =
  `anonymousOrder`/abjad di `loadReport` (rating tertinggi, lalu abjad), bukan urutan penilai — berlaku juga di website.
- **Gagal baca ≠ kosong:** `loadReport` (`must`), `loadPlan`/`loadSessions`/`finalizedPeriods` (`READ_FAILED`) melempar; `planWindow` menolak.
  `getTodos(..., { strict: true })` (dipakai `tugas_saya`) melempar bila satu bagian gagal; tanpa `strict` (menu samping) tiap bagian tetap
  best-effort sendiri-sendiri. `savePlanDraft` tidak lagi meneruskan pesan database (kode galat ke log `[dev-plan]`).
- **Ukuran jawaban & kuartal bawaan** (`lib/mcp/paging.ts`, temuan 15 & 18): daftar pegawai `dashboard_tim`, `dashboard_organisasi`,
  `daftar_belum_diringkas` per `PAGE_SIZE` (40) dengan `jumlah_seluruh`/`halaman`/`halaman_berikutnya`; rerata & sebaran tetap dari semua baris.
  `dashboard_organisasi` punya `ringkas` (tanpa daftar pegawai & aspek per divisi). Kuartal bawaan sengaja berbeda (alat "saya" = Final terbaru,
  tim/HRD = periode aktif seperti website); bila kuartal tidak disebut, jawaban membawa `catatan_kuartal` (`withQuarterNote`).
- **Peta waktu** (`timeMap`, `lib/mcp/data.ts`, pemilik 2026-12-30): `akun_tersambung` membawa `peta_waktu` = periode aktif (bulan KPI berjalan,
  form/deadline 360°), laporan Final terbaru pemanggil, dan rencana yang bisa diisi (`dari_laporan` → `dijalankan_di`). Petunjuk server: lihat peta
  waktu sebelum menafsirkan "kuartal ini/lalu"; tanya dengan pilihan konkret hanya bila dua arti memberi jawaban berbeda; selalu sebut nama
  kuartal. Uji manual di staging (pertanyaan sengaja ambigu): "hasilku kuartal ini gimana?", "rencanaku kuartal ini sudah disetujui?",
  "KPI bulan lalu siapa yang belum?", "bandingkan kuartal ini dengan kuartal lalu", "tim saya kuartal lalu bagaimana?".
  Koordinator tiap anggota ikut di `dashboard_tim` (`kelompok_koordinator`), `kpi_belum_diisi.diisi_koordinator`, `disetujui_koordinator`.
- **Pesan isian salah** (`lib/mcp/messages.ts` `toolErrorText`): galat bawaan SDK/Zod (Inggris) diterjemahkan lewat `createToolError` server;
  pesan Zod yang kita tulis sendiri diteruskan. Naik versi SDK = jalankan tes `mcp-guards`.
- **Log developer:** galat selain `McpUserError` → `console.error('[mcp] alat gagal', { tool, galat: errorKind(e) })` (ID & email dibuang);
  gagal mencatat `mcp_usage` juga dicatat. Pesan untuk pengguna tidak dicatat (bisa memuat nama).
- **Teks jawaban yang diuji eval** (`evals/`, data rekaan): `batas_rencana_disepakati` + `arti_batas` (bukan `batas_pengisian`),
  `kuartal_yang_bisa_diisi`, `tenggat_rencana_pengembangan` di `tugas_saya`, tanda `catatan: 'sementara, baru KPI'` (`isProvisional`) di
  `dashboard_tim`/`tren_tim`, `noFinalReason` membedakan "belum Final" dari "tidak ada data". Ubah nama kolom = jalankan ulang eval.
- **Izin Tulis** (`mcp_access.can_write`, 0069): dipilih pegawai di halaman persetujuan atau Akun Saya, bawaan mati, dibaca ulang tiap
  permintaan. Supabase melewati halaman persetujuan bila sudah pernah disetujui, karena itu ada saklar di Akun Saya. **Direksi tidak pernah**
  (`canWriteRole`; rencana Direksi tanpa tahap persetujuan — audit temuan 17): `canWrite` dipaksa mati dan saklarnya ditolak. Membuka
  `simpan_usulan_ringkasan` (HRD bagian Laporan) dan `simpan_usulan_rencana`.
- **Usulan rencana** `plan_proposals` (0071, `lib/plan-proposals.ts`, pemilik 2026-12-22): `simpan_usulan_rencana` (`proposePlan`) memeriksa
  tenggat, `planWindow`, dan status yang bisa diubah, lalu hanya menulis usulan (satu per pegawai per periode laporan). Rencananya baru berubah
  saat **pemiliknya** menekan Pakai Usulan di Rencana Saya (`applyPlanProposal` → `savePlanDraft`, jalur yang sama dengan Simpan Draf) atau
  dibuang (`discardPlanProposal`). Ketiganya masuk Log Aktivitas (`devplan.claude_*`). Kartu usulan hanya dimuat bila `mcpEnabled`.
- **Usulan ringkasan** `summary_proposals` (`lib/summary-proposals.ts`): tampil di `AspectSummaryEditor` (prop `proposal`, HRD Mode Admin). Pakai = simpan
  lewat aksi ringkasan biasa dulu, baru `dropSummaryProposal`. Jangan menulis `final_reports` dari MCP. Menyimpan wajib **kode pegawai persis**
  (bukan nama), balasannya menyebut nama, dan usulan HRD lain untuk bagian yang sama hanya diganti dengan `ganti_usulan_orang_lain` (temuan 16).
- **Pengaman pintu** (`lib/mcp/guard.ts`, dipanggil route SETELAH `authenticateMcp`; identitas tetap hanya di `auth.ts`):
  saklar darurat `mcp_settings.enabled` (0071; tabel/baris tidak ada = menyala, galat lain = 503), batas
  `MCP_CALLS_PER_MINUTE` (30) panggilan alat per orang per menit dari `mcp_usage` (gagal hitung = 503, lewat = 429 + `Retry-After`),
  kiriman bertumpuk (array JSON-RPC) = 400, kiriman > `MCP_MAX_BODY` (256 KB) = 413, tiap alat dibatasi `MCP_TOOL_TIMEOUT_MS` (25 detik,
  `McpTimeoutError`, dicatat ke log) dan route `maxDuration = 30`. Saklar diubah **Administrator Sistem** di Manajemen Akses → Koneksi Claude (§3.8)
  (`setClaudeSwitch`, Log Akses `access.claude_switch`).
- **Layar:** kartu Koneksi Claude di Akun Saya (semua pegawai aktif kecuali yang diblokir; Putuskan akses = `revokeGrant`, hanya untuk akun yang sedang login;
  "Terakhir dipakai Claude" dari `mcp_usage` sesudah `granted_at` (`usedSince`), bila belum ada = peringatan bahwa Claude mungkin memakai akun
  lain). Menyambungkan **wajib login ulang** (pemilik 2026-12-22, `lib/mcp/fresh-login.ts`): halaman persetujuan & `decideConsent`
  (setuju) menolak bila login sandi atau Google (`password`/`oauth`) terakhir di klaim `amr` > 10 menit — dicek sebelum `readConsent` sehingga persetujuan lama pun tak lolos.
  Halaman persetujuan **tidak** membaca permintaan (`getAuthorizationDetails` mengunci permintaan ke akun pembaca pertama, sehingga Ganti akun
  sesudahnya = "Permintaan Tidak Berlaku"); permintaan dibaca & divalidasi di `decideConsent` saat tombol ditekan.
  Halaman persetujuan punya "Bukan Anda? Ganti akun" (POST `/auth/signout` dengan `next` lewat `safeNext`) dan tab Koneksi Claude di
  Manajemen Akses (Administrator Sistem; semua pegawai aktif dengan saringan peran/divisi/status, blokir/buka blokir `setClaudeBlock` — tidak bisa
  memblokir diri sendiri, saklar darurat, daftar "Data pegawai yang dibuka lewat Claude"). Blokir berlaku pada panggilan berikutnya.
- **Rencana website induk** (pemilik 2026-12-29, belum dikerjakan): satu konektor MCP untuk semua aplikasi Infarm; pegawai menautkan Infarm 360
  dari website induk (login sandi/Google + halaman persetujuan tetap tampil). Setelah siap: daftarkan client OAuth-nya di `MCP_CLIENT_IDS` dan
  tutup sambungan langsung dari Claude.
- **Log Aktivitas sambungan sendiri** (`lib/mcp/audit.ts` `logClaudeChange`, temuan 14 — bukan Server Action): menyambungkan, memutus, dan
  nyala/mati izin Tulis (`access.claude_connect|disconnect|write_on|write_off`, ikut Log Akses).
- **Keluar** (`app/auth/signout`) memakai `scope: 'local'`; bawaan `global` ikut mematikan sambungan Claude dan perangkat lain.
- **Catatan pemakaian** `mcp_usage`: siapa, alat, waktu, berhasil/tidak, dan `subject_id` = pegawai lain yang dibuka (0071, pemilik
  2026-12-22; alat memanggil `note(id)` dari `answerFor` begitu orangnya ditemukan, juga bila alatnya lalu gagal). Tanpa pertanyaan & isi
  jawaban. Kolom belum ada → dicatat tanpa itu. Baris > 90 hari dibuang setiap kali alat dipakai.
- **Token = JWT pengguna biasa**, scope OAuth tidak membatasi REST API. Pagar: kebijakan RESTRICTIVE `no_oauth_token` di semua tabel
  (0067; tabel baru wajib ikut) dan proxy menolak klaim `client_id` yang dipasang sebagai cookie.
- **Client didaftarkan sendiri** (publik + PKCE); pendaftaran otomatis (DCR) tetap **mati**. Alamat balik hanya milik Claude.
- **Aktivasi di staging:** (1) jalankan 0067–0072; (2) Authentication → URL Configuration: Site URL = alamat Preview; (3) Authentication →
  OAuth Server: nyalakan, Authorization Path `/oauth/consent`, DCR mati; (4) `npx tsx scripts/mcp-staging.ts uji`;
  (5) `npx tsx scripts/mcp-staging.ts daftar`, isi env di Vercel scope Preview, redeploy; (6) di Claude: konektor custom
  `<alamat Preview>/api/mcp` + client ID. Preview harus bisa dibuka tanpa login Vercel (Deployment Protection), karena server
  Claude yang menghubunginya.
- **Aktivasi di production (uji coba lewat blokir, pemilik 2026-12-30), urutannya penting:** (1) `scripts/mcp-production-cek.sql` bagian A — tabel
  ber-RLS mati harus kosong; (2) jalankan 0067, lalu 0068–0072 dan 0076; bagian B harus OK semua; (3) PR `dev` → `main` (konektor masih mati: `MCP_ENABLED`
  belum diisi); (4) Authentication → OAuth Server: nyalakan, Authorization Path `/oauth/consent`, DCR mati; **Site URL = domain production** (Authentication → URL Configuration; production sempat masih `http://localhost:3000` — Supabase
  mengarahkan ke Site URL + `/oauth/consent`, jadi localhost membuat sambungan gagal. Lupa Sandi & Google mengirim alamat baliknya sendiri, jadi tak terpengaruh);
  (5) `npx tsx scripts/mcp-production.ts cek --env <file> --ya` harus Semua LULUS (akun & client uji dihapus sendiri); (6) `scripts/mcp-production-blokir.sql`
  dengan kode peserta — semua pegawai aktif lain diblokir; (7) `... daftar --env <file>`, isi `MCP_ENABLED` + `MCP_CLIENT_IDS` di Vercel scope Production,
  redeploy; (8) konektor custom `<domain>/api/mcp` + client ID. Peserta berikutnya dibuka di Manajemen Akses → Koneksi Claude (Pilih semua hasil
  filter → Buka blokir). Pegawai baru tidak otomatis diblokir. Mematikan: saklar darurat (langsung) → hapus `MCP_ENABLED` + redeploy → matikan OAuth Server.

---

### 5.8 Simpan tanpa saling menimpa (0080)
- **Ringkasan laporan** (`content.aspectSummaries` / `qualSummaries` / `pdfNotes`): satu-satunya penulis = `mergeReportContent` (`lib/report-content.ts`).
  Klien mengirim **hanya isian yang berubah** sebagai `{ base, value }` (`base` = isi yang terakhir dilihat). Di database baris laporan dikunci, tiap isian
  dibandingkan: isi tersimpan = `base` → ditulis (kosong = dihapus); sudah lain → tidak ditulis dan dikembalikan di `conflicts`. Dipakai simpan otomatis,
  Pakai usulan Claude, dan Impor Ringkasan. Keadaan editor = fungsi murni di `lib/summary-merge.ts`. **Jangan** menulis `content` dengan baca-lalu-timpa.
- **Atasan & tim koordinator**: `lib/team-write.ts`. Kegagalan apa pun = susunan lama utuh dan aksi membalas gagal; penghapusan yang ditolak RLS tanpa galat juga dianggap gagal.

---

## 6. Daftar migrasi 0001–0080

Status penerapan per DB → `scripts/check-migrations.sql`.

| No | Isi |
|---|---|
| 0001 | skema awal (tabel) |
| 0002 | RLS per peran |
| 0003 | `compliance_penalties` (Punishment kepatuhan) — **dorman** sejak fitur dihapus (0 baris di prod) |
| 0004 | sifat Wajib/Opsional pada `mappings` |
| 0005 | `hrd_audit_log` (append-only) |
| 0006 | `indicators.description` / `rating_guide` |
| 0007 | 10 indeks FK |
| 0008 | `is_spv()` + SPV tulis KPI diri sendiri |
| 0009 | SPV baca laporan diri (termasuk draf) |
| 0010 | `periods.kpi_standard` (pelaporan) |
| 0011 | enum `report_status` + `in_review` (terapkan terpisah dari 0012) |
| 0012 | cabut `is_my_member` dari `asmt/ais/aqa_read` (tutup L3 ke SPV) |
| 0013 | `is_hrd_admin` + `is_hrd()` |
| 0014 | `relation_correction_requests.reviewed_at` (deteksi skor basi) |
| 0015 | `mappings.is_adhoc` |
| 0016 | `employees.is_external` |
| 0017 | `periods.form_open` |
| 0018 | `employees.is_cross_reviewer` (kini vestigial) |
| 0019 | `kpi_audit.action` (`set`/`delete`) |
| 0020 | `employees.joined_on` / `left_on` |
| 0021 | `employees.is_coordinator` + `coordinator_team_members` |
| 0022 | `assessment_indicator_scores.rating` → numeric(3,2) |
| 0023 | `employees.hrd_sections` |
| 0024 | tabel `page_grants` + RLS self-read |
| 0025 | `page_grants.can_edit` |
| 0026 | `rating` → numeric(8,6) (backfill Looker Q1) |
| 0027 | lingkup `self` |
| 0028 | `page_grants.scopes text[]` (multi-lingkup) |
| 0029 | lingkup `coordinator_team` |
| 0030 | `employees.access_reviewed_at` |
| 0031 | `employee_weight_overrides` |
| 0032 | `page_grants.can_finalize` (izin 3 tingkat) |
| 0033 | migrasi data: pensiun `is_cross_reviewer` → grant Review Meringkas |
| 0034 | `employees.nickname` |
| 0035 | `periods.mapping_published` (fase tinjau pemetaan) |
| 0036 | `periods.assessment_deadline`, `assessments.first_submitted_at`/`forced_by_hrd` + trigger, `result_360.score_raw`/`late_penalty`, `late_penalty_waivers` |
| 0037 · 0038 · 0039 | Exposure Check + N/A (0037), alasan exposure (0038), alasan N/A (0039) — fitur **dicabut**, kolom dorman |
| 0040 | `indicators.rating_key_points` (BARS) |
| 0041 | pengetatan RLS: `asmt_write` wajib pemetaan aktif; trigger `assessments_keep_submitted`, `final_reports_guard_non_hrd`; `kpi_write` hanya bulan periode aktif; cabut cabang target di raw read |
| 0042 | anonimitas: raw read & `map_read`/`corr_read` hanya HRD (+ penilai); cabut `kpi_write`/`kpiaudit_insert` → fungsi atomik `kpi_save_with_audit`/`kpi_delete_with_audit` (service_role; kode punya fallback) |
| 0043 | `late_penalty_waivers.points` |
| 0044 | Exposure Check dicabut total (trigger `trg_assessments_block_exposure`) |
| 0045 | tutup celah server: `assessments_guard_submit`, `assessment_writable`, validasi permohonan, `hrd_can(bagian)`, `employees_guard_privileges`, log ACC via trigger, invarian bobot = 100 & Self, dll. ("maks. satu periode aktif" sengaja **tidak** jadi constraint) |
| 0046 | `assessment_status` + `invalidated` (+ `invalidated_at/by`, `invalid_reason`), trigger `assessments_guard_invalidation` |
| 0047 | `assessment_locked_after_deadline` + trigger `assessments_guard_deadline_lock` |
| 0048 | fungsi `period_activate` & `period_delete` (Aktifkan/Hapus Periode dalam satu transaksi; service_role saja; app jatuh ke cara lama bila belum diterapkan) |
| 0049 | trigger `trg_final_reports_block_self_acc` (tolak menyalakan ACC atas laporan milik pengguna yang login) |
| 0050 | tabel `employee_report_folders` (Folder Laporan Drive per pegawai — **dipensiunkan 2026-11-17**: tak dibaca/ditulis app lagi, data dibiarkan; baca `is_hrd()`, tulis `hrd_can('pegawai')`; pegawai membaca miliknya via service_role di Laporan Hasil Saya hanya bila punya laporan Final; app menampilkan "belum aktif"/"PDF belum tersedia" bila tabel belum ada) |
| 0051 | bucket Storage `email-assets` (publik baca, 2 MB, JPG/PNG/WebP) untuk gambar Email Rilis Laporan per periode (`release/<period_id>/<kunci>.<ext>`); tulis/hapus hanya Server Action via service_role; tanpa bucket, dialog menampilkan "penyimpanan gambar belum aktif" dan email terkirim tanpa gambar |
| 0052 | tabel `final_report_history` + trigger `trg_final_reports_history` (after insert/update `final_reports`): catat tiap perubahan `spv_acc`/`status`/`final_score` (lama→baru, waktu, `auth.uid()`; NULL untuk service_role → app melengkapi dari `hrd_audit_log` ±15 detik, `lib/report-history.ts`); baca `is_hrd()`, tanpa policy tulis (append-only); snapshot awal saat migrasi. Dipakai panel Riwayat Laporan & tooltip ACC; tanpa tabel → panel "belum aktif" |
| 0053 | tabel `release_email_schedules` (jadwal Email Rilis: `send_at`, `content`, `recipient_ids` terkunci, `status` scheduled/sending/done/cancelled, hasil `sent_ids`/`skipped`/`failed`); unik satu jadwal aktif per periode; baca `is_hrd()`, tulis hanya service_role (Server Action & route cron, §3.5). Tanpa tabel → pilihan Jadwalkan "belum aktif", kirim manual tak terpengaruh |
| 0054 | tabel `outside_mapping_notes` (Catatan di Luar Pemetaan → Laporkan Pelanggaran sejak 0058): tanpa kolom penulis & waktu kirim; check isi 20–2000; trigger `trg_outside_note_aspect_in_period`; RLS tanpa policy + `revoke all` anon/authenticated (hanya service_role). Rincian §5.4. Tanpa tabel → kirim "belum aktif", laporan tampil tanpa catatan |
| 0055 | Rencana Pengembangan: tabel `development_plans` + `development_plan_items`, kolom `periods.dev_plan_closed_at`/`dev_plan_due`; RLS baca pemilik/`is_hrd()`/`is_direksi()`, tulis hanya service_role. Rincian §5.5. Tanpa tabel → halaman "belum aktif" |
| 0056 | Rencana Pengembangan Tahap 2: tabel `development_plan_sessions` (sesi 1-on-1 & tinjauan bulanan HRD, kemajuan per prioritas, tanggapan pegawai); RLS baca mengikuti rencana, tulis hanya service_role. Rincian §5.5. Tanpa tabel → panel sesi tak tampil |
| 0057 | Pengaman Rencana Pengembangan: trigger `trg_periods_guard_dev_plan_cols` (kolom `dev_plan_*` hanya diubah server — tutup celah `periods_write`), trigger `trg_dev_plan_items_guard` (prioritas hanya berubah saat `draft`/`revision`, Direksi bebas; berlaku juga untuk service_role), fungsi `dev_plan_replace_items` (ganti prioritas atomik, kunci baris rencana; service_role; kode punya cadangan `rpcMissing`) |
| 0058 | Laporkan Pelanggaran (perluasan 0054): kolom `incident_date` (tanggal kejadian, wajib untuk baris baru lewat check `NOT VALID`), `is_other` (kategori Lainnya → `aspect_id` boleh kosong, check tepat salah satu), `note` (≤ 1000); trigger aspek dilewati bila Lainnya. Tanpa kolom penulis/waktu kirim. Tanpa migrasi: kirim laporan "sedang diperbarui", halaman HRD membaca kolom lama. Rincian §5.4 |
| 0059 | Rencana Pengembangan — baca Direksi dibatasi: fungsi `dev_plan_direksi_reads(owner)` (security definer; Direksi + pemilik rencana posisi SPV atau pemimpin tim, bukan Direksi) menggantikan `is_direksi()` di `dp_read`/`dpi_read`/`dps_read`. Aplikasi baca via service_role → tanpa cadangan kode. Rincian §5.5 |
| 0060 | **Eksperimen dev** — tabel `ai_settings` (satu baris `id=1`): model (id dari daftar Google, divalidasi saat simpan), harga per 1 juta token, kurs, prompt aspek & kualitatif, `version`, pengubah terakhir. RLS tanpa policy (service_role saja). Dipakai halaman Pengaturan AI & "Ringkas otomatis"; tanpa tabel → model belum bisa dipilih, Ringkas otomatis menolak. Cukup di staging; production saat fitur dirilis |
| 0061 | Laporkan Pelanggaran lepas dari 360°: kolom `periods.violation_open` (saklar per periode, bawaan tutup; saat kolom dibuat periode aktif yang formulirnya terbuka ikut dibuka) + kolom `outside_mapping_notes.category` (nama aspek budaya, check 1–100) + check kategori diperbarui (Lainnya tanpa aspek/nama, atau aspek/nama). Tanpa kolom → gerbang & kategori cara lama. **Staging lalu production** sebelum dirilis |
| 0062 | Laporkan Pelanggaran: tindak lanjut HRD + Laporan Saya — kolom `outside_mapping_notes.reporter_ref` (HMAC hex 64, check format, index parsial), `status` (received/in_progress/done, bawaan received), `hrd_response` (≤ 2000), `responded_at`. Butuh env `VIOLATION_REPORTER_SECRET`. Tanpa kolom → kirim tanpa penanda, tindak lanjut "belum aktif". **Staging lalu production** sebelum dirilis |
| 0063 | PDF Pegawai: kolom `periods.pa_pdf` (jsonb `{reportDate, tenggat[4]}`) — tanggal laporan & tenggat tindak lanjut per periode. Ditulis hanya `savePaPdfSettings` (HRD Mode Admin, service_role). Tanpa kolom → bawaan dari `end_date` (`lib/pa-pdf.ts`), simpan "belum aktif". **Staging lalu production** |
| 0064 | **Eksperimen dev** — kolom `ai_settings.rules_prompt` (aturan umum Prompt PA v2.0, ditempel di depan semua prompt via `composePrompt`) & `notes_prompt` (Kesimpulan + Masukan Lain, `kind: notes`). Null = bawaan `lib/ai/summary-prompt.ts`. Tanpa kolom → `promptsReady=false`, keduanya bawaan & read-only. Cukup di staging; production saat fitur dirilis |
| 0065 | Bidang Koordinator: kolom `employees.coordinator_area` (teks 1–60, null = tanpa bidang) — keterangan di Manajemen Akses (§5). Ditulis hanya `setCoordinatorArea` (HRD penuh). Tanpa kolom → bidang "belum aktif". **Staging lalu production** |
| 0066 | Pengetatan audit 2026-12-07: baca `employees`/`periods`/pertanyaan/bobot wajib login **dan** pegawai aktif (`is_active_user()`; dulu `using (true)` terbuka tanpa login); fungsi wewenang (`is_hrd`, `hrd_can`, `is_full_hrd`, `is_direksi`, `is_spv`, `is_my_member`) menolak akun nonaktif; Skor 360° sendiri terbaca setelah laporan Final; usulan suksesi yang sudah diputuskan terkunci |
| 0067 | Kebijakan RESTRICTIVE `no_oauth_token` di semua tabel: token OAuth (klaim `client_id`, koneksi Claude) tak bisa membaca/menulis database langsung. Sesi login & service_role tak terpengaruh. Jalankan ulang setelah membuat tabel baru |
| 0068 | Koneksi Claude: `mcp_access` (siapa yang boleh) + `mcp_usage` (catatan pemakaian tanpa isi). Hanya service_role, sudah berpagar `no_oauth_token`. Tanpa tabel → alat menjawab 503, tab HRD "belum aktif". **Staging; production sebelum fitur dirilis** |
| 0069 | Koneksi Claude: kolom `mcp_access.can_write` (izin Tulis, bawaan mati). Tanpa kolom → hanya baca. **Staging; production sebelum fitur dirilis** |
| 0070 | Koneksi Claude: tabel `summary_proposals` (usulan ringkasan, hanya service_role). Kolom `mcp_access.hrd_access`/`hrd_can_write` **dorman** sejak konektor disatukan (tak dibaca/ditulis). **Staging; production sebelum fitur dirilis** |
| 0071 | Koneksi Claude, pengaman sebelum production: `mcp_usage.subject_id` + indeks per orang, `mcp_settings` (saklar darurat), `plan_proposals` (usulan rencana). Hanya service_role + `no_oauth_token`. **Staging; production sebelum fitur dirilis** |
| 0072 | Keterangan "TIDAK DIPAKAI" pada kolom dorman `mcp_access.hrd_access`/`hrd_can_write` (hanya komentar kolom, tak menghapus). **Staging; production bersama 0067–0071** |
| 0073 | fungsi `unlink_google_login(uuid)` (service_role saja): hapus sambungan Google + semua sesi login seorang pegawai saat HRD mengganti emailnya (§3.6). Sudah di staging; **production sebelum Google diaktifkan** |
| 0074 | kolom `outside_mapping_notes.for_leader` (bawaan false): laporan baru boleh dibaca atasan pegawai yang dilaporkan; laporan lama hanya Direksi (§5.4). Staging & production sudah (2026-12-26) |
| 0075 | nilai peran `manager` pada enum `user_role` + `dev_plan_direksi_reads` disamakan dengan urutan atasan baru (§5.1). Staging & production sudah (2026-12-26). Data contoh staging: `scripts/seed-manager-staging.ts` (`--hapus` untuk membersihkan) |
| 0077 | Tabel `summary_rules` (satu baris `id=1`): Aturan Penulisan Ringkasan untuk Claude sebagai SATU dokumen `rules_doc` (20–30.000 karakter; judul di dalamnya memisahkan aturan umum & per jenis) + `version` & pengubah terakhir. Dibuat **kosong**; isi awal (Prompt Laporan PA v2.0) diunggah HRD. Hanya diubah HRD penuh (`isFullHrd`, menu Administrasi; pemilik 2026-12-31) di Mode Admin (`saveSummaryRules`, tolak bila versi sudah berubah) lewat unggah Word/.md dan unduh Word/.md (`lib/docx-text.ts`, tanpa pustaka Word; huruf tebal ↔ `**…**`); halaman menampilkan pratinjau rapi (`lib/simple-markdown.ts`, data bukan HTML). Service_role saja + `no_oauth_token`. Tanpa tabel → halaman menampilkan "hubungi admin aplikasi" dan `bahan_ringkasan` menolak. **Staging & production sebelum `bahan_ringkasan` dipakai** |
| 0078 | Administrator Sistem (§3.8): fungsi `is_app_admin()`; `hrd_can`/`is_full_hrd` mengenali penanda `hrd_sections = {aplikasi}` (semua bagian kecuali tulis Laporan); trigger `employees_guard_app_admin` (akunnya tak bisa diubah dari aplikasi) dan `mappings_block_app_admin`. **Jalankan sebelum membuat akunnya** |
| 0079 | Pengetatan akses penilaian 360°: isi penilaian hanya ditulis penilainya; HRD atas penilaian orang lain hanya Paksa Selesai (§5.1). Tanpa perubahan data, idempoten. **Staging lalu production, boleh sebelum rilis kode** (kode lama tetap jalan). Jangan menjalankan ulang 0036–0047 sesudahnya; bila terlanjur, jalankan 0079 lagi. Pembatalan: `scripts/batal-0079.sql` |
| 0080 | Simpan utuh: `final_report_merge_content` (ringkasan laporan digabung per isian, §5.8) · `employee_set_boss`, `coordinator_set_team`, `coordinator_revoke` (susunan tim diganti dalam satu transaksi). `security invoker`: hak tulis tetap dari RLS pemanggil. Aditif, tanpa perubahan data. **Staging lalu production, sebelum rilis kode** (kode baru punya cadangan cara lama). Pembatalan: `drop function` keempatnya; kode kembali ke cadangannya |
| 0076 | Koneksi Claude otomatis untuk semua pegawai aktif: kolom `mcp_access.blocked_at` + `blocked_by` (blokir oleh HRD penuh). Tanpa kolom → koneksi tetap jalan, tombol Blokir gagal dengan pesan "hubungi admin aplikasi". **Staging sudah (2026-12-29); production sebelum fiturnya dirilis** |

---

## 7. Pengujian

### 7.1 Vitest (`npm test`, `npm run test:watch`)
Kenapa: kesalahan rumus tidak memunculkan error ("salah diam-diam"). Tes mengunci rumus; dijalankan
saat kode disentuh, bukan per kuartal. **1146 tes / 68 file** (per 2026-11-11). CI menjalankan test +
typecheck + build tiap push/PR.
- Rumus: `scoring`, `score360`, `late`, `trend`, `rated-completeness` (`ratedCompletion` = "Dinilai oleh", selaras Progress 360).
- Impor Excel: `import` (`parseKpiRows`/`isValidKpiRow`/`parseMappingRows`/`classifyMappingRows` + round-trip `xlsx`).
- Akses & keamanan: `roles`, `page-scope`, `report-scope` (`inSpvDivisionScope`/`withoutRaw`), `safe-next`, `maintenance`.
- Server Action (mock Supabase `tests/helpers/mock-supabase.ts`, antrean respons per tabel, tanpa DB):
  `actions-pegawai`, `actions-laporan`, `actions-acc`, `actions-bobot`, `actions-kpi`, `actions-penilaian`, `actions-permohonan`.

### 7.2 Verifikasi RLS (`npm run verify:rls`)
Skrip integrasi `scripts/verify-rls.ts` (bukan unit test): membuat fixture `RLSTEST-*` via service_role,
login per peran (anon key), menguji `kpi_scores` (SPV → tim+diri, Employee → diri, HRD/Direksi → semua;
tulis lintas-SPV ditolak; SPV tulis diri diizinkan) dan raw 360° (SPV ditolak; HRD, penilai, target sesuai
aturan), plus celah 0045 (HRD terbatas, isi penilaian saat form ditutup, permohonan palsu, bobot ≠ 100,
respons suksesi draf, log ACC, Catatan di Luar Pemetaan hanya service_role, Rencana Pengembangan & catatan sesi baca pemilik/HRD/Direksi atas timnya) dan penulis penilaian (0079; HRD penuh, HRD bagian Progress, service_role). **172 pemeriksaan**, jalankan **sesudah** 0079 terpasang (sebelumnya pemeriksaan bertanda [0079] memang gagal). Menghapus seluruh fixture di `finally`; tulis memakai
`UPDATE score=score`. Butuh anon + service role key di `.env.local`. Manual pra-rilis, tak di CI.
Ulangi tiap ada migrasi/perubahan RLS.

### 7.3 Smoke test pasca-deploy (~5–10 menit, URL production, akun nyata, HP + laptop)
Satu ❌ di bagian KRITIS → jangan umumkan deploy; rollback/perbaiki.
- **A. Otomatis:** CI hijau untuk commit itu; halaman utama terbuka tanpa 500.
- **B. KRITIS — auth:** HRD login → landing benar, toggle mode cocok dengan isi halaman · SPV → Laporan
  Kinerja Tim → detail 1 anggota → **tak ada nama penilai** · Employee → Laporan Hasil Saya sesuai status ·
  Direksi → ada "Daftar Penilaian Saya" & "Laporan Hasil Saya", tak ada Monitor/Rekap · Employee buka
  `/admin/dashboard` → ditolak.
- **C. KRITIS — alur inti:** Daftar Penilaian tampil + kartu "Penilaian Wajib" + banner Garis Hubungan ·
  Mulai Nilai → isi 1 indikator → ~5 detik "Tersimpan otomatis" → refresh tetap ada · indikator terakhir →
  "Ke Umpan Balik Kualitatif" · esai kosong → Kirim ditolak & lompat ke Kualitatif · lengkap → konfirmasi →
  layar sukses + sisa · SPV input KPI 1 anggota; edit minta komentar · Akun Saya ganti sandi.
- **D. PENTING — angka & tampilan:** Dashboard filter Periode/Divisi/Tahun jalan; heatmap, donut, trendline
  ter-render · Skor Akhir 1 pegawai masuk akal (blend 50/50; potongan sudah di 360°) · logo tampil.
- **E. PENTING — admin:** detail laporan: Simpan Draf / Rilis ke SPV / Finalisasi merespons · ekspor 1 dataset terbuka.

### 7.4 Checklist uji manual menyeluruh
Uji per peran; HRD dua mode. Tiap perubahan perilaku SPV → ulangi untuk HRD Mode-SPV (paritas).
- **Pra-uji:** `npm install`, `build`, `typecheck`, `npm test` (307), `verify:rls` (56), ada periode aktif + data uji.
- **Auth:** login benar/salah; route terproteksi → `/login`; sesi habis di `/admin/*` lalu login → `/`
  (mode base, bukan Admin); "Hubungi HRD" / tautan reset bila flag; logout; Akun Saya (sandi lama salah
  ditolak, min 8); Mode Maintenance & bypass (§3.3 C).
- **Employee:** menu Daftar Penilaian Saya, Laporan Hasil Saya, Akun Saya; tak bisa `/admin/*`, `/kpi`,
  `/monitor`, `/laporan-tim`; laporan hanya saat Final, agregat tanpa komentar mentah.
- **SPV:** menu Input KPI Anggota, Laporan Kinerja Tim, Monitor Kinerja, + menu pegawai; lingkup KPI = tim
  + diri (tanpa pegawai berkoordinator); detail tim terkunci sampai Rilis; setelah rilis: agregat + raw
  **anonim** (lingkup sedivisi), **tak pernah** nama penilai; laporan diri hanya via Laporan Hasil Saya,
  tanpa raw; tak ada baris "Anda" di Laporan Kinerja Tim; ACC hanya setelah rilis, pegawai berkoordinator → read-only.
- **HRD Mode Admin:** default login = base; toggle tampil; akses semua halaman admin; raw anonim + panel
  finalisasi; `/monitor` (SPV) ditolak — gunakan Monitor Kinerja Pegawai.
- **HRD Mode-SPV:** menu = SPV; lingkup sedivisi HRD (termasuk diri); `/kpi` & `/monitor` lingkup SPV;
  detail laporan tanpa nama penilai, gating sama; toggle & isi halaman konsisten.
- **Direksi:** Dashboard Organisasi, Promosi & Suksesi, Laporan Kinerja Tim (laporan SPV saja), Tinjauan
  Hasil Akhir, Log Aktivitas, menu pegawai; tak ada Rekap/Monitor (kecuali di-grant); tak bisa ubah KPI.
- **Siklus 360°:** daftar + Sifat + 4 status; rail & BARS; evidence < 20 ditolak; semua esai wajib; tanpa
  N/A; tanpa Self; draf tersimpan & dilanjutkan; terkirim → Kirim Ulang (tanpa Simpan Draf) sampai deadline,
  sesudahnya **Lihat**; Minta Koreksi / Ajukan Hapus / Ajukan Penilaian → tab Permohonan HRD; Ad-Hoc
  instan ditolak; periode terkunci / form ditutup → server menolak.
- **KPI:** input + diri; pertama tanpa komentar, edit wajib komentar; 0–100; hapus wajib alasan; audit
  append-only; SPV tak bisa tulis KPI SPV lain; KPI pegawai eksternal ditolak; impor Excel (alias kolom,
  uppercase kode, skor kosong dilewati, invalid ditolak, pratinjau).
- **Laporan:** panel aksi per status; radar (Self hanya data lama); ringkasan aspek & kualitatif auto-simpan;
  raw anonim tabel Rating|Komentar; Rilis → Ditinjau; Finalisasi non-blok ACC; ACC gugur saat kembali draf /
  rilis ulang beda skor; PDF rapi.
- **Dashboard:** filter Periode/Divisi/Tahun; KPI tertinggi/terendah, "KPI Di Atas Standar (≥N)" ikut
  `kpi_standard`; heatmap divisi×bulan; donut & palet diskrit; trendline; 4-Box + HRD Review; "No Score";
  Trend "Belum terbaca" hanya label (tidak mengecualikan).
- **Admin:** periode (buat, aktivasi + peringatan, deadline, umumkan pemetaan, tutup/buka form, kunci,
  buka kembali, hapus ketik `HAPUS`); pertanyaan (salin, BARS key point, hapus hanya bila belum dipakai);
  bobot (total 100, 2 kelas otomatis terkunci, bobot khusus); pemetaan (selalu Wajib, Self ditolak, impor
  pratinjau, hapus hanya Belum Mulai/Draft + alasan, Periksa Validitas); kepatuhan (−3 otomatis, Ubah/0,
  Kembalikan otomatis); Hitung Ulang (hanya di Review & Finalisasi; Q1 ditolak); progress (dua progres,
  panel Ajuan, pengingat, undangan + konfirmasi, Paksa Selesai); Manajemen Akses (grant HRD hanya divisi
  HRD, lingkup & izin, peran, cabut massal, Pegawai Baru); Kelola Pegawai (CRUD, reset sandi, nonaktif →
  pemetaan nonaktif).
- **Ekspor:** 6 kartu terunduh & valid; data 360° anonim.
- **Keamanan:** `SUPABASE_SERVICE_ROLE_KEY` tak ada di bundle; route admin ditolak server untuk non-HRD.
- **Lintas:** logo; indikator tenggat sidebar (kuning ≤ 7 hari, merah hari-H/lewat); empty-state; tabel
  `overflow-x-auto` di HP; dropdown ↑/↓/Enter/Esc; teks ≥ 10px kontras cukup.

### 7.5 Uji beban k6 (`scripts/loadtest/`)
Mengukur apakah Supabase free tier sanggup "100 orang submit serempak". Skrip meniru `submitAssessment`
lewat REST: login → upsert header → batch skor indikator → batch esai; tiap VU = penilai unik.
- ⚠️ **Jangan ke production** (menulis data, butuh periode aktif). `provision.mjs` menolak ref production
  kecuali `ALLOW_PROD=1`. Pakai project staging dengan **semua** migrasi terpasang dan `.env.loadtest`
  (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` staging).
  Tanpa `.env.loadtest` skrip jatuh ke `.env.local` (production → ditolak).
- Pasang k6 (binary, bukan npm): `winget install k6` / `choco install k6`; cek `k6 version`.
- Langkah:
  ```bash
  node scripts/loadtest/provision.mjs          # default 100 penilai; VU=200 node ... untuk lebih
  k6 run scripts/loadtest/submit.js            # 100 VU, 1 menit
  k6 run -e VUS=100 -e DURATION=2m scripts/loadtest/submit.js
  k6 run -e RAMP=1 -e VUS=100 scripts/loadtest/submit.js   # BURST (naik 10 dtk, tahan 30, turun)
  node scripts/loadtest/teardown.mjs           # WAJIB: hapus fixture LOADTEST-*
  ```
- Lulus: `submit_full_ms` p95 < 3000 ms · `submit_errors` < 1% · `http_req_failed` < 1% (threshold di `submit.js`).
  Banyak 429/503 → rate-limit free tier, pertimbangkan Supabase Pro. p95 > 5 dtk tapi error rendah → lambat
  saat puncak; Pro membantu atau imbau pengisian bertahap. Token tiap VU di-cache; 401 → login ulang.

---

## 8. Backup & restore

Supabase free tier nyaris tanpa backup otomatis. Backup **akhir tiap periode** (setelah finalisasi,
sebelum Kunci & Akhiri), **sebelum** migrasi/reset/perubahan besar, dan boleh mingguan.

### 8.1 Backup manual
```powershell
npm install --no-save pg
node scripts/backup.mjs
npm uninstall --no-save pg
```
Hanya membaca DB. Hasil `backups/backup-<tanggal-jam>/`: `_manifest.json` (tanggal + jumlah baris),
`<tabel>.json` (semua tabel publik — dibaca dari `information_schema` agar tabel baru tak terlewat),
`auth.users.json` (sandi ter-hash), `auth.identities.json`. Tiap run = salinan **lengkap** yang berdiri
sendiri, dibaca sebagai satu potret, dengan tanggal & waktu persis seperti di database. `backups/` di-gitignore. Ukuran ~1–8 MB. ⚠️ **Salin ke luar laptop** (Drive/eksternal, aturan 3-2-1).
`pg` sengaja dipasang sementara (bukan dependensi tetap).

### 8.2 Backup otomatis harian (GitHub Actions)
`.github/workflows/backup.yml` menjalankan `scripts/backup.mjs` tiap hari **02:00 WIB** (atau manual:
Actions → Backup Database → Run workflow). Hasil **dienkripsi AES-256** sebelum diunggah (repo publik →
artifact bisa diunduh orang lain), disimpan **30 hari**. `pg` dipasang di folder terpisah (bug npm "edgesOut").
Secret (Settings → Secrets and variables → Actions):
- `SUPABASE_DB_URL` — connection string **Session pooler** (Project Settings → Database → Connect).
- `BACKUP_PASSPHRASE` — kata sandi panjang & acak; simpan juga di tempat aman HRD/IT (tanpanya backup tak bisa dibuka).

Jangan pernah mengubah workflow agar mengunggah `backups/` mentah. Arsip jangka panjang: unduh `.enc` akhir
tiap kuartal ke Drive tim.

**Membuka:** Actions → Backup Database → pilih run → unduh artifact (zip berisi `backup-<tanggal>.tar.gz.enc`) → ekstrak →
```bash
BACKUP_PASSPHRASE='<kata sandi>' openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in backup-<tanggal>.tar.gz.enc -out backup.tar.gz -pass env:BACKUP_PASSPHRASE
mkdir -p backups && tar --force-local -xzf backup.tar.gz -C backups
```
lalu restore (§8.4).

### 8.3 Membaca backup di Excel
`node scripts/backup-to-excel.mjs backups/backup-<tanggal-jam>` → `.xlsx` (1 sheet per tabel + RINGKASAN;
`auth.*` dikecualikan). **Hanya untuk dibaca — tak bisa di-restore.** Analisis rutin → menu Ekspor Dataset.

### 8.4 Restore (hanya saat data hilang/rusak)
```powershell
npm install --no-save pg
node scripts/restore.mjs backups/backup-<tanggal-jam> PULIHKAN
npm uninstall --no-save pg
```
Kata `PULIHKAN` wajib. Skrip menampilkan project & alamat tujuan (tandai PRODUCTION) sebelum mulai. Satu transaksi
(gagal → rollback total, kode keluar 1).
- **Tabel** = semua isi `_manifest.json`, **tanpa daftar tetap** → tabel dari migrasi baru otomatis ikut
  (`scripts/lib/restore-plan.mjs`, dikunci `tests/restore-plan.test.ts`; jangan menulis daftar tabel di skrip).
- **Diperiksa sebelum menulis:** berkas hilang/rusak, jumlah baris beda dari manifest, tabel atau kolom berisi data yang tak ada di
  database tujuan → berhenti. Jadi semua migrasi harus sudah terpasang di tujuan; backup dev tak bisa masuk ke database yang
  tabelnya lebih sedikit. Kolom yang memang sudah dihapus: `--abaikan-kolom-hilang`.
- **Dicocokkan sebelum disimpan:** tiap baris backup harus ada di database dengan isi yang sama. Nomor urut otomatis dilanjutkan.
- FK/trigger dimatikan via `session_replication_role`; bila ditolak → urutan induk → anak dari relasi database dan trigger dimatikan
  per tabel selama transaksi.
- `--no-auth` = tanpa akun login. Backup lama dari laptop WIB (tanggal mundur sehari) dibetulkan saat dimuat.

Restore = **upsert** (deteksi PK, jsonb, buang kolom generated): baris diubah → dikembalikan · baris dihapus → muncul lagi · baris baru sesudah backup → **tetap ada**.
Diuji 2027-01-02 di PostgreSQL 17 lokal dengan semua migrasi: backup → kosong → restore, isi semua tabel sama.

### 8.5 Pilihan keandalan
App di Vercel (serverless, tanpa disk permanen) → "simpan ke file lokal" tidak bisa menghimpun data
banyak perangkat; DB terpusat wajib. Urutan: free tier + backup rutin di luar laptop (sekarang) → Supabase
Pro (~$25/bln, backup bawaan, tanpa auto-pause; opsional) → self-host Postgres (beban operasional besar).
Ekspor Dataset Excel = cadangan parsial, bukan pengganti dump.

---

## 9. PDF panduan in-app

**Dihapus 2026-11-06.** Unduhan di Akun Saya, badge-nya, lampiran email Undangan, keempat berkas `public/panduan/`, dan
pengecualian sesi `/panduan` sudah dihapus karena isi PDF usang. Berkas lama ada di riwayat git. Kelak Akun Saya menaut ke
panduan Notion per peran.

- Isi `public/` dapat diunduh siapa pun yang tahu tautannya → jangan taruh dokumen rahasia (atau `.md`) di sana.

---

## 10. Skrip operasional

| Skrip | Fungsi |
|---|---|
| `seed.ts` / `seed-data.ts` | seed idempoten (roster = `lib/auth/demo-users.ts`, tanpa sandi). Wajib `SEED_DEMO_PASSWORD` (≥ 12 karakter); menolak production |
| `ganti-sandi-contoh.ts` | ganti sandi akun contoh yang sudah ada menjadi `SEED_DEMO_PASSWORD` — staging saja; tanpa `--apply` hanya menampilkan |
| `apply-migration.mjs` | terapkan satu file migrasi (`SUPABASE_DB_URL`) |
| `batal-0079.sql` | kembalikan aturan sebelum 0079 (hanya bila 0079 harus dibatalkan) |
| `check-migrations.sql` | cek semua migrasi yang terpasang di sebuah DB |
| `backup.mjs` · `restore.mjs` · `backup-to-excel.mjs` | §8 |
| `verify-rls.ts` | §7.2 |
| `import-360-backfill.mjs` | impor skor 360° eksternal (dry-run default; `--apply`, `--create-missing`, `--period=`); CSV `BACKFILL-*.csv` di-gitignore |
| `reset-data` / `reset-full` / `reset-mappings` / `reset-people` (`.mjs`/`.sql`), `delete-people.mjs` | kosongkan data hasil · sisakan hanya pegawai · kosongkan pemetaan · hapus data 360°/KPI orang tertentu · hapus orang permanen — **berbahaya**; skrip reset mem-backup dulu |
| `check-unread.mjs`, `check-single-axis.mjs`, `readiness-check.mjs` | diagnostik read-only (KPI belum terbaca · data satu sumbu · kesiapan 360° periode aktif) |
| `clone-anon-to-staging.ts` | isi staging dengan replika production yang disamarkan (`npx tsx`); `--keep-comments` = komentar 360°, esai & ringkasan HRD laporan disalin apa adanya (pegawai tetap anonim) |
| `setup-coordinators.mjs`, `fix-period-start-year.mjs` | perbaikan data sekali pakai (riwayat) |
| `loadtest/` | §7.5 |

Pola skrip yang butuh `pg`: `npm install --no-save pg` → jalankan → `npm uninstall --no-save pg`.
**Periode Q1 2026** berisi skor 360° hasil impor Looker (penilaian sintetis, tanpa skema bobot):
`computeResult360` menolak & `reconcileTarget360` melewatinya (`lib/backfill-guard.ts`, dikenali dari
`hrd_audit_log.action='score360.backfill'`). Jangan Hitung Ulang Q1.
