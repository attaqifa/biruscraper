# Biruscraper · Rancangan web pribadi

## Hasil yang dituju

Dari HP atau laptop, mahasiswa membuka satu alamat HTTPS untuk melihat tugas apa yang tenggatnya dekat, apakah sudah dikumpulkan, dan kapan statusnya terakhir diperiksa. Server memperbarui data meskipun browser ditutup dan laptop dimatikan. Scraper dan dasbor menggunakan TypeScript tanpa AI.

Mulai dengan akun sendiri, lalu undang teman setelah isolasi data antaranggota lulus uji. Setiap anggota mempunyai dasbor pribadi dan menghubungkan satu akun kampus miliknya. Versi pertama membaca aktivitas *Assignment* semester berjalan. Pengumuman kampus dan kuis bisa menyusul setelah sumbernya dikonfirmasi.

## Alur pemakaian

1. **Masuk ke dasbor.** Anggota yang diundang masuk dengan email terverifikasi melalui Supabase Auth. HP dan laptop bisa memakai akun dasbor yang sama. Server menentukan pemilik data dari sesi web. NIM hanya dipakai untuk menghubungkan dan memverifikasi akun kampus.
2. **Hubungkan akun kampus sekali.** Halaman koneksi menjelaskan bahwa server akan memakai kredensial untuk memperbarui data saat pengguna sedang pergi. Pemilik memasukkan NIM dan kata sandi melalui HTTPS. Setelah login resmi berhasil dan identitas kampus cocok, server menyimpan kredensial di penyimpanan rahasia. Gunakan kata sandi baru jika kata sandi sebelumnya pernah dibagikan di chat.
3. **Baca hasil pertama.** Server mengikuti jalur SIAKAD → konektor Spada → Moodle. Dasbor menampilkan progres per mata kuliah. Sebelum hasil pertama tersedia, tampilkan “Sedang mengambil tugas” atau alasan proses terhenti. Angka nol hanya ditampilkan setelah kelas berhasil diperiksa.
4. **Buka dasbor sehari-hari.** Data tersimpan langsung terlihat. Setiap tugas memuat judul, mata kuliah, tenggat jika tersedia, status pengumpulan, serta tombol **Buka di LMS**. Tombol membuka halaman asli tugas. LMS dapat meminta pengguna masuk di perangkat tersebut.
5. **Perbarui atau pulihkan koneksi.** Sinkronisasi dijadwalkan setiap 30 menit sebagai interval awal. Tombol **Perbarui sekarang** memicu pekerjaan yang sama. Saat sesi kampus habis, server mencoba login ulang satu kali. Jika perlu tindakan pemilik, dasbor menampilkan **Hubungkan kembali**, alasan, dan hasil terakhir yang tersedia.
6. **Putuskan koneksi.** Dari pengaturan akun, pemilik bisa menghentikan sinkronisasi dan menghapus kredensial kampus yang tersimpan. Sesi kampus di memori dibuang dan pekerjaan aktif dibatalkan. Daftar tugas terakhir masih dapat dibaca oleh pemilik, dengan status koneksi dan tanggal pembaruan terlihat.

## Beranda yang cocok untuk HP

| Pertanyaan pengguna | Jawaban di layar pertama |
|---|---|
| Apa yang perlu saya cek hari ini? | Tampilkan tugas dengan status “Belum ada pengumpulan” atau “Draf” dalam kelompok **Lewat tenggat**, **Hari ini**, dan **7 hari ke depan**. Kelompok terakhir dimulai besok. Tugas tanpa tenggat tetap dapat ditemukan di **Semua tugas**. |
| Apakah tugas saya sudah masuk? | Tampilkan status dari halaman detail Moodle dan tautan ke tugas. Filter **Sudah dikumpulkan** membantu pengguna memeriksa ulang pengiriman. Status penilaian ditampilkan terpisah. |
| Apakah datanya masih baru? | Tampilkan waktu sinkronisasi lengkap terakhir. Jika hanya sebagian yang berhasil, sebutkan kelas yang tertunda dan waktu terakhir kelas itu berhasil diperiksa. |

Di layar kecil, gunakan daftar yang bisa dibaca tanpa menggulir ke samping. Di laptop, tampilkan informasi yang sama dengan ruang lebih luas. Gunakan tanggal dan jam nyata pada setiap tenggat agar label “Hari ini” tetap bisa diperiksa.

## Komponen dan lingkungan

**Hosting terpilih (opsi 1).** Dasbor Next.js dan scraper TypeScript berjalan di Vercel. Supabase menangani login dasbor, database PostgreSQL, serta antrean sinkronisasi per anggota. Mulai dengan paket Vercel Hobby dan Supabase Free, lalu ukur penggunaan nyata. Laptop dipakai untuk pengembangan dan uji pembanding. Penggunaan harian tetap berjalan saat laptop mati setelah akses LMS dan penjadwalan dari Vercel lulus uji.

```text
HP atau laptop → dasbor Next.js di Vercel → Supabase Auth dan PostgreSQL
Tombol pembaruan atau Vercel Schedules → pekerjaan per akun di PostgreSQL
Fungsi Node.js di Vercel → HTTPS → SIAKAD → Spada → Moodle
Fungsi Node.js di Vercel → hasil per anggota di PostgreSQL → dasbor
```

| Bagian | Pilihan awal |
|---|---|
| Pengembangan dan web | TypeScript, Node.js, dan Next.js dalam satu proyek. Vercel melayani dasbor melalui HTTPS. Halaman pribadi mengambil hasil tersimpan dengan sesi anggota dan tidak memakai cache publik. |
| Scraper | Gunakan modul Node.js yang bisa dijalankan dari laptop dan Vercel. Kelola cookie per akun selama satu pekerjaan, pertahankan verifikasi HTTPS, dan baca HTML dengan Cheerio. Setiap pemanggilan fungsi harus bisa dimulai dari sesi kosong. |
| Hosting dan data | PostgreSQL di Supabase menyimpan kelas, tugas, hasil, dan antrean. Satu jadwal Vercel Schedules membangunkan pemroses untuk akun yang jatuh tempo. Simpan progres per kelas agar pekerjaan yang terputus bisa dilanjutkan. Batasi durasi tiap pemanggilan berdasarkan hasil pengukuran dan masa sewa pekerjaan di antrean. Sediakan cadangan privat dan uji pemulihannya. |
| Akses pribadi | Akses dasbor berdasarkan undangan dan identitas dari Supabase Auth. Aktifkan Row Level Security pada tabel data anggota yang dapat diakses aplikasi. Pengguna hanya bisa membaca baris miliknya. Server memeriksa kepemilikan untuk setiap aksi. Batasi peran pekerja dan jangan kirim kunci layanan ke browser. |
| Kredensial kampus | Simpan rahasia tiap anggota secara terenkripsi setelah identitas kampus cocok. Hanya layanan sinkronisasi yang dapat membacanya. Cegah satu identitas kampus tertaut ke dua anggota sekaligus. Keluarkan rahasia, cookie, tautan perantara login, dan isi jawaban dari tabel tugas, respons dasbor, repositori, serta log. |

## Cara sinkronisasi bekerja

1. **Mulai satu pekerjaan per akun.** Setelah akun terhubung, antrekan pembacaan pertama. Pemicu dari jadwal, HP, dan laptop memakai antrean persisten. Izinkan satu pekerjaan aktif per akun dan tampilkan progresnya saat ada pemicu kedua. Sebar jadwal anggota dan batasi jumlah koneksi bersamaan ke kampus. Pulihkan pekerjaan yang terputus tanpa menggandakan hasil.
2. **Periksa sesi dan identitas.** Kenali halaman login walaupun kode respons HTTP 200. Jika sesi berakhir di tengah putaran, coba login kembali sekali, cocokkan identitas, lalu lanjutkan pembacaan yang tertunda. Pada penolakan kata sandi atau permintaan verifikasi interaktif, jeda percobaan sampai pemilik menghubungkan akun kembali. Jika interaksi yang diwajibkan kampus belum didukung, tampilkan kendalanya. Gangguan jaringan sementara dapat dicoba lagi dengan jeda.
3. **Temukan tugas.** Baca kelas semester berjalan yang ditautkan untuk akun tersebut, lalu kumpulkan aktivitas Moodle Assignment berdasarkan ID aktivitas yang unik. Bedakan **LMS belum tertaut**, **Kelas gagal diperiksa**, dan **0 tugas LMS**. Pada pengujian awal, tajuk “Jawaban Terkirim” di Spada muncul untuk tugas yang sudah dan belum dikumpulkan.
4. **Baca detail Moodle.** Ambil judul, mata kuliah, tautan asli, status pengumpulan, status penilaian, tenggat, dan waktu pemeriksaan. Cocokkan tanggal dengan tampilan LMS sebelum menggunakan zona Asia/Jakarta untuk pengelompokan. Simpan teks asli jika formatnya belum dikenali dan tampilkan **Tenggat perlu diperiksa**.
5. **Simpan hasil.** Perbarui tugas dalam transaksi PostgreSQL dengan kunci unik gabungan ID anggota dan ID aktivitas LMS. Dua teman sekelas dapat memiliki status pengumpulan yang berbeda untuk tugas yang sama. Jika suatu detail atau kelas gagal dibaca, pertahankan data terakhir dengan waktunya dan tandai sinkronisasi **Sebagian**. Perbarui waktu sinkronisasi lengkap anggota hanya jika seluruh kelas tertaut dan detail tugasnya berhasil diperiksa.
6. **Tangani perubahan.** Arsipkan tugas yang hilang hanya setelah daftar kelas terkait berhasil dibaca secara lengkap. Pergantian semester mengubah tampilan awal ke semester aktif. Saat pengguna memutus koneksi, cegah pekerjaan lama menyimpan hasil atau mengaktifkan penjadwalan kembali.

| Kondisi di Moodle | Tampilan di dasbor |
|---|---|
| `Submitted for grading` | Sudah dikumpulkan. Nilai bisa menyusul. |
| `No attempt` | Belum ada pengumpulan. Tugas remedial mempertahankan judul aslinya karena kewajiban tiap mahasiswa bisa berbeda. |
| Status eksplisit menyebut draf | Draf. |
| Status asing atau gagal terbaca | Status belum diketahui. Jika ada hasil sebelumnya, beri tanggal pemeriksaannya. |
| Halaman detail valid dan tidak mencantumkan tenggat | Tanpa tenggat tercantum. |

## Bukti awal dan milestone

Pengujian lewat browser dengan sesi mahasiswa aktif menemukan 36 kemunculan tautan dan 30 tugas unik pada delapan mata kuliah tertaut. Saat diperiksa, 21 tugas berstatus `Submitted for grading`, sembilan `No attempt`, dan empat tidak mencantumkan tenggat. Satu mata kuliah tambahan belum memiliki tautan LMS. Angka ini pembanding historis. Keberhasilan program diukur dengan membandingkan data dari akun yang sama pada waktu pengujian.

**M1 lulus pada 28 November 2026.** Prototipe TypeScript mengikuti jalur SIAKAD → Spada → Moodle untuk membaca tugas UTS B. Dua percobaan di laptop masing-masing membutuhkan 3,83 dan 3,39 detik. Dua percobaan di Vercel Preview masing-masing membutuhkan 11,554 dan 10,253 detik. Setiap percobaan dimulai dengan cookie kosong dan menghasilkan identitas, status pengumpulan, serta tenggat yang cocok. Pengukuran ini mencakup satu tugas. Durasi untuk seluruh kelas semester aktif dan pemulihan sesi yang kedaluwarsa di tengah sinkronisasi masih perlu diuji.

Deployment awal dari `main` berhasil dibuat di Vercel tanpa kredensial kampus. Uji akses kampus dilakukan di Preview privat dari cabang `m1-vercel-preview`. Target 30 menit memakai fitur Vercel Schedules (beta). [Batas Vercel Schedules](https://vercel.com/docs/schedules/limits) · [Batas durasi fungsi](https://vercel.com/docs/functions/limitations#max-duration)

### Mengulangi M1

1. Gunakan Node.js 24, jalankan `npm ci`, lalu isi kolom pada salinan `.env.example` bernama `.env.m1.local`. Gunakan nama kelas di galeri Spada, ID aktivitas milik pengguna, serta teks status dan tenggat dari halaman tugas Moodle. Isi `NONE` hanya jika tabel pengumpulan memang tidak menyebut tenggat.
2. Jalankan `npm run m1`. Setiap percobaan mulai dengan wadah cookie baru. Program berhenti pada kegagalan pertama dan menyebut tahapnya. Laporan berisi hasil pencocokan serta durasi. `npm test` memakai data sintetis dan `npm run typecheck` memeriksa tipe.
3. Untuk uji hosting, aktifkan Vercel Authentication pada **Preview**. Di cabang uji, atur `M1_BROWSER_PROBE=1` dan empat nilai pembanding (`M1_COURSE`, `M1_ASSIGNMENT_ID`, `M1_EXPECTED_STATUS`, `M1_EXPECTED_DUE`). Deploy cabang tersebut, buka `/api/m1-browser`, lalu masukkan NIM dan kata sandi sementara untuk permintaan itu. Fungsi menjalankan dua login terpisah dan menampilkan hasil pencocokan serta durasi masing-masing. Kredensial dipakai selama permintaan. Catat kedua hasil sebelum menandai M1 lulus.

### Mengulangi M2

1. Jalankan `npm run m2` dengan `.env.m1.local` yang sudah berisi `M1_NIM` dan `M1_PASSWORD`. Ringkasan menampilkan durasi, jumlah tugas, dan hasil per kelas. Gunakan `npm run m2 -- --detail` di terminal pribadi untuk mencocokkan ID, judul, status, dan tenggat dengan Moodle.
2. Pada Preview privat dari cabang `m1-vercel-preview` yang sudah memakai Vercel Authentication dan `M1_BROWSER_PROBE=1`, buka `/api/m2-browser`. Masukkan kredensial akun sendiri. Halaman menampilkan hasil agregat dan durasi per kelas. Batas pembacaan kampus 105 detik dalam fungsi dengan durasi maksimal 120 detik. Data yang berhasil dibaca sebelum batas waktu tetap dihitung.
3. Cocokkan jumlah kelas, ID unik per kelas, serta status dan tenggat di Moodle. Kelas dengan daftar Moodle valid dan kosong ditandai `complete` dengan nol tugas. Kartu Spada yang belum tertaut ditandai `unlinked`. Kelas yang tidak dapat dibaca ditandai `failed`. Kelas dengan sebagian detail gagal atau status pengumpulan asing ditandai `partial`.

Uji laptop pada 28 November 2026 membaca delapan kelas tertaut dalam 17,786 detik termasuk login dan pembukaan galeri. Pemrosesan tiap kelas tertaut memakan 0,316–4,360 detik. Dari 36 tautan, 30 ID tugas unik terbaca. Sebanyak 21 tugas sudah dikumpulkan, sembilan belum ada pengumpulan, dan empat tidak mencantumkan tenggat. Tiga kelas tertaut berisi nol tugas dan satu kelas belum tertaut. Pada sesi terpisah, pembandingan langsung terhadap HTML Moodle cocok untuk daftar ID di kedelapan kelas serta status pengumpulan, status penilaian, dan tenggat di semua 30 detail. Uji sintetis mencakup draf, status baru, serta halaman login yang dikembalikan sebagai HTTP 200.

**M2 lulus pada 28 November 2026.** Uji Vercel Preview membaca 30 dari 30 tugas unik dalam 36,173 detik. Galeri Spada terbuka setelah 6,710 detik dan pembacaan per kelas tertaut memakan 0,538–8,003 detik. Jumlah tugas per kelas, enam tautan berulang, 21 tugas terkumpul, sembilan tanpa pengumpulan, dan empat tanpa tenggat cocok dengan uji laptop. Satu kelas tercatat belum tertaut. Durasi tersebut diukur pada satu kali sinkronisasi satu akun.

Pembaca M2 menggunakan galeri yang langsung terbuka di Spada dan format topik Moodle yang teramati. Jika daftar kelas atau cakupan halamannya tidak dapat dipastikan, hasil ditandai gagal. Teks tenggat disimpan sebagaimana tampil di Moodle. Konversi zona waktu dan pengelompokan berdasarkan hari menyusul setelah zona sumber dikonfirmasi.

### Menyiapkan M3 di lingkungan uji

1. Gunakan proyek Supabase uji dan terapkan migrasi di `supabase/migrations`. Aktifkan konfirmasi email, matikan pendaftaran mandiri dan login anonim, lalu gunakan undangan di **Authentication → Users**. Setelah mengirim undangan, tambahkan UUID dari akun Auth yang sesuai ke `public.birus_accounts (user_id)` sebagai operator. API memeriksa sesi Auth, konfirmasi email, dan keanggotaan. [Pengaturan Supabase Auth](https://supabase.com/docs/guides/auth/general-configuration) · [Undangan pengguna](https://supabase.com/docs/guides/auth/users#inviting-users)
2. Pada lingkungan server uji, isi `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, dan `SUPABASE_SECRET_KEY`. Buat dua nilai acak terpisah untuk `BIRUS_CREDENTIAL_KEY` dan `BIRUS_WORKER_SECRET`. Kunci kredensial memakai 32 byte acak dalam Base64URL. Set `BIRUS_M3_ENABLED=1` di lingkungan uji setelah migrasi dan Auth siap. Simpan kunci server di penyimpanan rahasia server dan simpan salinan kunci kredensial terpisah dari cadangan database. [Kunci API Supabase](https://supabase.com/docs/guides/getting-started/api-keys)
3. Panggil `GET /api/member` dengan bearer token sesi anggota untuk membaca hasil sendiri. `POST /api/member` menerima JSON dengan `action` bernilai `link`, `refresh`, atau `disconnect`. Aksi `link` menerima `nim` dan `password` dan hanya menyimpan hasil enkripsi setelah identitas dikonfirmasi melalui SIAKAD. `POST /api/sync-worker` memakai bearer token `BIRUS_WORKER_SECRET` dan mencoba mengambil satu pekerjaan yang sudah jatuh tempo. Kedua endpoint memakai `Cache-Control: private, no-store`.
4. Uji dua akun sintetis, termasuk satu ID tugas dengan status pengumpulan berbeda. Jalankan `npm test` dan `npm run typecheck`. Pada PostgreSQL uji kosong, jalankan `psql -X -v ON_ERROR_STOP=1 -f tests/sql/auth-fixture.sql -f supabase/migrations/20261128000100_isolate_members.sql -f tests/sql/m3.sql`. Fixture membuat skema Auth tiruan untuk uji PostgreSQL lokal. Buat cadangan privat dengan `pg_dump`, pulihkan dengan `pg_restore` ke database uji lain, lalu jalankan `tests/sql/restored.sql` pada hasil pemulihan.

Kredensial disegel dengan AES-256-GCM dan diikat ke UUID pemilik. Satu anggota tetap terikat ke sidik berkunci akun kampus yang sama agar daftar lama tidak tercampur saat menghubungkan kembali. Memutus koneksi menghapus kredensial yang dapat didekripsi dan pekerjaan sinkronisasi. Riwayat tugas tetap dapat dibaca oleh pemilik. Pekerja memeriksa izin sewa berkala dan database menolak penyimpanan jika sewa atau koneksi sudah berakhir.

Antrean menggabungkan permintaan ulang per anggota, mengizinkan dua pekerja kampus sekaligus, dan menyimpan progres setelah setiap kelas. Setelah putus jaringan atau pekerja berhenti, percobaan berikutnya melanjutkan kelas yang belum selesai. Pekerja mencoba satu login baru ketika Moodle menampilkan halaman login di tengah pekerjaan. Jika SIAKAD menolak login baru, pemilik perlu menghubungkan akun lagi. Setelah putaran lengkap, pekerjaan berikutnya tersedia setelah 30 menit. Pemanggilan terjadwal dari Vercel mengikuti uji hosting pada milestone berikutnya.

**M3 lulus uji lokal pada 28 November 2026.** PostgreSQL menegakkan isolasi dua akun pada ID tugas yang sama. Dua permintaan bersamaan mengembalikan ID pekerjaan yang sama dan pekerja kedua tidak mengambil pekerjaan aktif. Uji juga memulihkan progres setelah masa sewa berakhir, menolak penyimpanan dari pekerja lama, dan mempertahankan kebijakan isolasi setelah cadangan sintetis dipulihkan. Uji lokal API menggunakan respons Supabase dan LMS sintetis.

**API anggota M3 lulus uji Vercel Preview pada 28 November 2026.** Proyek Supabase uji `biruscraper-m3-test` memiliki RLS aktif pada tiga tabel anggota dan dua tabel privat. Pendaftaran mandiri dan login anonim dinonaktifkan, dengan konfirmasi email tetap aktif. Dua akun sintetis yang dikonfirmasi lewat admin masuk melalui Supabase Auth dan melihat satu ID tugas dengan status berbeda. Dua permintaan pembaruan dari akun A menghasilkan satu ID pekerjaan. Setelah A memutus koneksi, data lama A tetap terbaca, permintaan pembaruan A ditolak, dan B tetap tersambung dengan statusnya sendiri. Uji berjalan lewat `/api/m3-browser` di Preview cabang `feat/m3-isolasi-akun`. Pengiriman undangan email dan sinkronisasi kampus terjadwal belum diuji.

Skema pada proyek uji diterapkan melalui SQL Editor Supabase. Riwayat migrasi CLI belum tercatat di proyek uji tersebut.

| Milestone | Hasil | Kriteria lulus |
|---|---|---|
| M1 · Uji akses dari laptop dan Vercel | Prototipe TypeScript yang sama membaca satu tugas pemilik melalui jalur resmi | Mulai dari laptop dengan sesi kosong, cocokkan identitas, status dan tenggat satu tugas dengan Moodle. Ulangi dari Vercel dan ukur durasi. Buang sesi dan uji login ulang. M1 lulus saat pembacaan dan login ulang berhasil dari Vercel. Jika hasil lokal dan hosting berbeda, catat tahap yang gagal beserta penyebab yang dapat diverifikasi. |
| M2 · Cocokkan semua tugas | Pembaca kelas dan tugas semester aktif | Bandingkan ID unik per kelas dengan LMS saat uji. Periksa tugas terkirim, belum ada pengumpulan, tanpa tenggat, duplikasi, dan kelas belum tertaut. Ukur durasi per kelas dan per akun agar ukuran pekerjaan sesuai batas hosting. Gunakan contoh HTML anonim untuk kasus yang belum ditemukan pada akun uji. |
| M3 · Pisahkan data dan koneksi antaranggota | Login undangan, kebijakan akses PostgreSQL, penyimpanan rahasia, dan antrean per akun | Gunakan dua akun uji dengan data sintetis. Pada aktivitas yang sama, tampilkan “Sudah dikumpulkan” untuk A dan “Belum ada pengumpulan” untuk B. Pastikan A hanya dapat membaca, memperbarui, dan memutus koneksinya sendiri. Dua pemicu pada satu akun menghasilkan satu pekerjaan. Uji putus jaringan, sesi habis, pemulihan antrean, serta cadangan privat. |
| M4 · Uji dasbor di HP dan laptop | Alur masuk, hubungkan akun, daftar tugas, filter, progres, dan status koneksi | Dari kedua perangkat, pemilik bisa menemukan tenggat terdekat, membedakan draf dan tugas terkirim, serta membuka tugas asli. Periksa tampilan sebelum ada data, saat satu kelas tertunda, dan saat pemilik perlu menghubungkan akun kembali. |
| M5 · Uji pemakaian harian dengan teman | Uji coba terbatas berdasarkan undangan | Setelah M3 lulus, satu teman menghubungkan akunnya sendiri. Tutup browser dan periksa hasil dua siklus terjadwal dari HP. Cocokkan tiap dasbor dengan LMS masing-masing. Uji pemulihan saat sesi nyata kedaluwarsa. Pastikan ketika satu anggota memutus koneksi, anggota lain tetap menerima pembaruan dan tidak ada kredensial kampus di log, tabel tugas, atau respons web. |

Versi pertama siap digunakan ketika pemilik bisa membuka satu tautan dari HP, menemukan tugas yang perlu diperiksa, dan mengetahui kapan setiap informasi berhasil dibaca. Pengingat tenggat dan pengumuman kampus dapat ditambahkan sesudah ketepatan data dan pembaruan dari hosting terbukti.
