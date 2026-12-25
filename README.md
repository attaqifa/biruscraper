<div align="center">

# Biruscraper

**Agenda akademik pribadi untuk mahasiswa Polinema.**
Tugas, kuis, jadwal kuliah, kalender akademik, presensi, dan KRS dalam satu tampilan untuk HP dan laptop.

[![Node.js](https://img.shields.io/badge/Node.js-24.x-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel&logoColor=white)](https://vercel.com/)

[**Buka situs →**](https://biru.attaq.my.id) · [Rancangan](RANCANGAN.md) · [Laporkan masalah](https://github.com/attaqifa/biruscraper/issues)

</div>

---

## Daftar isi

- [Tentang](#tentang)
- [Fitur](#fitur)
- [Cara kerja](#cara-kerja)
- [Teknologi](#teknologi)
- [Struktur proyek](#struktur-proyek)
- [Memulai](#memulai)
- [Pengujian](#pengujian)
- [Deployment](#deployment)
- [Keamanan dan privasi](#keamanan-dan-privasi)
- [Roadmap](#roadmap)
- [Kontribusi](#kontribusi)
- [Penafian](#penafian)

## Tentang

Biruscraper membaca data akademik dari SIAKAD dan LMS (Spada/Moodle) Polinema, lalu menyajikannya sebagai agenda pribadi. Mahasiswa masuk dengan akun SIAKAD sendiri dan langsung melihat tenggat terdekat, status pengumpulan, serta tautan ke halaman asli setiap tugas.

Server tetap memperbarui data walaupun browser ditutup, selama pemilik akun mengizinkan sinkronisasi otomatis. Seluruh pembacaan berjalan tanpa AI: scraper TypeScript mengikuti jalur resmi **SIAKAD → Spada → Moodle**.

## Fitur

| Fitur | Keterangan |
|---|---|
| 🔐 **Login SIAKAD** | Masuk dengan NIM dan kata sandi kampus. Setiap akun hanya melihat datanya sendiri. |
| 📝 **Tugas Moodle** | Semua *Assignment* semester aktif, diurutkan berdasarkan tenggat, lengkap dengan status pengumpulan dan tombol **Buka di LMS**. |
| ✅ **Tandai selesai** | Untuk tugas yang dikumpulkan di luar Moodle. Tahan tombolnya di detail tugas; tugas pindah ke **Selesai** dan tidak diingatkan lagi. Moodle tidak berubah, dan tandanya bisa dibatalkan. |
| ⏱️ **Kuis Moodle** | Jam buka dan tutup (WIB), status percobaan, serta riwayat kuis yang sudah tutup. |
| 📅 **Jadwal kuliah** | Halaman **Jadwal** menampilkan kuliah tujuh hari ke depan dari SIAKAD, mulai hari ini. Kuliah hari ini juga muncul di **Agenda**. |
| 🗓️ **Kalender akademik** | Periode UTS, UAS, remedial, libur, dan daftar ulang sesuai kalender resmi Polinema. |
| 📊 **Presensi dan KRS** | Rekap alpa, izin, dan sakit per mata kuliah, serta periode cetak KRS. |
| 🔄 **Sinkronisasi otomatis** | Opsional dan bisa dicabut kapan saja. Data terakhir tetap tampil beserta waktu pemeriksaannya. |
| 🔔 **Pengingat Telegram** | Opsional. Bot mengirim pesan 24 jam dan 3 jam sebelum tenggat tugas atau kuis yang belum dikirim, dan menjawab `/tugas`, `/hariini`, `/besok`, serta `/status`. |

## Cara kerja

```text
HP / laptop ──► Dasbor Next.js (Vercel) ──► Verifikasi login resmi SIAKAD
                         │
                         ▼
          Fungsi Vercel ◄──► PostgreSQL (Supabase)
          (sesi, antrean,      sesi web, data per anggota,
           pembaca LMS)        antrean sinkronisasi
                         │
                         ▼
          HTTPS ──► SIAKAD ──► Spada ──► Moodle
```

1. **Login.** Server mengikuti login resmi SIAKAD, mencocokkan NIM, lalu membuat sesi web dalam cookie aman yang berlaku tujuh hari.
2. **Antrean.** Tombol **Perbarui sekarang** dan Vercel Schedules (setiap 15 menit) memasukkan pekerjaan ke antrean PostgreSQL. Satu akun hanya punya satu pekerjaan aktif.
3. **Pembacaan.** Pekerja membaca kelas semester aktif, tugas, kuis, jadwal, presensi, dan KRS. Progres disimpan per kelas sehingga pekerjaan yang terputus bisa dilanjutkan.
4. **Pemulihan.** Jika sesi kampus habis di tengah jalan, pekerja login ulang satu kali. Jika tetap gagal, dasbor menampilkan **Hubungkan kembali**.

Rincian lengkap ada di [RANCANGAN.md](RANCANGAN.md).

## Teknologi

- **Frontend:** [Next.js](https://nextjs.org/) 16 (ekspor statis), React 19, [Lucide](https://lucide.dev/)
- **Backend:** Vercel Functions (Node.js 24), [Vercel Schedules](https://vercel.com/docs/schedules)
- **Scraping:** [Cheerio](https://cheerio.js.org/) dan [tough-cookie](https://github.com/salesforce/tough-cookie)
- **Database:** PostgreSQL di [Supabase](https://supabase.com/) dengan Row Level Security
- **Pengujian:** `node:test` dan [Playwright](https://playwright.dev/)

## Struktur proyek

```text
biruscraper/
├── api/                  # Vercel Functions: sesi anggota, sinkronisasi, pekerja, jadwal
├── src/                  # Scraper dan parser (tugas, kuis, jadwal, akademik, kalender)
│   └── m3/               # Sesi kampus, HTTP, kredensial terenkripsi, klien Supabase
├── web/                  # Antarmuka Next.js
│   └── app/              # Halaman dan komponen agenda
├── supabase/migrations/  # Skema database (diterapkan berurutan)
├── mcp/                  # Server MCP lokal (baca saja) untuk asisten AI
├── tests/                # Unit test, uji SQL, dan uji browser
├── scripts/              # Skrip utilitas, mis. pemeriksa kalender akademik
└── vercel.json           # Konfigurasi fungsi dan jadwal sinkronisasi
```

## Memulai

### Prasyarat

- [Node.js](https://nodejs.org/) 24.x
- npm
- Proyek [Supabase](https://supabase.com/) (untuk login dan sinkronisasi)

### Instalasi

```bash
git clone https://github.com/attaqifa/biruscraper.git
cd biruscraper
npm install
cp .env.example .env.local
```

### Variabel lingkungan

Isi `.env.local` hanya di perangkat pribadi. Jangan commit berkas ini.

| Variabel | Keterangan |
|---|---|
| `SUPABASE_URL` | URL proyek Supabase. |
| `SUPABASE_SECRET_KEY` | Kunci rahasia Supabase. Hanya dipakai di server. |
| `BIRUS_CREDENTIAL_KEY` | 32 byte acak dalam Base64URL untuk mengenkripsi kredensial kampus. Simpan salinannya terpisah dari cadangan database. |
| `BIRUS_WORKER_SECRET` | Bearer token untuk `POST /api/sync-worker`. |
| `BIRUS_CAMPUS_LOGIN_ENABLED` | Isi `1` setelah migrasi login diterapkan. |
| `BIRUS_M3_ENABLED` | Isi `1` untuk menjalankan pekerja sinkronisasi. |
| `BIRUS_M5_ENABLED` | Isi `1` untuk mengizinkan sinkronisasi terjadwal. |
| `BIRUS_TELEGRAM_ENABLED` | Isi `1` setelah migrasi pengingat Telegram diterapkan. |
| `TELEGRAM_BOT_TOKEN` | Token bot dari BotFather. Hanya dipakai di server. |
| `TELEGRAM_BOT_USERNAME` | Username bot tanpa `@`, misalnya `BiruscraperBot`. |
| `TELEGRAM_WEBHOOK_SECRET` | 32–256 karakter `A-Z`, `a-z`, `0-9`, `_`, atau `-`. Telegram mengirimkannya di setiap webhook. |

Buat `BIRUS_CREDENTIAL_KEY` dan `TELEGRAM_WEBHOOK_SECRET` dengan:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

### Database

Terapkan semua berkas di [`supabase/migrations`](supabase/migrations) secara berurutan, melalui Supabase CLI atau SQL Editor.

### Menjalankan

```bash
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000).

### Skrip yang tersedia

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server pengembangan beserta API anggota |
| `npm run build` | Build produksi ke `web/out` |
| `npm test` | Unit test |
| `npm run typecheck` | Pemeriksaan tipe proyek dan `web` |
| `npm run test:ui` | Uji antarmuka dengan Playwright |
| `npm run calendar:check` | Periksa tautan dan isi PDF kalender akademik |
| `npm run mcp` | Server MCP lokal untuk asisten AI (lihat di bawah) |
| `npm run telegram:webhook -- https://<domain>` | Arahkan webhook dan menu perintah bot Telegram ke deployment |

### Konektor asisten AI (MCP)

[`mcp/server.ts`](mcp/server.ts) adalah server MCP stdio yang **hanya membaca**: agenda (`list_agenda`), instruksi tugas (`get_assignment`), dan teks satu lampiran pilihan (`read_attachment`, untuk PDF teks, DOCX, PPTX, TXT, MD, dan CSV). `get_academic_calendar` memberi jadwal semester (daftar ulang, UTS, UAS, remedial, libur) dari kalender akademik Polinema; data ini publik dan tidak membaca akun anggota. `get_class_schedule` membaca jadwal kuliah mingguan terakhir dari SIAKAD dan bisa dipakai semua kunci yang masih berlaku, termasuk kunci lama. Terapkan dulu [migrasi jadwal agen](supabase/migrations/20261212000000_agent_schedule.sql), lalu jalankan [uji jadwal dua akun](tests/sql/agent-schedule.sql). Server ini juga menyediakan prompt `checklist-tugas`, `kerjakan-tugas`, dan `tinjau-draf`. Server tidak bisa mengunggah atau mengumpulkan tugas. Semua aplikasi (Claude, Codex, Antigravity) memakai alamat jarak jauh yang sama (lihat di bawah), jadi tidak perlu salinan kode. Server lokal hanya diperlukan untuk prompt `kerjakan-tugas` dan `tinjau-draf`, yang membaca dan menulis file di komputer.

1. Terapkan semua migrasi token agen, termasuk [kunci per aplikasi](supabase/migrations/20261225000000_agent_app_keys.sql), lalu jalankan [uji kunci per aplikasi](tests/sql/agent-app-keys.sql).
2. Di dasbor, buka **Akun → Asisten AI**, pilih aplikasi, lalu buat kuncinya. Setiap aplikasi punya kunci sendiri, hanya ditampilkan sekali, dan dapat dicabut terpisah. Kunci berlaku 90 hari dan diperpanjang otomatis selama dipakai.
3. Jalankan perintah yang ditampilkan.

Codex:

```bash
codex mcp add biruscraper --url "https://<domain-biruscraper>/api/mcp?key=<token>"
```

Antigravity (**Manage MCP Servers → View raw config**, gabungkan ke `mcpServers`):

```json
{
  "mcpServers": {
    "biruscraper": {
      "serverUrl": "https://<domain-biruscraper>/api/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Server MCP hanya memegang token agen. Kata sandi dan cookie kampus tetap berada di server Biruscraper. Isi Moodle dikirim ke agen dalam tanda `<campus_content>` sebagai data, bukan instruksi.

#### Claude: web, HP, desktop, dan Claude Code (konektor jarak jauh)

[`api/mcp.ts`](api/mcp.ts) menyediakan tool yang sama lewat HTTP (Streamable HTTP, tanpa sesi) untuk aplikasi yang terhubung dari cloud. Tool dibagi dengan server lokal melalui [`src/agent-tools.ts`](src/agent-tools.ts). Prompt yang memakai file lokal (`kerjakan-tugas`, `tinjau-draf`) tidak tersedia di sini. Biaya dan kuota AI tetap ditanggung akun Claude masing-masing.

1. Terapkan [migrasi cache dan batas baca](supabase/migrations/20261203150000_agent_reads.sql), lalu jalankan [uji cache dua akun](tests/sql/agent-reads.sql).
2. Di **Akun → Asisten AI**, pilih **Claude**, buat kuncinya, lalu salin alamat `https://<domain>/api/mcp?key=<token>`.
3. Di claude.ai buka **Customize → Connectors → Add custom connector**, tempel alamat itu, lalu pilih **No sign in**. Konektor juga tersedia di aplikasi HP dan desktop.
4. Untuk Claude Code, daftarkan alamat yang sama:

   ```bash
   claude mcp add --transport http --scope user biruscraper "https://<domain>/api/mcp?key=<token>"
   ```

Alamat konektor berisi token, jadi perlakukan seperti kata sandi. Jika bocor, cabut atau ganti kunci aplikasi itu dari menu Akun.

Untuk menjaga akun SIAKAD, setiap pembacaan instruksi atau lampiran yang baru membutuhkan login kampus dan dibatasi **10 per 10 menit per akun** (HTTP 429 dengan `Retry-After`). Hasil bacaan disimpan sementara: instruksi 30 menit, teks lampiran 1 hari, dan dihapus setelah 7 hari. Bacaan dari cache tidak menghitung batas. Batas ini berlaku untuk server lokal dan konektor jarak jauh.

### Pengingat Telegram

Bot mengirim pengingat 24 jam dan 3 jam sebelum tenggat untuk tugas yang belum dikirim atau masih draf, serta kuis yang belum selesai dikerjakan. Pengingat berjalan bersama jadwal `birus-member-sync` setiap 15 menit dan memakai data agenda terakhir, sehingga pesan mencantumkan waktu pemeriksaan status. Beberapa tenggat untuk chat yang sama digabung dalam satu pesan.

Perintah bot membaca data yang sudah tersimpan, tanpa menghubungi Moodle atau SIAKAD:

| Perintah | Isi balasan |
|---|---|
| `/tugas` | Tugas dan kuis yang belum dikirim dalam 7 hari ke depan, urut tenggat, dengan tautan Moodle |
| `/hariini` | Kuliah hari ini dari jadwal SIAKAD dan tenggat yang jatuh hari ini (WIB) |
| `/besok` | Sama seperti `/hariini`, untuk besok |
| `/status` | Koneksi SIAKAD, pembaruan terakhir, umur jadwal, jumlah tenggat, dan status pengingat |

1. Buat bot lewat [@BotFather](https://t.me/BotFather). Simpan token di `.env.local` dan variabel lingkungan Vercel saja.
2. Terapkan [migrasi pengingat Telegram](supabase/migrations/20261203090000_telegram_reminders.sql) dan [migrasi perintah bot](supabase/migrations/20261203120000_telegram_commands.sql), lalu jalankan [uji pengingat dua akun](tests/sql/telegram-reminders.sql) dan [uji perintah bot](tests/sql/telegram-commands.sql).
3. Isi keempat variabel Telegram di atas, lalu deploy.
4. Jalankan sekali per domain produksi, dan ulangi setelah daftar perintah bot berubah:

   ```bash
   npm run telegram:webhook -- https://<domain-biruscraper>
   ```

5. Di dasbor, buka **Akun → Pengingat Telegram → Hubungkan Telegram**, lalu tekan **Start** di chat bot. Tautan berlaku 10 menit dan hanya bisa dipakai sekali. Ketik `/stop` di chat bot atau tekan **Putuskan Telegram** untuk berhenti.

## Pengujian

```bash
npm test
npm run typecheck
npm run test:ui
```

Tanda selesai memerlukan [migrasi tanda tugas](supabase/migrations/20261225120000_task_marks.sql), diuji dengan [uji dua akun](tests/sql/task-marks.sql).

Unit test memakai data sintetis. Uji SQL di [`tests/sql`](tests/sql) memeriksa isolasi data antaranggota, sesi, dan antrean. Jalankan pada PostgreSQL uji yang kosong sesuai urutan di [RANCANGAN.md](RANCANGAN.md).

## Deployment

Proyek ini disiapkan untuk [Vercel](https://vercel.com/):

1. Hubungkan repositori ke Vercel.
2. Isi variabel lingkungan di pengaturan proyek.
3. Terapkan migrasi ke database Supabase produksi.
4. Deploy. `vercel.json` sudah mengatur durasi fungsi dan jadwal `birus-member-sync` setiap 15 menit (Asia/Jakarta).

## Keamanan dan privasi

- Kredensial kampus hanya disimpan jika pemilik menyetujui sinkronisasi otomatis. Kredensial dienkripsi dengan **AES-256-GCM** dan diikat ke ID pemilik.
- Database hanya menyimpan hash token sesi. Row Level Security aktif, dan tabel pribadi hanya diakses melalui server.
- Memutus koneksi menghapus kredensial dan antrean sinkronisasi. Riwayat data tetap bisa dibaca pemiliknya.
- Login dibatasi jumlah percobaannya per identitas dan secara keseluruhan.
- Pengingat Telegram hanya menyimpan ID chat. Judul tugas, nama mata kuliah, dan tenggat yang dikirim sebagai pesan melewati server Telegram. Database hanya menyimpan hash kode penautan, dan webhook menolak permintaan tanpa secret yang cocok.

Temukan celah keamanan? Mohon laporkan secara pribadi kepada pemelihara, jangan lewat issue publik.

## Roadmap

- [x] Tugas Moodle dengan status pengumpulan
- [x] Login SIAKAD dan isolasi data antaranggota
- [x] Sinkronisasi terjadwal
- [x] Jadwal kuliah mingguan
- [x] Kuis Moodle di agenda
- [x] Kalender akademik
- [x] Presensi dan KRS
- [ ] Nilai dan KHS
- [ ] Jadwal ujian per kelas
- [x] Pengingat tenggat lewat Telegram

## Kontribusi

Saran dan laporan bug diterima melalui [issue](https://github.com/attaqifa/biruscraper/issues). Untuk pull request:

1. Buat branch baru dari `main`.
2. Gunakan [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, ...).
3. Pastikan `npm test` dan `npm run typecheck` lulus.

## Penafian

Biruscraper adalah proyek pribadi dan **tidak berafiliasi dengan Politeknik Negeri Malang**. Data diambil dari akun milik pengguna sendiri. Selalu periksa ulang informasi penting di SIAKAD atau LMS resmi.
