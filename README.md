# Biruscraper

Agenda tugas pribadi untuk mahasiswa Polinema. Masuk dengan akun SIAKAD sendiri, lalu lihat tenggat terdekat, status pengumpulan, dan tautan langsung ke setiap tugas di Moodle. Tampilan dibuat untuk HP dan laptop.

Situs: [biru.attaq.my.id](https://biru.attaq.my.id)

## Fitur

- Login langsung dengan akun SIAKAD; setiap akun hanya melihat datanya sendiri.
- Daftar tugas dari semua kelas semester aktif, diurutkan berdasarkan tenggat.
- Sinkronisasi otomatis opsional, dengan izin yang bisa dicabut kapan saja.
- Kredensial yang disimpan dienkripsi dengan AES-256-GCM.

## Stack

- Next.js dan TypeScript untuk antarmuka (ekspor statis).
- Fungsi Vercel untuk sesi, pembacaan Moodle, dan sinkronisasi terjadwal.
- PostgreSQL di Supabase.

## Pengembangan

```bash
npm install
cp .env.example .env.local
npm run dev
```

Perintah lain:

```bash
npm test           # unit test
npm run typecheck  # pemeriksaan tipe
npm run build      # build produksi
npm run test:ui    # uji antarmuka dengan Playwright
```

Skema database ada di `supabase/migrations`. Rancangan dan catatan pengujian ada di [RANCANGAN.md](RANCANGAN.md).
