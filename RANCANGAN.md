# Biruscraper · Rancangan web pribadi

## Hasil yang dituju

Dari HP atau laptop, mahasiswa membuka satu alamat HTTPS untuk melihat tugas apa yang tenggatnya dekat, apakah sudah dikumpulkan, dan kapan statusnya terakhir diperiksa. Server memperbarui data meskipun browser ditutup dan laptop dimatikan. Scraper dan dasbor menggunakan TypeScript tanpa AI.

Mulai dengan akun sendiri, lalu bagikan alamat Biruscraper kepada teman setelah isolasi data antaranggota lulus uji. Setiap mahasiswa memakai akun SIAKAD miliknya untuk membuka dasbor pribadi. Versi pertama membaca aktivitas *Assignment* semester berjalan. Pengembangan berikutnya mengikuti [urutan agenda akademik](#urutan-pengembangan-agenda-akademik).

## Alur pemakaian

1. **Masuk dengan SIAKAD.** Mahasiswa memasukkan NIM dan kata sandi kampus melalui HTTPS. Server mengikuti login resmi SIAKAD dan memeriksa NIM dari sesi kampus sebelum membuka dasbor pemilik. Biruscraper menaruh sesi web dalam cookie aman yang berlaku tujuh hari. Mahasiswa dapat memakai akun SIAKAD yang sama dari HP dan laptop.
2. **Pilih sinkronisasi otomatis.** Saat masuk, mahasiswa dapat menyetujui penyimpanan kredensial secara terenkripsi untuk pembaruan saat browser ditutup. Pilihan ini bisa diaktifkan kemudian dari pengaturan. Masuk ke dasbor saja memberi akses ke riwayat tugas yang sudah tersedia. Setelah sinkronisasi diaktifkan, pembacaan tugas pertama masuk antrean.
3. **Baca hasil pertama.** Server mengikuti jalur SIAKAD → konektor Spada → Moodle. Dasbor menampilkan progres per mata kuliah. Sebelum hasil pertama tersedia, tampilkan “Sedang mengambil tugas” atau alasan proses terhenti. Angka nol hanya ditampilkan setelah kelas berhasil diperiksa.
4. **Buka dasbor sehari-hari.** Data tersimpan langsung terlihat. Setiap tugas memuat judul, mata kuliah, tenggat jika tersedia, status pengumpulan, serta tombol **Buka di LMS**. Tombol membuka halaman asli tugas. LMS dapat meminta pengguna masuk di perangkat tersebut.
5. **Perbarui atau pulihkan koneksi.** Sinkronisasi dijadwalkan setiap 30 menit sebagai interval awal. Tombol **Perbarui sekarang** memicu pekerjaan yang sama. Saat sesi kampus habis, server mencoba login ulang satu kali. Jika perlu tindakan pemilik, dasbor menampilkan **Hubungkan kembali**, alasan, dan hasil terakhir yang tersedia.
6. **Matikan sinkronisasi atau keluar.** Memutus koneksi menghentikan sinkronisasi, menghapus kredensial kampus yang tersimpan, dan membatalkan pekerjaan aktif. Pemilik masih dapat membaca daftar tugas terakhir. Aksi **Keluar** mengakhiri sesi web di perangkat tersebut. Sinkronisasi yang telah diaktifkan dapat berjalan setelah pengguna keluar.

## Beranda untuk HP dan laptop

| Pertanyaan pengguna | Jawaban di layar pertama |
|---|---|
| Apa yang perlu saya cek hari ini? | Tampilkan tugas dengan status “Belum ada pengumpulan” atau “Draf” dalam kelompok **Lewat tenggat**, **Hari ini**, dan **7 hari ke depan**. Kelompok terakhir dimulai besok. Tugas tanpa tenggat tetap dapat ditemukan di **Semua tugas**. |
| Apakah tugas saya sudah masuk? | Tampilkan status dari halaman detail Moodle dan tautan ke tugas. Filter **Sudah dikumpulkan** membantu pengguna memeriksa ulang pengiriman. Status penilaian ditampilkan terpisah. |
| Apakah datanya masih baru? | Tampilkan waktu sinkronisasi lengkap terakhir. Jika hanya sebagian yang berhasil, sebutkan kelas yang tertunda dan waktu terakhir kelas itu berhasil diperiksa. |

Di layar kecil, gunakan daftar yang bisa dibaca tanpa menggulir ke samping. Di laptop, tampilkan informasi yang sama dengan ruang lebih luas. Gunakan tanggal dan jam nyata pada setiap tenggat agar label “Hari ini” tetap bisa diperiksa.

## Komponen dan lingkungan

**Hosting terpilih (opsi 1).** Dasbor Next.js dan scraper TypeScript berjalan di Vercel. PostgreSQL di Supabase menyimpan data, sesi web, dan antrean sinkronisasi per anggota. Mulai dengan paket Vercel Hobby dan Supabase Free, lalu ukur penggunaan nyata. Laptop dipakai untuk pengembangan dan uji pembanding. Penggunaan harian tetap berjalan saat laptop mati setelah akses LMS dan penjadwalan dari Vercel lulus uji.

```text
HP atau laptop → dasbor Next.js di Vercel → verifikasi login resmi SIAKAD
Sesi web dan data pemilik → PostgreSQL di Supabase
Tombol pembaruan atau Vercel Schedules → pekerjaan per akun di PostgreSQL
Fungsi Node.js di Vercel → HTTPS → SIAKAD → Spada → Moodle
Fungsi Node.js di Vercel → hasil per anggota di PostgreSQL → dasbor
```

| Bagian | Pilihan awal |
|---|---|
| Pengembangan dan web | TypeScript, Node.js, dan Next.js dalam satu proyek. Vercel melayani dasbor melalui HTTPS. Halaman pribadi mengambil hasil tersimpan dengan sesi anggota dan tidak memakai cache publik. |
| Scraper | Gunakan modul Node.js yang bisa dijalankan dari laptop dan Vercel. Kelola cookie per akun selama satu pekerjaan, pertahankan verifikasi HTTPS, dan baca HTML dengan Cheerio. Setiap pemanggilan fungsi harus bisa dimulai dari sesi kosong. |
| Hosting dan data | PostgreSQL di Supabase menyimpan kelas, tugas, hasil, dan antrean. Satu jadwal Vercel Schedules membangunkan pemroses untuk akun yang jatuh tempo. Simpan progres per kelas agar pekerjaan yang terputus bisa dilanjutkan. Batasi durasi tiap pemanggilan berdasarkan hasil pengukuran dan masa sewa pekerjaan di antrean. Sediakan cadangan privat dan uji pemulihannya. |
| Akses pribadi | Biruscraper menentukan pemilik setelah memverifikasi identitas SIAKAD. Database menyimpan hash token sesi dan mencari data berdasarkan pemilik sesi tersebut. Row Level Security tetap aktif, dan tabel tugas hanya diakses melalui server. Logout mencabut sesi pada perangkat tersebut. |
| Kredensial kampus | Simpan rahasia tiap anggota secara terenkripsi setelah identitas kampus cocok dan mahasiswa mengaktifkan sinkronisasi otomatis. Satu identitas kampus selalu memakai ID anggota yang sama. Fungsi database untuk tugas, sesi, dan antrean hanya dapat dipanggil lewat server. |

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

1. Terapkan migrasi `supabase/migrations` secara berurutan pada Supabase uji. Migrasi login SIAKAD mempertahankan UUID dan riwayat tugas akun yang sudah tertaut dengan sidik NIM yang sama.
2. Pada lingkungan server uji, isi `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, dan `BIRUS_CREDENTIAL_KEY`. Kunci kredensial memakai 32 byte acak dalam Base64URL. Simpan salinan kunci itu terpisah dari cadangan database karena kunci yang sama dipakai untuk menemukan identitas yang sudah tertaut. Set `BIRUS_CAMPUS_LOGIN_ENABLED=1` setelah migrasi login diterapkan. Untuk menjalankan pekerja, siapkan `BIRUS_WORKER_SECRET` terpisah dan set `BIRUS_M3_ENABLED=1`. [Kunci API Supabase](https://supabase.com/docs/guides/getting-started/api-keys)
3. Kirim `POST /api/member` dari origin dasbor dengan JSON berisi `action: "login"`, `nim`, dan `password`. Set `autoSync: true` jika pemilik menyetujui penyimpanan terenkripsi dan pembaruan otomatis. Respons membuat cookie sesi untuk `GET /api/member` dan aksi `link`, `refresh`, `disconnect`, serta `logout`. Aksi `link` memakai NIM dan kata sandi milik sesi aktif. `POST /api/sync-worker` memakai bearer token `BIRUS_WORKER_SECRET`. Login membatasi percobaan per identitas dan secara keseluruhan sebelum menghubungi SIAKAD.
4. Jalankan `npm test` dan `npm run typecheck`. Pada PostgreSQL uji kosong, jalankan `tests/sql/auth-fixture.sql`, dua migrasi pertama, dan `tests/sql/m3.sql` untuk membuat contoh data lama. Terapkan migrasi login SIAKAD, lalu jalankan `tests/sql/campus-login.sql`. Pengujian itu memeriksa pemulihan data lama, sesi dua akun, logout, batas percobaan, dan antrean.

Di Vercel Preview privat, `/api/campus-login-preview` memakai API anggota dengan sebuah formulir uji. Uji ini memverifikasi login resmi, memuat ulang sesi web, dan mencabut sesi ketika pengguna memilih **Keluar**. Tanpa centang persetujuan, kata sandi hanya dipakai untuk login selama permintaan. Dengan centang, kredensial disegel dan sinkronisasi otomatis aktif. Halaman lalu menampilkan ringkasan agregat dan empat tombol: **Jalankan sinkronisasi**, **Uji sesi Moodle habis**, **Putuskan koneksi**, dan **Keluar**. Kedua tombol sinkronisasi hanya mengambil pekerjaan milik sesi itu melalui `birus_session_claim` dan memerlukan `BIRUS_M3_ENABLED=1`. Uji sesi habis mengembalikan halaman login Moodle tiruan pada pembacaan tugas pertama. Setelah itu pekerja login ulang ke SIAKAD dan Moodle yang asli. Halaman mencatat jumlah login SIAKAD selama pekerjaan.

Migrasi `20261128000400_session_claim.sql` menambahkan klaim per sesi tanpa mengubah perilaku `birus_claim()`. Pada PostgreSQL uji kosong, jalankan `tests/sql/auth-fixture.sql`, keempat migrasi, lalu `tests/sql/session-claim.sql`.

Kredensial disegel dengan AES-256-GCM dan diikat ke UUID pemilik. Satu anggota tetap terikat ke sidik berkunci akun kampus yang sama agar daftar lama tidak tercampur saat menghubungkan kembali. Memutus koneksi menghapus kredensial yang dapat didekripsi dan pekerjaan sinkronisasi. Riwayat tugas tetap dapat dibaca oleh pemilik. Pekerja memeriksa izin sewa berkala dan database menolak penyimpanan jika sewa atau koneksi sudah berakhir.

Antrean menggabungkan permintaan ulang per anggota, mengizinkan dua pekerja kampus sekaligus, dan menyimpan progres setelah setiap kelas. Setelah putus jaringan atau pekerja berhenti, percobaan berikutnya melanjutkan kelas yang belum selesai. Pekerja mencoba satu login baru ketika Moodle menampilkan halaman login di tengah pekerjaan. Jika SIAKAD menolak login baru, pemilik perlu menghubungkan akun lagi. Setelah putaran lengkap, pekerjaan berikutnya tersedia setelah 30 menit. Pemanggilan terjadwal dari Vercel mengikuti uji hosting pada milestone berikutnya.

**M3 lulus uji lokal pada 28 November 2026.** PostgreSQL menegakkan isolasi dua akun pada ID tugas yang sama. Dua permintaan bersamaan mengembalikan ID pekerjaan yang sama dan pekerja kedua tidak mengambil pekerjaan aktif. Uji juga memulihkan progres setelah masa sewa berakhir, menolak penyimpanan dari pekerja lama, dan mempertahankan kebijakan isolasi setelah cadangan sintetis dipulihkan. Uji lokal API menggunakan respons Supabase dan LMS sintetis.

**Bukti Preview awal M3 pada 28 November 2026.** Dua akun sintetis masuk melalui Supabase Auth pada rancangan sebelumnya. Mereka melihat satu ID tugas dengan status berbeda. Dua permintaan pembaruan dari akun A menghasilkan satu ID pekerjaan. Setelah A memutus koneksi, data lama A tetap terbaca, permintaan pembaruan A ditolak, dan B tetap tersambung. RLS aktif pada tiga tabel anggota dan dua tabel privat.

**Revisi login SIAKAD lulus uji lokal.** Verifikasi identitas kampus membuat sesi web tanpa akun email. PostgreSQL mempertahankan riwayat akun lama, memberi akses sesuai pemilik sesi, menolak sesi kedaluwarsa, dan mempertahankan aturan antrean. Kredensial dapat disimpan dalam bentuk terenkripsi dengan pilihan sinkronisasi otomatis.

**Login langsung SIAKAD lulus uji Preview pada 28 November 2026.** Akun kampus pemilik berhasil masuk melalui formulir uji. Setelah halaman dimuat ulang, sesi web tetap aktif. Tombol **Keluar** mengembalikan halaman ke formulir login dan menghapus sesi web dari database. Pemeriksaan database menemukan nol kata sandi tersimpan dan nol pekerjaan sinkronisasi untuk akun ini. Pada Supabase uji, dua sesi sintetis membaca status tugas masing-masing, dua permintaan pembaruan memakai satu ID pekerjaan, dan logout satu akun tidak memutus sesi akun lain. Sinkronisasi otomatis dengan akun kampus nyata belum diuji dalam putaran ini.

**M3 lulus pada 28 November 2026.** Akun kampus pemilik masuk melalui formulir uji Preview dengan persetujuan penyimpanan terenkripsi. Pekerjaan milik sesi tersebut membaca 30 tugas: 21 terkumpul, 9 tanpa pengumpulan, 4 tanpa tenggat, dan satu kelas belum tertaut. Hasil ini sama dengan M2. Pada uji sesi habis, pembacaan tugas pertama menerima halaman login Moodle. Pekerja masuk kembali ke SIAKAD satu kali dan menyelesaikan sinkronisasi. Delapan kelas terbaca lengkap, satu kelas belum tertaut, dan jumlah tugas tetap 30. Setelah koneksi diputus, database menunjukkan status `disconnected`, nol kredensial tersegel, dan nol pekerjaan sinkronisasi. Riwayat 30 tugas tetap tersimpan. Putaran pertama menemukan bahwa sesi Moodle baru mengalihkan halaman tugas ke pendaftaran kelas. Pekerja kini membuka tautan kelas lebih dulu setelah login ulang. Pemanggilan terjadwal dari Vercel diuji pada M5 bersama akun teman.

Skema pada proyek uji diterapkan melalui SQL Editor Supabase. Riwayat migrasi CLI belum tercatat di proyek uji tersebut.

| Milestone | Hasil | Kriteria lulus |
|---|---|---|
| M1 · Uji akses dari laptop dan Vercel | Prototipe TypeScript yang sama membaca satu tugas pemilik melalui jalur resmi | Mulai dari laptop dengan sesi kosong, cocokkan identitas, status dan tenggat satu tugas dengan Moodle. Ulangi dari Vercel dan ukur durasi. Buang sesi dan uji login ulang. M1 lulus saat pembacaan dan login ulang berhasil dari Vercel. Jika hasil lokal dan hosting berbeda, catat tahap yang gagal beserta penyebab yang dapat diverifikasi. |
| M2 · Cocokkan semua tugas | Pembaca kelas dan tugas semester aktif | Bandingkan ID unik per kelas dengan LMS saat uji. Periksa tugas terkirim, belum ada pengumpulan, tanpa tenggat, duplikasi, dan kelas belum tertaut. Ukur durasi per kelas dan per akun agar ukuran pekerjaan sesuai batas hosting. Gunakan contoh HTML anonim untuk kasus yang belum ditemukan pada akun uji. |
| M3 · Pisahkan data dan koneksi antaranggota | Login SIAKAD, sesi web, isolasi data PostgreSQL, penyimpanan rahasia, dan antrean per akun | Gunakan dua akun uji. Pada aktivitas yang sama, tampilkan “Sudah dikumpulkan” untuk A dan “Belum ada pengumpulan” untuk B. Pastikan A hanya dapat membaca, memperbarui, dan memutus koneksinya sendiri. Dua pemicu pada satu akun menghasilkan satu pekerjaan. Uji persetujuan penyimpanan, logout, sesi habis, pemulihan antrean, serta cadangan privat. |
| M4 · Uji dasbor di HP dan laptop | Formulir Masuk dengan SIAKAD, daftar tugas, filter, progres, dan pengaturan sinkronisasi | Dari kedua perangkat, pemilik bisa masuk dengan NIM dan kata sandi, mengaktifkan sinkronisasi, menemukan tenggat terdekat, membedakan draf dan tugas terkirim, serta membuka tugas asli. Periksa tampilan sebelum ada data, saat satu kelas tertunda, dan saat pemilik perlu menghubungkan akun kembali. |
| M5 · Uji pemakaian harian dengan teman | Uji coba terbatas dengan akun SIAKAD masing-masing | Setelah M3 lulus, satu teman masuk dengan akun miliknya dan mengaktifkan sinkronisasi. Tutup browser dan periksa hasil dua siklus terjadwal dari HP. Cocokkan tiap dasbor dengan LMS masing-masing. Uji pemulihan saat sesi nyata kedaluwarsa. Pastikan ketika satu anggota memutus koneksi, anggota lain tetap menerima pembaruan dan tidak ada kredensial kampus di log, tabel tugas, atau respons web. |

Versi pertama siap digunakan ketika pemilik bisa membuka tautan yang sama dari HP maupun laptop, menemukan tugas yang perlu diperiksa, dan mengetahui kapan setiap informasi berhasil dibaca. Pengingat tenggat dapat ditambahkan sesudah ketepatan data dan pembaruan dari hosting terbukti.

### Mengulangi M4

Dasbor Next.js ada di halaman utama. Untuk pengembangan lokal, jalankan `npm ci` dan `npm run dev`. Untuk login nyata di localhost, lingkungan server perlu konfigurasi anggota dan pekerja M3 dari proyek uji, yang dapat disimpan di `.env.local`. Terapkan migrasi tenggat setelah empat migrasi M3. Vercel menjalankan `npm run build` dan menyajikan berkas statis dari `web/out`. Data pribadi diambil melalui sesi pada `/api/member`. Tombol pembaruan dan antrean login membangunkan pekerja milik sesi melalui `/api/member-sync`.

Uji browser `npm run test:ui` menjalankan alur yang sama pada viewport laptop 1440 × 960 dan HP 390 × 844, memakai Chrome serta data sintetis. Jalankan juga `npm test`, `npm run typecheck`, dan `npm run build`. Untuk uji hosting, bandingkan judul, tenggat, dan status akun uji dengan halaman tugas Moodle.

Pada uji baca lokal 28 November 2026, 23 dari 30 tugas memiliki waktu yang cocok antara teks detail dan peristiwa kalender Moodle untuk ID tugas yang sama. Tiga tenggat ditampilkan sesuai teks sumber dengan keterangan “Tenggat perlu diperiksa”, dan empat tugas tidak memiliki tenggat. Pemindaian berlangsung 28,6 detik. Data dari sinkronisasi sebelum M4 tetap terbaca dan dapat diperiksa dengan pembaruan berikutnya.

**Uji akun pemilik di Preview M4 pada 28 November 2026.** Deployment `563ad06` membuka riwayat dari M3 setelah login SIAKAD tanpa izin penyimpanan kata sandi. Memuat ulang halaman mempertahankan sesi. “Semua tugas” memuat 30 tautan Moodle unik. Filter menunjukkan 21 tugas sudah dikumpulkan dan 9 belum ada pengumpulan. Pencarian menemukan satu tugas pembanding. Judul, status pengumpulan, dan teks tenggatnya cocok dengan detail Moodle yang dibaca melalui sesi kampus baru.

Agenda yang sama menampilkan sembilan tugas yang perlu diperiksa pada viewport laptop 1440 × 960 dan HP 390 × 844 tanpa gulir horizontal. Alur persetujuan, pembaruan sebagian, dan koneksi ulang juga lulus uji dengan data sintetis pada kedua ukuran layar.

**M4 lulus di Preview pada 28 November 2026.** Setelah pemilik mengizinkan penyimpanan kredensial terenkripsi, sinkronisasi pertama dari dasbor selesai pukul 22.53 WIB. Tombol **Perbarui sekarang** menjalankan pembaruan kedua yang selesai pukul 22.54 WIB. Kedua pembaruan menghasilkan 30 tugas, dengan 21 sudah dikumpulkan dan 9 belum ada pengumpulan. Dari 30 tugas, 23 tenggat terverifikasi terhadap kalender Moodle, tiga hanya memiliki teks tenggat, dan empat tanpa tenggat. Waktu pada tugas pembanding ditampilkan dalam WIB dan cocok dengan Moodle. Koneksi tetap aktif sesuai pilihan pemilik. Pembaruan terjadwal saat browser ditutup masuk ke M5.

### Uji M5 di Preview

Jadwal `birus-member-sync` memanggil fungsi privat Vercel setiap 15 menit pada zona Asia/Jakarta. Paket Hobby dapat menggeser waktu mulai sampai 15 menit. Setelah pembaruan berhasil, antrean menunggu setidaknya 30 menit sebelum akun itu kembali memenuhi syarat. Satu pemicu dapat memproses sampai dua pekerjaan yang siap. Batas dua pekerja, penguncian akun, dan percobaan ulang tetap di PostgreSQL. [Batas Vercel Schedules](https://vercel.com/docs/schedules/limits)

1. Pada Preview cabang M5, gunakan proyek Supabase uji dengan skema M4. Siapkan `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, dan `BIRUS_CREDENTIAL_KEY` yang sesuai dengan data terenkripsi proyek itu. Set `BIRUS_CAMPUS_LOGIN_ENABLED=1`, `BIRUS_M3_ENABLED=1`, dan `BIRUS_M5_ENABLED=1`, lalu deploy. Untuk menguji akun yang sudah terhubung, gunakan kunci identitas yang sama.
2. Di Vercel **Schedules**, pilih cabang Preview M5. Jalankan **Run now** untuk memastikan fungsi privat bekerja. Setelah itu aktifkan jadwal untuk jendela uji. Vercel memulai jadwal statis Preview dalam keadaan nonaktif. [Lingkungan dan siklus deployment Vercel Schedules](https://vercel.com/docs/schedules/concepts#environments)
3. Masing-masing peserta masuk dengan akun SIAKAD sendiri dan memberi izin sinkronisasi. Tutup browser. Periksa dua pembaruan lengkap yang dipicu jadwal untuk masing-masing akun, lalu cocokkan satu tugas di tiap dasbor dengan Moodle miliknya. Catat waktu dan hasil dari riwayat Vercel. Setelah satu peserta memutus koneksi, periksa pembaruan berikutnya pada akun yang masih terhubung dan riwayat pada akun yang sudah diputus.

Untuk menghentikan uji, nonaktifkan jadwal Preview. Pemilik dapat memutus koneksi dari pengaturan akun untuk menghapus kredensial tersimpan. Jadwal M5 tidak memerlukan perubahan skema database setelah migrasi M4.

**Uji jadwal untuk akun pemilik lulus pada 29 November 2026.** Vercel memulai dua pembaruan otomatis saat dasbor ditutup, masing-masing pukul 08.02.35 dan 08.47.35 WIB. Supabase mencatat pembaruan lengkap pada 08.03.49 dan 08.48.46 WIB. Setiap putaran menghasilkan 30 tugas. Pada putaran kedua, seluruh tugas diperiksa ulang, dengan 22 sudah dikumpulkan, delapan belum ada pengumpulan, dan 23 tenggat terverifikasi. Jadwal Preview dinonaktifkan setelah putaran kedua. Uji dengan peserta kedua masih perlu dilakukan memakai akun SIAKAD miliknya sendiri.

## Urutan pengembangan agenda akademik

Beranda **Hari ini** menampilkan kelas berikutnya, tugas yang perlu dikerjakan, dan kuis yang segera tutup. Kalender menampilkan agenda beberapa hari atau minggu ke depan. Presensi, KRS, dan nilai tampil di halaman **Akademik**.

### 1. Verifikasi sumber untuk satu kelas

- Cari jadwal semester aktif di SIAKAD mahasiswa atau sumber resmi jurusan. Catat bagaimana prodi dan kelas dikenali, serta bagaimana revisi jadwal diterbitkan. Jadwal JTI dari semester sebelumnya bisa dipakai untuk mengenali format. [Contoh jadwal JTI](https://jti.polinema.ac.id/information/pengumuman-jadwal-perkuliahan-semester-genap-tahun-akademik-2025-2026-jurusan-teknologi-informasi/)
- Buka satu kuis dari akun mahasiswa dan catat di mana jam buka, jam tutup, serta status pengerjaan muncul. Pembaca yang ada sudah membuka halaman kelas dan kalender Moodle untuk tugas. [Pemindaian kelas](src/m2.ts) · [Pembaca kalender Moodle](src/deadlines.ts)
- **Selesai jika** tersedia contoh data yang sudah disamarkan atau catatan bahwa sumber belum bisa dibaca konsisten. Mulai tahap jadwal jika sumbernya siap. Jika jadwal belum siap dan sumber kuis tersedia, kerjakan tahap kuis lebih dulu.

#### Hasil verifikasi 30 November 2026

- **Jadwal SIAKAD siap untuk uji satu kelas.** Menu **Akademik → Jadwal Perkuliahan** memuat label kelas dan tahun akademik **2026/2027 Ganjil**. Tabel `#mytable` langsung memuat 9 baris di respons HTML, dengan kolom hari, rentang jam, kode mata kuliah, nama mata kuliah, dan dosen. Ruang, jadwal ujian, dan penanda revisi belum terverifikasi dari halaman ini. [SIAKAD Polinema](https://siakad.polinema.ac.id/)
- Contoh baris dengan nilai pengganti sesuai format yang terbaca adalah `Senin | 08:00 - 09:40 | MK000 | Mata Kuliah Contoh | Dosen Contoh`. Jam dibaca sebagai waktu kampus di WIB. Label kelas dan tahun akademik dibaca dari halaman yang sama dengan jadwal.
- **Moodle menyediakan waktu tutup kuis.** Empat halaman informasi kuis di tiga kelas yang diperiksa menampilkan waktu tutup di `.quizinfo`, dengan pola `This quiz closed on <hari>, <tanggal>, <jam AM/PM>`. Tiga halaman juga memuat baris percobaan pada tabel `.quizattemptsummary`. Keempat kuis sudah tutup. Waktu buka, pemetaan status percobaan, dan zona waktu teks Moodle masih perlu dicocokkan saat mengerjakan tahap kuis. [Pengaturan waktu kuis Moodle](https://docs.moodle.org/502/en/Quiz_settings)
- **Lanjut ke tahap 2.** Gunakan jadwal mingguan SIAKAD dari akun mahasiswa sebagai sumber awal **Hari ini**. Tampilkan hari, jam, dan mata kuliah berikutnya. Tambahkan ruang, jadwal ujian, dan penanganan revisi setelah tersedia contoh resmi yang bisa diverifikasi.

### 2. Tampilkan jadwal kuliah dan ujian

- Mulai dari jadwal mingguan satu kelas. Tampilkan jam, mata kuliah, dan ruang atau tautan kelas di **Hari ini**. Tambahkan jadwal ujian dan revisi ketika sumber resmi mencantumkan kelas yang terdampak dan waktu berlakunya.
- **Selesai jika** jadwal satu minggu untuk kelas uji cocok dengan sumber, kelas berikutnya tampil benar di HP, dan jadwal yang direvisi tampil satu kali dengan jam atau ruang terbaru.

#### Jadwal mingguan di agenda

- Sinkronisasi akun membaca jadwal SIAKAD dan menyimpan satu versi jadwal per mahasiswa. Jadwal terbaru menggantikan seluruh versi lama. Jika halaman gagal dibaca, agenda menampilkan data terakhir beserta waktu pemeriksaannya.
- Panel **Kuliah berikutnya** memakai jam WIB. Mahasiswa juga bisa membuka jadwal mingguan dan halaman resmi SIAKAD. Ruang dan tautan kelas tampil jika tersedia. Pada akun uji, 9 dari 9 baris cocok dengan SIAKAD. Kolom tautan di akun tersebut hanya mengarah ke beranda SIAKAD, sehingga panel menyediakan tautan ke halaman jadwal.
- Jadwal ujian dan perubahan yang hanya berlaku untuk pertemuan tertentu masih menunggu sumber resmi yang mencantumkan kelas dan tanggal. Uji revisi jadwal mingguan memakai data sintetis.
- Terapkan migrasi `20261130000100_weekly_schedule.sql` sebelum menjalankan versi pekerja ini di lingkungan yang memakai Supabase.

### 3. Masukkan kuis Moodle ke agenda

- Tampilkan jam buka dan tutup, tautan ke kuis, serta status pengerjaan yang tersedia untuk akun tersebut. Kuis yang belum bisa diakses menampilkan jam buka jika tercantum. Status yang belum terbaca tampil sebagai **Status belum diketahui**. [Pengaturan waktu kuis Moodle](https://docs.moodle.org/502/en/Quiz_settings)
- **Selesai jika** agenda menampilkan tugas dan kuis bersama, waktu tutup cocok dalam WIB, dan kuis yang belum buka, sedang buka, serta sudah dikerjakan tampil sesuai sumber. Gunakan data sintetis untuk keadaan yang belum muncul di akun uji.

**Hasil uji baca Moodle, 30 November 2026**

- Empat kuis ditemukan pada akun uji. Semua waktu tutup cocok dengan kalender Moodle dalam WIB. Tiga kuis memiliki percobaan yang sudah selesai dan satu tidak menampilkan status percobaan.
- Keempat kuis sudah tutup. Status belum dibuka, sedang dibuka, dan waktu yang belum terverifikasi menggunakan contoh sintetis dalam uji lokal.
- [Migrasi kuis](supabase/migrations/20261130000200_moodle_quizzes.sql) menyimpan metadata kuis per pemilik sesi. Agenda menampilkan kuis aktif dan yang akan dibuka, serta menyediakan riwayat kuis tertutup.

### 4. Tambahkan kalender akademik

- Ambil periode UTS/UAS, libur, dan tenggat daftar ulang dari kalender resmi semester aktif. Tampilkan periode ujian di kalender, lalu gunakan rincian jam dan ruang dari jadwal kelas ketika tersedia. [Kalender akademik JTI](https://jti.polinema.ac.id/kalender-akademik/)
- **Selesai jika** tanggal awal dan akhir cocok dengan sumber, kalender menampilkan semester yang benar, dan revisi menggantikan entri lama.

**Kalender Polinema 2026/2027**

- Agenda menampilkan kegiatan terdekat atau yang sedang berlangsung. Periode UTS, UAS, remedial, libur, dan daftar ulang mahasiswa lama dapat dilihat per semester. Hari libur ditampilkan sesuai kalender Polinema. [Kalender resmi Polinema](https://www.polinema.ac.id/akademik/mahasiswa/kalender-akademik/)
- Dokumen resmi berbentuk pindai. Tanggal diperiksa dari PDF revisi dan disimpan sebagai satu [berkas kalender](src/academic-calendar.json). Dokumen berisi periode kampus. Rincian jam dan ruang ujian per kelas masih menunggu sumber resmi.
- Jalankan `npm run calendar:check` untuk memeriksa tautan dan isi PDF. Saat ada revisi, cocokkan tanggal dan ganti isi berkas kalender dengan satu versi terbaru, lalu jalankan pemeriksa sumber dan build.

### 5. Tambahkan presensi dan status KRS

- Periksa menu akun mahasiswa dan mulai dari data yang tersedia. Tampilkan ringkasan presensi per mata kuliah dan status validasi KRS semester aktif sesuai catatan SIAKAD, dengan waktu terakhir diperiksa.
- **Selesai jika** ringkasan cocok dengan SIAKAD, data gagal dibaca bisa dibedakan dari catatan kosong, dan uji dua akun memastikan masing-masing hanya melihat datanya sendiri.

**Hasil uji SIAKAD, 30 November 2026**

- Menu Presensi menyediakan rekap durasi alpa, izin, dan sakit. Pembaca memilih semester aktif dari jadwal, menjumlahkan durasi per mata kuliah, dan mencocokkan total dengan tabel SIAKAD. Akun uji menampilkan catatan untuk dua mata kuliah pada 2026/2027 Ganjil.
- Menu KRS menampilkan periode cetak 10 Agustus–14 September 2026. Status validasi belum terlihat di akun uji. Agenda menampilkan periode cetak dan status yang belum dapat dikonfirmasi.
- [Migrasi data akademik](supabase/migrations/20261130000300_student_academics.sql) menyimpan rekap per pemilik sesi. Jika salah satu sumber gagal dibaca, rekap terakhir dari sumber tersebut tetap tampil beserta waktu pemeriksaannya.

### 6. Tambahkan nilai dan KHS

- Tampilkan nilai yang sudah terlihat di SIAKAD dan ringkasan KHS per semester. Gunakan IPS atau IPK resmi jika tercantum dan sertakan tautan ke sumber. [Pedoman layanan akademik Polinema](https://helpakademik.polinema.ac.id/download/BUKU-PEDOMAN-LAYANAN-AKADEMIK.pdf)
- **Selesai jika** nilai yang belum terbit, nilai E, dan semester yang berbeda tampil sesuai sumber, serta hasil uji dua akun menunjukkan data tetap pribadi.

## Lampiran tugas · Milestone 1

- Buka **Detail tugas** pada kartu agenda untuk membaca instruksi dan memilih lampiran. Biruscraper memakai koneksi SIAKAD yang aktif untuk membuka tugas Moodle milik sesi tersebut dan mengirim file langsung ketika diminta.
- Terapkan [migrasi akses lampiran](supabase/migrations/20261202104049_assignment_access.sql) sebelum merilis endpoint `/api/assignment`. Jalankan [uji akses dua akun](tests/sql/assignment-access.sql) pada PostgreSQL uji setelah seluruh migrasi terpasang.
- Uji baca akun mahasiswa Polinema berhasil menampilkan instruksi dan mengunduh satu lampiran 215.665 byte dengan SHA-256 yang sama dengan file dari Moodle. Akses ke halaman kunci Web Services tidak tersedia untuk akun uji. Tugas khusus uji pengumpulan masih perlu dikonfirmasi sebelum tahap pengumpulan.

## Materi dan tugas per mata kuliah · Milestone 2

- Menu **Materi** membaca daftar topik kelas saat dibuka dan mempertahankan urutan aktivitas Moodle, termasuk tugas di antara materi. File dapat diunduh per item. Folder dapat dibuka untuk memilih file, dan tautan meneruskan pengguna ke sumber di Moodle.
- **Cek tugas dalam file** mencari cuplikan di PDF yang punya teks, DOCX, dan PPTX hingga 12 MB. Untuk PDF dan PPTX panjang, pemeriksaan mengutamakan 24 halaman atau slide terakhir. Cuplikan menyertakan nomor halaman atau slide bila tersedia. PDF hasil pindai perlu dibaca dari file asli.
- Uji baca mencocokkan urutan aktivitas pada delapan kelas Moodle Polinema. Satu unduhan materi 105.388 byte cocok dengan file sumber. Satu modul asli menghasilkan cuplikan kemungkinan instruksi di halaman 19 dan 20.
- Terapkan [migrasi akses isi mata kuliah](supabase/migrations/20261202111550_course_content_access.sql) sebelum merilis endpoint `/api/course-content`. [Uji akses dua akun](tests/sql/course-content-access.sql) memeriksa kepemilikan kelas, pemutusan koneksi, dan pencabutan sesi.

## Pengingat Telegram

- Mahasiswa menautkan chat dari **Akun → Pengingat Telegram**. Dasbor membuat kode acak 256 bit yang berlaku 10 menit, dan database hanya menyimpan hash SHA-256-nya. Kode dikirim ke bot lewat tautan `t.me/<bot>?start=<kode>`. Satu chat hanya terhubung ke satu akun. Menautkan chat yang sama dari akun lain memindahkan chat itu.
- Webhook `/api/telegram` memeriksa header `X-Telegram-Bot-Api-Secret-Token`, hanya melayani chat pribadi, dan membalas langsung di respons webhook. Gangguan database tetap dijawab 200 agar Telegram tidak mengirim ulang pembaruan.
- Jadwal `birus-member-sync` mengklaim pengingat `24h` atau `3h` dengan menyisipkan baris unik per akun, item, tenggat, dan jenis pengingat. Pengiriman ulang jadwal tidak menggandakan pesan. Tenggat yang dipindahkan dosen diingatkan lagi. Kegagalan sementara dan batas kirim 429 melepas klaim agar dicoba pada putaran berikutnya. Chat yang memblokir bot (403) dilupakan.
- Perintah `/tugas`, `/hariini`, `/besok`, dan `/status` memanggil `birus_telegram_digest(chat_id)`. Fungsi itu hanya membaca: tenggat tugas dan kuis yang belum dikirim dalam 7 hari, jadwal mingguan terakhir, dan status akun milik chat yang tertaut. Chat yang belum tertaut mendapat `null`. Hari dihitung menurut WIB. Balasan berupa teks biasa, dipotong di bawah 4096 karakter, dan selalu mencantumkan waktu pemeriksaan data.
- Terapkan [migrasi pengingat Telegram](supabase/migrations/20261203090000_telegram_reminders.sql), lalu jalankan [uji pengingat dua akun](tests/sql/telegram-reminders.sql) setelah `tests/sql/auth-fixture.sql` dan seluruh migrasi. Pengujian itu memeriksa kode kedaluwarsa, isolasi status, urutan klaim, pelepasan klaim, tenggat yang dipindahkan, dan perpindahan chat antarakun.
