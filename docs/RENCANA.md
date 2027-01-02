# RENCANA — Infarm 360° Portal

Status terkini, pekerjaan yang masih harus dikerjakan, ide opsional, dan catatan operasional per periode.
Riwayat yang sudah selesai ada di [CHANGELOG.md](CHANGELOG.md). Cara teknis ada di [TEKNIS.md](TEKNIS.md).
Panduan pemakaian ada di [PANDUAN.md](PANDUAN.md).

Tanda: ⬜ belum · 🔄 sebagian · 🔑 butuh tindakan pemilik app (akses dashboard, kredensial, atau keputusan).

---

## 1. Status terkini (per 2026-10-16)

- Aplikasi **live dan dipakai**. Laporan **Q3 2026** sudah **Final** (53 dari 55 pegawai; 2 pegawai tanpa
  laporan) dan email rilis laporan sudah dikirim ke pegawai — semuanya **sebelum** rilis Q3 dipasang.
- Production berjalan dari branch `main`. Sejak 2026-10-16 `main` **dilindungi**: perubahan hanya lewat PR yang
  lulus pemeriksaan otomatis. Setiap PR yang masuk `main` langsung disusul PR "sinkron main → dev".
- **Rilis Q3 sudah di production sejak 2026-10-16** (pemilik memutuskan merge), **setelah** laporan Q3 Final dan
  diumumkan ke pegawai. Isinya:
  - perbaikan audit kode gelombang 1, 2, dan 2b, termasuk **kunci laporan Final** (lihat §2). Berlaku juga untuk
    laporan Q3 yang sudah Final: mengubah datanya harus lewat **Buka Kembali (ke Draf)** per pegawai;
  - nama penilai tidak lagi terkirim ke browser di tampilan HRD;
  - layar **Review Penilaian** sebelum mengirim penilaian;
  - **Mode Maintenance** (belum diaktifkan, lihat §2);
  - filter **Divisi** di Monitoring & Audit KPI;
  - perbaikan halaman Laporan Kinerja Tim dan Monitor, penyeragaman tampilan;
  - 4 PDF panduan dengan nomor versi `2026-10-01` (**apa adanya**, lihat §2).
  Semua perubahan database **0001–0052** terpasang di staging dan production (0048 & 0049 dijalankan pemilik
  2026-10-16).
- Setelah rilis (2026-10-16): huruf **kembali ke font bawaan perangkat** (rilis sempat membuat huruf rancangan
  Montserrat termuat sehingga teks melebar) dan pemberitahuan "Aplikasi baru saja diperbarui" pindah ke atas tengah.
- Langkah uji tambahan rilis (bagian 16–21 [UJI-RILIS-Q3.md](UJI-RILIS-Q3.md)) **belum dijalankan**. Kini diuji
  di Preview `dev` (isinya sama dengan production, memakai database staging).
- 🔑 Pesan perubahan untuk HRD **belum dikirim**: [PESAN-HRD-RILIS-Q3.md](PESAN-HRD-RILIS-Q3.md). Tidak mendesak
  (Q3 sudah Final), tetapi sebaiknya sebelum HRD perlu mengoreksi laporan Q3 atau memulai siklus Q4.
- **Sudah langsung di production sebelum rilis Q3** (dirilis lebih awal, keputusan pemilik):
  - 2026-10-13: **Impor Ringkasan dari Excel** dan **format ringkasan** (tebal/poin). Belum dicoba dengan data nyata.
  - 2026-10-14: **Unduh PDF pegawai membuka folder Google Drive** (Folder Laporan).
  - 2026-10-15: **ukuran tabel tetap**, **Email Rilis Laporan**, **kokpit Review & Finalisasi 3 langkah**.
  - 2026-10-16: tombol Finalisasi yang nonaktif **menyebut sebabnya**, **pesan bila aksi gagal tersimpan**
    (dan nama pegawai di log finalisasi massal), **Riwayat Laporan**.
  - Perubahan database **0050, 0051, 0052** sudah terpasang di **staging dan production** (2026-10-16).
  - Fitur 15–16 Oktober **belum diuji di staging**; sudah berjalan di production.
- **Uji rilis Q3 dijalankan 2026-10-15** di database staging: 53 langkah lulus, 0 gagal.

---

## 2. Harus dikerjakan

### Rilis & operasional
- 🔑⬜ **Perbaikan audit 2027-01-02** (pemulihan backup, pengetatan akses penilaian, simpan ringkasan & tim, sandi akun contoh; belum dirilis):
  - 🔑 jalankan perubahan database **0079** lalu **0080** di staging, jalankan pemeriksaan hak akses, lalu coba;
  - 🔑 ganti sandi akun contoh yang sudah ada di staging;
  - 🔑 saat rilis: backup, jalankan 0079 lalu 0080 di production, baru kodenya dirilis;
  - 🔑 beri tahu HRD: impor ringkasan tidak lagi menghapus isian yang tidak tercantum, dan penilaian sendiri tidak bisa dipaksa selesai;
  - perbarui halaman Notion terkait saat rilis.
- 🔑⬜ **Akun Administrator Sistem** (2027-01-02, di `dev`, belum dirilis). Langkah di [TEKNIS.md](TEKNIS.md) §3.8:
  - 🔑 jalankan perubahan database **0078** di staging, buat akunnya, lalu coba;
  - 🔑 nyalakan verifikasi 2 langkah di Gmail-nya, dan beri tahu HRD serta Direksi bahwa akun ini ada;
  - 🔑 saat rilis: Google sudah aktif di production, jalankan 0078, buat akunnya, baru kodenya dirilis;
  - 🔑 sesudahnya HRD mengganti sandi akun HRD yang dulu dipakai bersama;
  - ⬜ saat rilis: perbarui panduan HRD di Notion (saringan "Dilakukan oleh" di Log Aktivitas) dan Daily Report.
- 🔑🔄 **Aturan Penulisan Ringkasan** (dirilis 2026-12-31): tabelnya sudah ada di staging dan production, dan HRD sudah mengunggah aturan
  versi 1. Claude wajib memakai aturan terbaru, menunggu semua penilaian wajib pegawai masuk, dan bertanya dulu bila penilaian opsional
  belum masuk. Sisa: 🔑 putuskan dua tambahan aturan yang diusulkan Claude (penilai hanya satu orang; Kesimpulan boleh menyebut KPI).
  Panduan Notion untuk HRD belum memuat menu ini (Koneksi Claude masih uji coba).
- 🔑⬜ **Setelah rilis 2026-12-26** (istilah "supervisor", peran Manager, Direksi bisa dilaporkan; perubahan database 0074 & 0075 sudah di production):
  - 🔑 pasangkan manager di Kelola Pegawai, dan periksa pegawai yang kolom Atasannya kosong (kini langsung ke Direksi);
  - ✅ panduan Notion 2A–2G sudah disesuaikan (2026-12-28) dan dicatat di Daily Report;
  - ⬜ Notion: Peta Aplikasi, Bab 1, dan Bab 2 masih memakai istilah lama ("SPV");
  - 🔑 terbitkan halaman Notion **Panduan Manager** (2G) ke web;
  - ⬜ ambil ulang gambar layar yang usang: pop-up Laporkan Pelanggaran, Laporan Saya, Laporan Pelanggaran, menu samping, "Mode SPV", "Rilis ke SPV";
  - 🔑 beri tahu HRD bahwa akses baca laporan pelanggaran sudah berakhir; laporan lama dilanjutkan Direksi.
- 🔑🔄 **Masuk dengan Google** (2026-12-24, kodenya sudah di production). Langkah di [TEKNIS.md](TEKNIS.md) §3.6:
  - 🔑 backup, lalu jalankan perubahan database **0073** di production bila belum;
  - 🔑 isi alamat Kebijakan Privasi di Google Cloud Console, publikasikan, baru nyalakan Google di Supabase;
  - 🔑 pastikan email tiap pegawai di Kelola Pegawai sama dengan Gmail yang dipakainya;
  - perbarui PANDUAN dan halaman Notion per peran (bagian cara masuk, ambil ulang gambar halaman login), lalu umumkan ke pegawai;
  - nanti, setelah hampir semua pegawai masuk lewat Google: tutup login sandi dan hapus daftar nama di halaman login. Yang harus
    diputuskan saat itu: pegawai tanpa akun Google (menyambungkan Claude sudah bisa lewat Google sejak 2026-12-29).
- 🔑🔄 **Tugas penilaian 360° di Infarm Task Manager** (dirilis 2026-12-28, sambungan production sudah diuji). Langkah pasang di [TEKNIS.md](TEKNIS.md) §3.7.
  Tampil di bagian "Dari Infarm 360" yang hanya dilihat pemiliknya: kemajuan dan deadline, tanpa nama. Hilang saat form ditutup. Sisa:
  - 🔑 samakan email 3 pengguna di kedua website asli;
  - 🔑 saat form Q4 dibuka: pastikan pengingatnya muncul dengan angka yang benar.
- 🔑🔄 **Pengetatan keamanan** (kodenya dirilis 2026-12-26; perubahan database **0066** sudah di production sejak 2026-12-21).
  Sisa: buka halaman utama tiap peran di production.
- 🔑🔄 **Bidang Koordinator** (2026-11-19, di `dev`, belum dirilis): perubahan database **0065** sudah terpasang di staging
  dan production (2026-12-21). Setelah kodenya dirilis, HRD boleh mengisi bidang tiap koordinator (keterangan saja).
- 🔑⬜ **PDF Pegawai** (2026-11-17, di `dev`, belum dirilis): jalankan perubahan database **0063** di staging lalu
  production (tanpa itu PDF tetap jalan dengan jadwal bawaan, hanya simpan pengaturan yang "belum aktif"). Uji di
  Preview: cetak satu laporan Final ke PDF dan bandingkan dengan templat HRD (pemotongan halaman, warna, nomor halaman).
  HRD perlu mengisi Kesimpulan per pegawai sebelum mencetak.
- 🔑⬜ **Sisa audit kalimat (v2, 2026-11-17).** Perubahan "Ubah" versi 2 sudah di `dev` (menggantikan versi 1). Sisa: 🔑 31 usulan "Tanya HRD" (nama
  kelas 4-Box, kategori lama, HRD Review/No Score, alasan Ajukan Penilaian, panduan skala BARS, teks Kerahasiaan) menunggu
  jawaban HRD; 🔑 putuskan apakah sandi yang diatur HRD wajib minimal 8 karakter seperti ganti sandi sendiri (sekarang 6).
  Gambar layar Notion yang menampilkan nama menu lama perlu diambil ulang.
- 🔑⬜ **Panduan pindah ke Notion per peran** (keputusan pemilik 2026-11-06). Kartu Panduan, penanda PANDUAN, lampiran PDF
  di email Undangan, dan 4 berkas PDF lama sudah dihapus dari `dev` agar pegawai tidak memakai panduan yang salah. Rilisnya
  ikut rilis menuju Q4 (keputusan pemilik), jadi sampai itu production masih memakai yang lama. Halaman Notion tiap peran
  sudah ada, dan kartu **Panduan Saya** di Akun Saya sudah dipasang di `dev` (2026-11-12). Sisa: 🔑 bagikan halaman
  "Panduan Pengguna" di Notion ke web (hanya halaman itu beserta isinya, **bukan** halaman induk yang memuat catatan
  internal), lalu coba buka tautannya dari akun pegawai yang tidak punya akun Notion. Revisi 4 PDF tidak jadi dikerjakan.
- 🔑🔄 **Rilis Q3** — sudah di production (2026-10-16), 0048 & 0049 terpasang. Sisa:
  - 🔑 kirim [PESAN-HRD-RILIS-Q3.md](PESAN-HRD-RILIS-Q3.md) ke HRD (dan bagian untuk SPV/Koordinator & pegawai);
  - 🔑 jalankan bagian 16–21 [UJI-RILIS-Q3.md](UJI-RILIS-Q3.md) di Preview `dev` (staging);
  - setelah selesai: hapus UJI-RILIS-Q3.md dan PESAN-HRD-RILIS-Q3.md, catat hasilnya di CHANGELOG.
- 🔑⬜ **Aktifkan Mode Maintenance.** Langkah A–C di [TEKNIS.md](TEKNIS.md) §3.3:
  - ✅ A. Rilis Q3 (`dev` → `main`) — 2026-10-16.
  - ⬜ B. Siapkan saklar di dashboard Vercel dan kode rahasia developer, lalu deploy ulang sekali. **Dijadwalkan
    pemilik setelah 20 Oktober 2026.**
  - ⬜ C. Uji coba sekali di luar jam pengisian penilaian.
  - Setelah A–C beres, langkah D dipakai setiap kali perlu maintenance.
- 🔄 **Layar "Review Penilaian" sebelum kirim** — sudah di production (2026-10-16) dan tercatat di
  [PANDUAN.md](PANDUAN.md) §2.2. Sisa: uji di staging dan HP (bagian 19 UJI-RILIS-Q3).
- 🔑🔄 **Folder Laporan (Drive).** Perubahan database **0050** sudah terpasang di staging dan production
  (2026-10-16) dan kodenya sudah di production. Sisa: HRD menyiapkan folder + berbagi per pegawai dan mengisi
  tautannya (SOP di [PANDUAN.md](PANDUAN.md) §5.1). Tanpa tautan, pegawai melihat "PDF belum tersedia".
- ✅ **Riwayat Laporan** — perubahan database **0052** terpasang di staging dan production (2026-10-16). Setiap
  perubahan ACC, status, dan Skor Akhir sejak itu tercatat dan bisa dilihat HRD di panel Riwayat Laporan.
  Dipakai mulai kuartal berikutnya; kejadian sebelum 0052 tidak ditampilkan (keputusan pemilik 2026-10-16).
- 🔑🔄 **Email Rilis Laporan.** Perubahan database **0051** terpasang di staging dan production (2026-10-16).
  Sisa, per periode: unggah dua gambar pendamping di dialog Email Rilis Laporan, kirim uji ke email sendiri, baru
  kirim ke pegawai (SOP di [PANDUAN.md](PANDUAN.md) §5.9). Butuh tautan folder tiap pegawai terisi.
- 🔑🔄 **Email Rilis terjadwal** (permintaan HRD) — **sudah di production** (ikut rilis 2026-11-03). HRD mengatur
  tanggal & jam di dialog Email Rilis; email terkirim sendiri (±30 menit). Penerima dan isi dikunci saat
  menjadwalkan; bisa diubah/dibatalkan sebelum mulai terkirim. Sisa:
  - ✅ perubahan database **0053** terpasang di staging dan production (dicek pemilik 2026-11-09);
  - ✅ kode rahasia sudah dipasang pemilik di Vercel (Production & Preview) dan GitHub (2026-11-03);
  - 🔑 di Preview: uji isi & syarat email lewat **Kirim sekarang** (inti pengiriman sama dengan jadwal). Jadwal di
    Preview tidak berjalan sendiri — pemicu GitHub hanya memanggil production dan hanya dari `main` (keputusan pemilik:
    tidak menambah pemicu untuk Preview);
  - 🔑 uji pemicu sekali di production (Actions → Email Rilis Terjadwal → Run workflow), lalu jadwalkan ke akun
    sendiri dari UI untuk memastikan terkirim otomatis.
- 🔑 **Laporkan Pelanggaran** (dulu "Catatan di Luar Pemetaan", untuk Q4 2026). Versi baru (keputusan pemilik
  2026-11-10) sudah dirilis ke production (2026-11-11): kartu & pop-up berganti nama dan teks, isian baru (tanggal
  kejadian wajib, kategori budaya kerja atau Lainnya, catatan opsional, panduan & kerahasiaan di pop-up), dan halaman
  HRD baru **Laporan Pelanggaran** (daftar pegawai yang dilaporkan + satu kartu per laporan; juga dibaca Direksi).
  Laporan tidak lagi tampil di rincian komentar laporan; ekspor Bahan Laporan lembar 4 memuat tanggal kejadian,
  kategori, laporan, dan catatan. Sisa:
  - 🔑 **Lepas dari penilaian 360°** (permintaan pengguna, keputusan pemilik 2026-11-16; di `dev`, belum dirilis): menu
    sendiri **Laporkan Pelanggaran** untuk pegawai, saklar Buka/Tutup sendiri per periode di Kelola Periode, kategori
    menurut nama aspek budaya. Perubahan database 0061 sudah dijalankan pemilik (2026-11-16). Panduan Notion 2A–2F
    sudah diperbarui; gambar layar yang usang tercatat di Daily Report (ambil ulang terpisah). Sesudah
    rilis HRD perlu membuka saklarnya pada periode aktif (bila formulir sedang terbuka saat perubahan database
    dijalankan, saklar ikut terbuka). Uji di Preview: kirim laporan saat formulir ditutup, dan saat periode tanpa 360°.
  - 🔑 sebelum Q4 dibuka: umumkan fiturnya ke pegawai.
  - 🔑 **Tindak lanjut HRD + Laporan Saya** (permintaan HRD, keputusan pemilik 2026-11-16; di `dev`, belum dirilis):
    HRD memberi status (Diterima → Sedang ditindaklanjuti → Selesai) dan tanggapan satu arah; pelapor melihat semua
    laporannya di tab Laporan Saya tanpa kode. Anonimitas berubah menjadi "tersembunyi": HRD tetap tidak melihat
    pelapor, tetapi pengelola sistem yang memegang kunci rahasia secara teori bisa melacak. Perubahan database 0062
    sudah dijalankan pemilik (2026-11-16). Sebelum dirilis: pastikan kunci rahasia **VIOLATION_REPORTER_SECRET** terisi
    di Vercel (Preview & Production) — sekali saja, jangan pernah diganti — lalu uji kirim laporan baru sampai muncul
    di Laporan Saya. Laporan yang
    masuk sebelumnya tidak tampil di Laporan Saya (diterima pemilik; fitur belum dipakai).
- ✅ **Perubahan database** — 0001–0059 terpasang di production (0050–0057 dicek pemilik 2026-11-09 dengan
  `scripts/check-migrations.sql` di staging & production; 0058 dan 0059 dijalankan pemilik, dikonfirmasi 2026-11-11).
- 🔑⬜ **Ganti kunci rahasia database** (kunci admin Supabase dan lainnya) sebelum produksi penuh. Kunci admin
  bisa membuka seluruh data; bila pernah dibagikan saat pengembangan, anggap bocor. **Ditunda** sampai ada
  waktu sepi (luar jam kerja atau akhir periode), agar pengguna yang sedang login tidak terputus.
- ✅ **Lindungi branch `main` di GitHub** — aktif 2026-10-16: perubahan ke production wajib lewat PR dengan
  pemeriksaan otomatis yang lulus.
- 🔑🔄 **Cadangan data di luar laptop.** Backup otomatis harian sudah berjalan. Sisa:
  - salin hasil backup manual ke Google Drive atau hard disk eksternal (aturan 3-2-1: backup di laptop saja
    = satu titik gagal);
  - tiap akhir kuartal, unduh file backup terenkripsi dari GitHub (hanya disimpan 30 hari) ke Drive tim;
  - ulangi backup manual di akhir periode dan sebelum perubahan database/reset.
- 🔄 **Izin HRD saat pegawai pindah divisi** — sudah di production (audit gelombang 2): Ubah Pegawai menolak
  memindahkan pemegang izin HRD ke luar divisi HRD sampai izinnya dicabut. 🔑 Sisa: cek apakah sekarang sudah ada
  pemegang izin HRD di luar divisi HRD-GA (bila ada, cabut manual).
- ✅ **SPV yang juga punya izin HRD** (temuan audit no. 11) — **ditutup 2026-10-14**: dicek di production, tidak
  ada SPV ber-izin HRD (hanya satu pegawai berposisi Pegawai di HRD-GA yang punya izin HRD). Masalah "SPV tak bisa
  memfinalisasi di Mode Admin" tidak berlaku.
- 🔄 **Gelombang 3: detail laporan kini mengikuti mode** (sisa temuan no. 11) — sudah di `dev` (2026-10-16), belum
  di production. Pegawai ber-izin HRD di mode posisi-asli tak lagi mendapat tampilan HRD penuh; muncul pesan
  "hanya tersedia di Mode Admin". Koordinator ber-izin HRD di mode posisi-asli mendapat tampilan Koordinator.
  Pilihan tampilan untuk semua kombinasi peran × mode × akses kini dikunci tes otomatis (2026-10-16). Catatan: SPV
  yang ber-izin HRD tetap mendapat tampilan SPV walau di Mode Admin (perilaku lama; temuan no. 11 ditutup karena
  kasusnya tidak ada). 🔑 Sisa: uji tampilan di Preview `dev` dengan akun pemegang izin HRD berposisi Pegawai.
- ✅ **Laporan diri sendiri untuk pemegang izin HRD** — **diputuskan** (pemilik, 2026-10-16), dicatat di CLAUDE.md
  sebagai **risiko yang diterima secara sadar**:
  - HRD mengurus laporannya sendiri (meringkas, merilis, **memfinalisasi**), karena tidak ada orang lain yang
    mengurus laporan HRD admin. Komentar mentah (anonim) di laporannya sendiri **tetap tampil**. Tidak ada rencana
    menolak HRD memfinalisasi laporannya sendiri.
  - Aturan database yang melarang membaca penilaian atas diri sendiri **tidak** dibuat.
  - Nama penilai **tidak lagi terkirim ke browser** di tampilan HRD mana pun (di production sejak 2026-10-16).
    Tampilan tak berubah.
  - Tetap berlaku: pemegang akses Review non-HRD tidak bisa mengubah atau memfinalisasi laporannya sendiri, dan
    tidak ada yang bisa meng-ACC laporannya sendiri.
- Catatan (risiko rendah): batas "HRD hanya menginput KPI divisinya sendiri" hanya dijaga aplikasi, tidak
  dikunci di database. Pengguna tetap tidak bisa menulis KPI langsung ke database.

### Keandalan data
- ✅ **Skor 360° di Ekspor** (2026-10-16): Rekap (file Kinerja Lengkap) tetap memakai Skor 360° resmi, sama dengan
  Dashboard dan laporan. Ringkasan per Pegawai (file Penilaian 360° Lengkap) yang menghitung langsung kini juga
  menampilkan Skor 360° resmi, potongan telat, dan selisihnya. Rencana lama "Rekap ikut menghitung langsung"
  dibatalkan: Rekap jadi berbeda dari Dashboard/laporan dan akan menghitung ulang skor Q1 hasil impor.
- 🔑🔄 **Cek tampilan di browser dengan data asli**: Monitor Kinerja (SPV, Koordinator, HRD), Dashboard
  Organisasi (diagram lingkaran, peta warna, scatter), dan peta warna aspek 360° Q1 2026.
- ⬜ **Pengecekan sebelum finalisasi periode:**
  - Jangan finalisasi sebelum pengisian 360° cukup (cek Progress 360, dorong lewat pengingat).
  - Cek beberapa Skor Akhir pegawai nyata: 50% KPI + 50% Skor 360° (potongan telat sudah di dalam Skor 360°).
  - Saat mengaktifkan periode baru sementara periode lama belum tuntas, pastikan peringatan muncul.
  - Jalankan uji beban di staging sebelum dibuka ke ~100 pengguna ([TEKNIS.md](TEKNIS.md) §7.5).
  - Laporan "layar kosong di HP" belum dikejar. Dugaan: perangkat (jam/tanggal HP salah sehingga sertifikat
    HTTPS gagal, atau jaringan), bukan aplikasi.
- ✅ **Perbaikan audit kode gelombang 2** — di production sejak 2026-10-16: grafik Dashboard/Monitor memakai
  golongan yang sama dengan laporan, daftar tugas HRD dan Monitor tak lagi terpotong di 1.000 baris, ekspor menolak
  membuat file tidak lengkap, dan tes baru untuk hitung ulang Skor 360°, potongan telat, finalisasi, periode, dan
  akses. Uji manual **lulus** 2026-10-15.
- 🔑🔄 **Kunci laporan Final + perbaikan audit gelombang 2b** — **di production sejak 2026-10-16**, setelah
  laporan Q3 Final (sesuai rencana). Isinya: laporan Final terkunci sampai HRD menekan "Buka Kembali (ke Draf)";
  pengaman Q1 2026 kini menolak bila gagal dibaca dan juga melindungi potongan telat; finalisasi massal hanya
  menghitung yang benar-benar tersimpan; HRD tak bisa memberi akses halaman ke dirinya sendiri; batalkan/pulihkan
  penilaian memberi peringatan bila skor gagal diperbarui; ACC hanya untuk anggota tim/divisi sendiri dan bukan
  laporan sendiri. Sisa:
  - ✅ migrasi **0048** dan **0049** terpasang di staging (2026-10-14) dan production (2026-10-16);
  - ✅ uji manual **lulus** 2026-10-15 (53 langkah, 0 gagal; hasil di [UJI-RILIS-Q3.md](UJI-RILIS-Q3.md)). Data
    uji di staging sudah dikembalikan;
  - 🔑 sampaikan perilaku baru ke HRD (sudah berlaku), termasuk: **Skor Akhir bisa berubah saat laporan
    dibuka kembali lalu difinalisasi ulang**, karena potongan telat yang masih tertunda ikut diterapkan (di uji:
    74,00 → 72,50), dan **KPI pegawai Final terkunci** untuk SPV/Koordinator. Pesan siap kirim:
    [PESAN-HRD-RILIS-Q3.md](PESAN-HRD-RILIS-Q3.md);
  - catatan: Ubah deadline & cron melewati pegawai Final tanpa menyebut jumlahnya (proses otomatis).
- 🔄 **Gelombang 3 (kecil): pesan di Manajemen Akses** — sudah di production (ikut rilis 2026-11-03). Pesan
  berhasil kini tetap terlihat setelah panel tertutup (per peran dan per pegawai), dan jumlah penerima per peran
  tidak lagi menghitung pemberi akses sendiri (mis. "50 Pegawai (Anda sendiri tidak termasuk)"). 🔑 Sisa: uji di
  Preview `dev`.
- 🔑⬜ **Pegawai nonaktif & daftar pegawai antar-halaman** (pemeriksaan 2026-11-09). Sudah diperbaiki di `dev`:
  hitungan "Terisi x/y · n belum" di Monitor tak lagi menghitung anggota tim yang sudah keluar; Monitor HRD tak
  menampilkan Direksi; tugas HRD "laporan belum difinalisasi" dihitung per pegawai aktif; chip "nonaktif" tampil di
  Dashboard mode Semua Kuartal/Tahun. Keputusan pemilik (2026-11-09), juga sudah di `dev`:
  - nonaktif/aktif kembali hanya mengubah pemetaan periode yang **belum berakhir** pada tanggal itu; aktif kembali tidak
    menghidupkan pasangan yang dulu dihapus lewat permohonan;
  - koordinator dinonaktifkan → anggota timnya kembali ke SPV (kecuali punya koordinator lain);
  - Direksi tampil di Flag Kepatuhan bila punya penilaian wajib tertunda atau potongan −3.
  - ✅ dicek di production 2026-11-09: tidak ada koordinator nonaktif yang masih memegang tim.
  - Rencana Pengembangan: atasan yang sudah keluar dilewati (rencana pindah ke koordinator → SPV → HRD berikutnya);
    rencana milik pegawai yang sudah keluar tetap bisa dibuka HRD dari Pantauan (lihat saja, berpenanda "nonaktif").
  Masih terbuka: jumlah pegawai Dashboard / Monitor / Laporan Kinerja Tim / Review & Finalisasi bisa berbeda untuk
  kuartal yang sama (aturan "siapa termasuk kuartal ini" belum seragam); Email Rilis ikut terkirim ke pegawai yang
  sudah keluar.
- ⬜ **Gelombang 3: hapus tombol "Perbarui Laporan Final yang Berubah"** (Finalisasi Ulang Laporan Berubah) setelah
  jumlah laporan berlabel "berubah → N" = 0. Dengan kunci laporan Final, label itu tak akan muncul lagi; tombol
  sementara dipertahankan hanya untuk merapikan selisih lama (keputusan 2026-10-12).
- 🔄 **Rapikan temuan lint** — **bersih (0 temuan)** 2026-10-16 dan kini ikut pemeriksaan otomatis. 27 temuan
  mekanis dan 22 temuan pola React sudah di production. 🔑 Sisa: cek tampilan di production (daftar cek di deskripsi
  PR `chore/lint-react-hooks`).
- ✅ **Cek dampak bug potongan telat ke 0** — **ditutup 2026-10-14**: query cek dampak dijalankan di production,
  hasilnya kosong. Tidak ada pegawai yang terdampak.

---

### Rencana Pengembangan & 1-on-1
- 🔑🔄 **Tahap 1–3 sudah di production** (ikut rilis 2026-11-03):
  - Tahap 1: isi rencana, komentar atasan, persetujuan (pegawai → atasan → HRD), pantauan HRD + Direksi, batas rencana
    disepakati (informasi saja), tutup/buka per periode, pengingat;
  - Tahap 2: catatan Sesi 1-on-1 (atasan) dan Tinjauan Bulanan HRD setelah rencana Disepakati, tanggapan pegawai —
    hanya mencatat, tanpa penanda terlambat;
  - Tahap 3: Ekspor Dataset → Rencana Pengembangan & 1-on-1 (bernama).
  - Perubahan database 0054 dan 0055 sudah terpasang di staging (2026-11-03; `verify:rls` 74 lolos). Sisa:
  - ✅ **0056** terpasang di staging (`verify:rls` 78 lolos);
  - ✅ **0057** (pengaman database) terpasang di staging (`verify:rls` 83 lolos, 2026-11-03);
  - 🔑 uji end-to-end per peran di Preview `dev` (Laporkan Pelanggaran + Rencana Pengembangan bersamaan);
  - ✅ 0054–0057 terpasang di production (dicek 2026-11-09);
  - 🔑 sebelum dipakai: HRD menetapkan batas rencana disepakati untuk laporan Q3 2026.
- Keputusan pemilik (diskusi 2026-11-03), sebagai acuan tahap berikutnya:
  - Rencana **melekat ke periode laporan** (mis. laporan Q3 → "Rencana Pengembangan Q4"), terbuka setelah laporan Final
    dan tetap bisa diisi walau periode aktif sudah pindah atau periode laporan sudah dikunci. HRD menutupnya manual.
  - Pegawai mengisi prioritas (mulai 1, bisa ditambah): area, target terukur, langkah aksi, tenggat, pendamping,
    indikator berhasil. Tersimpan di aplikasi saja, tanpa PDF.
  - Komentar atasan (Konfirmasi Kinerja, Konteks Tambahan, Dukungan, Harapan) + Setujui / Minta Perbaikan. Atasan:
    pegawai berkoordinator → koordinator; pegawai lain → SPV; koordinator → SPV; SPV dan HRD yang memimpin tim →
    Direksi (saat ini satu orang); pegawai tanpa SPV/koordinator → HRD. SPV dari pegawai berkoordinator hanya melihat.
  - Persetujuan berupa tombol (nama + tanggal tercatat), urutan pegawai → atasan → HRD. Persetujuan HRD hanya oleh
    pegawai berposisi HRD Admin, bukan pegawai lain yang diberi izin HRD. Isi berubah → persetujuan diulang.
    HRD boleh menyetujui (sebagai HRD) rencananya sendiri, setelah atasannya menyetujui.
  - Komentar atasan wajib sebelum Setujui: Konfirmasi Kinerja dan Dukungan; Konteks dan Harapan opsional.
  - Batas "rencana disepakati" per periode diatur HRD; terlambat atau tidak **tidak** dicatat di aplikasi.
  - Direksi juga punya rencana, tanpa wajib komentar dan persetujuan. Direksi bisa melihat semua rencana.
  - Tahap: (1) rencana + komentar + persetujuan + pantauan HRD · (2) sesi 1-on-1 dua mingguan, tinjauan bulanan HRD,
    pengingat · (3) ekspor "Rencana Pengembangan & 1-on-1" (bernama).

## 3. Ide opsional (belum jadi komitmen)

Dipindah ke §2 bila diputuskan dikerjakan.

- **Koneksi Claude (MCP), kode di `dev`, hanya hidup di staging (2026-12-21).** Satu konektor untuk semua peran: yang bisa ditanyakan
  mengikuti akses orangnya di website. Tahap pegawai sudah dicoba pemilik lewat Claude. Tahap SPV/koordinator dan HRD sudah lulus uji
  teknis di staging. Sejak 2026-12-29: semua pegawai aktif otomatis boleh menyambung (HRD hanya bisa memblokir), login Google juga
  berlaku untuk menyambung, dan Claude hanya membaca + memberi saran untuk semua atasan (supervisor, koordinator, Manager, Direksi):
  persetujuan yang menunggu, KPI yang belum diisi, kemajuan penilaian tim, laporan pelanggaran, dan untuk Direksi status laporan seluruh
  perusahaan. Menyetujui, mengisi KPI, dan menindaklanjuti tetap di website. Perubahan database 0076 sudah di staging (2026-12-29).
  🔑 Pemilik mencobanya lewat Claude. HRD Admin kini juga bisa bertanya status laporan seluruh perusahaan, kepatuhan penilaian, dan data pegawai yang perlu dibereskan (2026-12-30). Berikutnya: menyambung lewat website induk (satu konektor untuk
  semua aplikasi Infarm), lalu sambungan langsung dari Claude Pro ditutup; catatan sesi 1-on-1 untuk atasan.
  Uji coba di website live disiapkan (2026-12-30), dibatasi lewat blokir: sebelum konektor dinyalakan, semua pegawai diblokir kecuali peserta,
  lalu peserta berikutnya dibuka dari Manajemen Akses. Langkahnya: perubahan database 0067 sampai 0072 serta 0076 di production, rilis kode,
  nyalakan login untuk Claude di Supabase, pemeriksaan keamanan token, blokir semua kecuali peserta, baru konektor dinyalakan. Sebelum dibuka
  untuk semua: 🔑 persetujuan HRD/Direksi soal data di akun Claude pribadi dan 🔑 uji coba 5–10 orang. Alternatif dari API berbayar yang ditolak karena biaya. Rincian di Notion: Catatan
  Teknis (internal) → Rencana Koneksi Claude (MCP).
- **Ringkas otomatis bisa memakai Claude (2026-11-17, dev saja).** Selain Gemini, Pengaturan AI kini menawarkan tiga model
  Claude: Haiku 5.5 (paling cepat dan murah), Sonnet 5.5 (menengah), dan Opus 5.5 (paling teliti). Daftar sengaja dibatasi
  ke tiga model ini; daftar Gemini juga dibatasi ke empat model (3.8 Flash, 3.6 Flash, 3.5 Flash-Lite, 3.1 Pro pratinjau). Model dibandingkan **bergantian**: pilih satu model, ringkas laporan, catat hasil dan biayanya, lalu
  ganti model dan ulangi pada laporan yang sama. 🔑 Pasang kunci API Claude di lingkungan dev/staging (tidak di production).
- **Ringkas otomatis mengikuti Prompt Laporan PA v2.0 (2026-11-17, dev saja).** Perintah AI dipecah menjadi aturan umum
  (sumber data, angka, anonimitas, penghalusan komentar tajam, gaya bahasa) + tiga perintah: aspek budaya (kalimat
  pembuka + poin, "Catatan:"), Kekuatan Utama / Perlu Dikembangkan, serta Kesimpulan & Masukan Lain (satu kali ringkas).
  Bahan kini ikut memuat skor aspek, penanda skor tertinggi/terendah, sebaran nilai per indikator, dan untuk
  Kesimpulan juga skor keseluruhan + ringkasan HRD yang sudah ada (nama pegawai disamarkan). Sapaan "Anda" (nama
  pegawai tidak dikirim ke AI). 🔑 Jalankan perubahan database 0064 di staging agar aturan umum dan perintah
  Kesimpulan bisa diubah di layar; tanpa itu dipakai isi bawaan.
- **Ringkas otomatis dengan AI — sedang dicoba di dev saja (2026-11-12, Gemini, kunci API pribadi).** Tombol
  "Ringkas otomatis" di kartu ringkasan aspek dan ringkasan kualitatif pada laporan pegawai. HRD menekannya sendiri
  (hemat biaya); hasilnya tampil sebagai **saran** di bawah tiap kotak beserta jumlah token masuk/keluar dan perkiraan
  biaya dalam rupiah, dan baru tersimpan bila HRD menekan "Pakai saran ini"/"Pakai semua". Yang dikirim hanya nilai dan
  komentar tanpa nama penilai, tanpa nama/divisi pegawai. **Tidak pernah aktif di production** (juga mati bila aplikasi
  tersambung ke database production). Data staging diisi komentar asli lewat penyalinan dengan opsi khusus agar hasil bisa
  dibandingkan dengan ringkasan HRD. Daftar model diambil langsung dari Google (model lama bisa ditarik Google kapan saja —
  gemini-2.5-flash sudah ditolak untuk pengguna baru per 2026-11-12), harga model baru diisi HRD dari daftar harga Google.
  Model, harga, kurs, dan teks perintah (prompt) diatur sekali di halaman
  **Pengaturan AI** (menu Administrasi, khusus HRD Mode Admin) dan berlaku untuk semua ringkasan agar hasilnya seragam;
  tiap perubahan teks prompt menaikkan nomor "prompt versi" yang tercatat di tiap hasil (ganti model tidak; model dicatat terpisah). Butuh perubahan database ke-60 di
  staging. Prompt resmi menyusul dari pemilik. Sebelum dibawa ke production perlu: kunci API milik perusahaan berbayar,
  persetujuan kebijakan internal, perubahan database ke-60 di production, dan pembaruan panduan.
- **Pengaman warna otomatis**: pengecekan otomatis yang menolak warna di luar palet resmi agar halaman baru
  tidak kembali ke gaya lama.
- **Design System Infarm — rapikan sisa.** Seluruh halaman sudah memakainya (2026-11-04). Sisa kecil: pemanggil kotak
  konfirmasi/tampilan kosong masih mengirim emoji (diubah otomatis jadi ikon); tampilan perlu dicek langsung di Preview
  per halaman dan per peran, termasuk cetak PDF laporan.
- **Mode gelap.** Palet sudah mendukung; belum diminta.
- **Ganti email sendiri** di Akun Saya.
- **Email anti-spam permanen**: domain sendiri + layanan Resend.
- **Supabase Pro** (~$25/bulan): backup bawaan dan tanpa jeda otomatis. Bukan soal kapasitas.
- **Aktifkan "Lupa sandi?"** bila Reset sandi oleh HRD mulai merepotkan ([TEKNIS.md](TEKNIS.md) §3.2).
- **Jadwal otomatis potongan keterlambatan** (dinonaktifkan; kini diterapkan saat halaman dibuka).
- **Koordinator dari relasi Atasan**: bila kelak banyak koordinator, daftar binaan bisa diturunkan dari relasi
  "Atasan" di Pemetaan agar HRD tidak mengisi dua kali (tanpa efek ke skor).
- **Kolom jabatan spesifik** (mis. "Koordinator Gudang").
- **Pengetatan lanjutan akses**: rekan HRD terbatas saat ini masih bisa *melihat* semua data; batas baca per
  bagian/divisi di tingkat database belum dibuat.

---

## 4. Catatan operasional periode

### Pengumuman ke pegawai (template)
1. Tautan aplikasi dan siapa yang dihubungi bila lupa email/sandi. Sandi dikirim lewat email **Undangan & Info
   Akun**; segera ganti lewat **Akun Saya**.
2. Anda menilai N orang. Kerjakan semua sampai muncul **layar sukses** untuk tiap orang.
3. Wajib: semua nilai + **bukti perilaku minimal 20 karakter** + semua esai, baru bisa dikirim.
4. Selesaikan sebelum **deadline**. Terlambat = Skor 360° Anda dipotong 3 poin. Ajuan yang disetujui juga wajib.
5. Relasi terasa keliru? Pakai **Minta Koreksi**. Tidak seharusnya menilai seseorang? **Ajukan Hapus**.
6. Isian tersimpan otomatis — boleh berhenti dan lanjut nanti.
7. Tidak bisa kirim? Cek tab **Umpan Balik Kualitatif** (mungkin esai belum diisi).
8. Isi sesuai gelombang/jam divisi.

Komunikasikan juga ke HRD dan SPV langkah **Rilis ke SPV** dan arti ACC (tidak menghambat finalisasi).

### Sebar beban pengisian
Jangan beri jam tenggat yang sama untuk semua orang. Sebar per divisi/gelombang (mis. Sales pagi, Supply Chain
siang, Finance & HRD sore) atau beri rentang ("kapan saja hari ini sampai 16.00"). Kirim pengingat harian
"sisa N penilaian". Simpan otomatis membuat pengisian bertahap aman.

### Kapasitas
Profil Q2 2026: 55 pegawai aktif, ±600 pasangan penilaian, 7 hari, ±13.000 karakter per penilaian.
Total ±7,6 MB teks, ±8.400 baris, ±15–25 MB termasuk indeks = **3–5% dari 500 MB** paket gratis. Konkurensi
dan lalu lintas jauh di bawah batas. **Paket gratis cukup.** Volume ditentukan jumlah pasangan, bukan jumlah
pegawai. Risiko nyata adalah **beban per penilai**: rata-rata ±11 penilaian per orang, ada yang sampai 20
(±260.000 karakter dalam 7 hari). Andalkan simpan otomatis, penyebaran beban, pengingat, dan potongan
keterlambatan.

### Sebelum kirim massal ke kelompok baru
Uji dulu undangan ke 2–3 orang (mis. saat pertama kali mengirim ke alamat selain `@gmail.com`), baru kirim massal.

### Setelah deadline
Ikuti [PANDUAN.md](PANDUAN.md) §9.3 bagian "Setelah deadline".

### Hal yang perlu diingat
- **Jangan Hitung Ulang Skor 360° untuk Q1 2026.** Skornya hasil impor dari sumber luar (sistem sudah
  menolaknya).
- Simpan data di "file lokal" tidak cocok: aplikasi berjalan di server tanpa penyimpanan tetap, dan data dari
  banyak HP harus berkumpul di satu database pusat. Pilihan keandalan di [TEKNIS.md](TEKNIS.md) §8.5.
