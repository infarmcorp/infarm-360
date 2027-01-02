# CHANGELOG — Infarm 360° Portal

Catatan apa yang berubah dan **mengapa**, urut dari yang terbaru. Aturan yang berlaku sekarang ada di
[PANDUAN.md](PANDUAN.md) (untuk pengguna) dan [TEKNIS.md](TEKNIS.md) / CLAUDE.md (untuk developer).
Daftar perubahan database bernomor ada di [TEKNIS.md](TEKNIS.md) §6. Rincian per baris kode ada di riwayat git.

---

## Januari 2027

### 2027-01-02 — Sandi akun contoh dikeluarkan dari kode, pesan jelas bila daftar login gagal (di `dev`, belum dirilis)
- Akun contoh untuk uji coba tidak lagi punya sandi yang tertulis di kode. Sandinya diisi sendiri di komputer yang membuatnya, dan pembuatan akun
  contoh ditolak bila sandinya kosong, terlalu pendek, atau tujuannya database production.
- Di website asli, bila daftar nama di halaman login gagal dimuat, yang tampil kini pesan gagal dan kolom email. Sebelumnya yang muncul nama-nama
  contoh. Masuk dengan email atau Google tetap bisa.

### 2027-01-02 — Ringkasan laporan dan susunan tim tidak lagi bisa hilang diam-diam (di `dev`, belum dirilis)
- Bila dua orang mengisi ringkasan laporan yang sama pada waktu bersamaan, isian mereka kini digabung. Sebelumnya yang menyimpan belakangan
  menghapus tulisan orang lain. Bila keduanya mengubah kotak yang sama, orang kedua diberi tahu, melihat isi terbarunya, dan memilih mana yang
  dipakai. Tulisannya sendiri tidak hilang.
- **Impor Ringkasan dari Excel** hanya mengganti isian yang tercantum di file dan isinya berbeda. Aspek yang tidak tercantum kini tetap ada
  (sebelumnya terhapus).
- Mengganti atasan pegawai, menyimpan anggota tim koordinator, dan mencabut peran koordinator kini berhasil semuanya atau batal semuanya.
  Sebelumnya gangguan di tengah jalan bisa membuat pegawai kehilangan atasan atau tim menjadi kosong, kadang dengan pesan "berhasil".

### 2027-01-02 — Pengetatan akses penilaian 360° (di `dev`, belum dirilis)
- Rating, komentar, dan esai hanya bisa diisi atau diubah oleh penilainya sendiri. Aturan ini kini dijaga langsung di database dan berlaku sama
  untuk semua peran, termasuk HRD. HRD tetap bisa membaca seperti sebelumnya.
- **Paksa Selesai** di Progress 360 Feedback tetap ada, tetapi tidak lagi untuk penilaian HRD sendiri: penilaian sendiri diisi lewat menu
  Penilaian seperti pegawai lain. Bila penilaian ternyata sudah terkirim atau sudah dibatalkan, pesannya kini jelas.

### 2027-01-02 — Pemulihan data dari backup kini lengkap dan diperiksa (di `dev`, belum dirilis)
- Sebelumnya pemulihan hanya mengembalikan 20 tabel awal. Tabel yang lebih baru (misalnya rencana pengembangan, tim koordinator, riwayat
  laporan) ikut tersimpan di backup tetapi tidak dipulihkan, dan tidak ada pemberitahuan. Kini semua isi backup dipulihkan, termasuk tabel
  yang baru dibuat kelak.
- Backup diperiksa dulu sebelum ada yang ditulis. Berkas hilang atau jumlah data yang tidak cocok membuat pemulihan berhenti. Setelah dimuat,
  setiap baris dicocokkan lagi; bila ada yang kurang, semuanya dibatalkan dan database kembali seperti semula.
- Alamat database tujuan ditampilkan sebelum mulai, dengan tanda jelas bila itu production.
- Tanggal di backup yang dibuat dari laptop tidak lagi mundur satu hari. Backup lama yang telanjur begitu dibetulkan saat dipulihkan.

### 2027-01-02 — Akun Administrator Sistem terpisah dari HRD Admin (di `dev`, belum dirilis)
- Pengelola aplikasi kini punya akun sendiri. Sebelumnya ia memakai akun HRD, sehingga Log Aktivitas tidak bisa menunjukkan apakah perubahan
  dibuat HRD atau pengelola aplikasi. Kini tercatat sebagai **Administrator Sistem**, dan Log Aktivitas punya saringan **Dilakukan oleh**.
- Akun ini bisa membantu HRD seperti biasa (pemetaan, pertanyaan, periode, pemantauan). Review & Finalisasi hanya bisa dilihat: meringkas,
  merilis, dan memfinalisasi tetap keputusan HRD.
- Mematikan dan memblokir Koneksi Claude kini hanya bisa dilakukan akun ini. Tab Koneksi Claude di Manajemen Akses tidak tampil lagi untuk HRD, supaya HRD fokus pada penilaian.
- Masuknya hanya lewat Google, dan namanya tidak ada di daftar nama halaman login, Kelola Pegawai, maupun pemetaan. HRD dan Direksi tetap
  melihatnya sebagai pelaku di Log Aktivitas.

## Desember 2026

### 2026-12-31 — Claude selalu memakai aturan penulisan ringkasan dari HRD (di `dev`, belum dirilis)
- Saat HRD meminta Claude membuat ringkasan laporan (juga bila hanya berkata "ringkas" atau "buatkan narasi"), Claude kini diwajibkan
  mengambil aturan penulisan terbaru dari website lebih dulu dan menulis persis mengikutinya, bukan dari ingatan atau percakapan sebelumnya.
- Usulan ringkasan hanya bisa disimpan bila ditulis dengan aturan versi terbaru. Bila HRD baru saja mengganti aturan, atau aturan belum diisi,
  usulan ditolak dan Claude diminta menulis ulang. Versi aturan yang dipakai ikut tercatat di Log Aktivitas.
- Claude menolak meringkas laporan pegawai yang penilaian wajibnya belum masuk semua. Bila yang belum masuk hanya penilaian opsional,
  Claude bertanya dulu apakah tetap meringkas sekarang (isi penilaian itu tidak ikut), supaya HRD tidak terkunci oleh penilai opsional
  yang tidak mengirim. Daftar laporan yang belum diringkas menandai mana yang sudah siap. Claude hanya menyebut jumlah penilaian yang
  belum masuk, bukan siapa penilainya.
- HRD bisa meminta Claude menampilkan isi aturan penulisan yang tersimpan kapan saja, tanpa menunggu ada pegawai yang siap
  diringkas. Claude juga bisa menyebut semua syarat meringkas bila ditanya.
- Pertanyaan seperti "laporan kuartal ini sudah berapa yang Final?" kini dijawab dengan angka kuartal yang sedang berjalan dan kuartal
  sebelumnya sekaligus (atau Claude bertanya dulu), bukan diam-diam memilih salah satu.
- Bila HRD meminta ringkasan tanpa menyebut pegawainya, Claude bertanya dulu pegawai yang mana; baru memilih acak dari yang
  sudah siap bila HRD menjawab terserah.
- Claude tidak memakai aturan yang ditempel atau dilampirkan di chat: aturan hanya berlaku bila disimpan di website.
- Setelah perubahan ini terpasang, buka chat baru di Claude agar petunjuk terbaru terbaca.

### 2026-12-31 — Aturan penulisan ringkasan diatur HRD di website (di `dev`, belum dirilis)
- Aturan yang dipakai Claude saat menyusun usulan ringkasan laporan kini diatur HRD sendiri di menu baru **Aturan Penulisan
  Ringkasan** (kelompok Administrasi, hanya HRD Admin dengan akses penuh agar tidak semua pemegang izin HRD bisa menggantinya), bukan lagi tertulis di aplikasi. Alasannya: bila cara penulisan berubah, HRD bisa menyesuaikannya tanpa menunggu
  perubahan aplikasi.
- Aturannya satu dokumen yang HRD **unggah sebagai file Word atau .md, dan unduh sebagai Word**, jadi tidak perlu dipisah-pisah per bagian; judul di
  dalam dokumen cukup menandai aturan umum dan aturan tiap jenis ringkasan. PDF sengaja tidak dipakai karena teksnya sering
  berantakan saat dibaca ulang. Halaman menampilkan pratinjau yang rapi (judul, poin, teks tebal) dan menyediakan unduhan .md
  untuk diubah lewat Claude; huruf tebal di Word ikut terbawa.
- Halamannya mulai kosong: HRD mengunggah aturan yang berlaku sekarang sebagai isi awal. Selama aturan kosong, Claude menolak menyusun usulan dan memberi link ke
  halaman itu. Tiap penyimpanan tercatat di Log Aktivitas, dan penyimpanan yang bertabrakan dengan HRD lain ditolak.

### 2026-12-30 — Koneksi Claude bisa diuji di website live (di `dev`, belum dirilis)
- Koneksi Claude kini boleh dinyalakan di website live. Uji cobanya dibatasi lewat **blokir**: sebelum konektor dinyalakan, semua pegawai
  diblokir kecuali peserta, lalu peserta berikutnya dibuka dari Manajemen Akses → Koneksi Claude. Pegawai yang ditambahkan setelah itu
  tidak otomatis diblokir.
- Di Manajemen Akses → Koneksi Claude ada tombol **Pilih semua hasil filter**, supaya blokir atau buka blokir banyak orang tidak perlu
  dipilih per halaman.
- Sebelum dinyalakan ada pemeriksaan keamanan: login untuk Claude tidak bisa dipakai membaca atau mengubah database secara langsung, orang
  yang diblokir ditolak, dan sambungan yang diputus langsung tidak berlaku. Pemeriksaan memakai akun uji sementara yang dihapus sendiri.

### 2026-12-30 — Ringkas otomatis (AI) dipisah dari versi uji
- Tombol **Ringkas otomatis** dan halaman **Pengaturan AI** dikeluarkan dari branch `dev` ke branch sendiri, `fitur/ringkas-ai`,
  supaya bisa diuji langsung di tampilan tanpa ikut terbawa rilis (permintaan pemilik).
- **Koneksi Claude** tidak berubah, termasuk usulan ringkasan dari Claude yang ditinjau HRD di halaman laporan.
- Pengguna di production tidak merasakan perubahan: fitur ini memang belum pernah aktif di sana.

### 2026-12-30 — Arah hubungan di pengajuan penilaian diperbaiki
- Form **Ajukan Penilaian** dulu menawarkan "Atasan saya" / "Bawahan saya", padahal yang disimpan dan dipakai untuk bobot adalah
  posisi **penilai**. Akibatnya bawahan yang menilai atasannya tercatat sebagai atasan (terjadi pada satu penilaian di Q3 2026).
- Pilihannya kini "Saya atasannya" / "Saya bawahannya", wajib dipilih, dan diikuti kalimat penegas. Teks Rekan sejawat (Peer) dan
  Lintas Divisi (Cross) tetap, supaya video panduan tidak perlu diubah (keputusan pemilik).
  Minta Koreksi, daftar penilaian, Permohonan Saya, dan layar persetujuan HRD memakai arah yang sama.
- Rumus skor dan data lama tidak berubah. Koreksi skor Q3 menunggu keputusan HRD.

### 2026-12-29 — Panduan Saya menjadi video
- Kartu **Panduan Saya** di Akun Saya kini membuka satu video panduan untuk semua peran, menggantikan link panduan Notion per peran
  (permintaan pemilik). Sementara: bisa dibagi per peran lagi bila videonya sudah ada.
- Halaman panduan di Notion tidak dihapus, hanya tidak lagi ditautkan dari aplikasi.

### 2026-12-29 — Koneksi Claude untuk semua pegawai dan atasan (di `dev`, belum dirilis)
- **Semua pegawai aktif otomatis boleh menyambungkan Claude**, tanpa diberi akses satu per satu (keputusan pemilik: memberi akses
  per orang menambah pekerjaan HRD). HRD penuh tetap bisa memblokir orang tertentu di Manajemen Akses, dan saklar darurat tetap ada.
- **Login Google juga berlaku** untuk menyambungkan Claude. Halaman persetujuan tetap ditampilkan.
- **Claude hanya membaca dan memberi saran.** Supervisor, koordinator, Manager, dan Direksi kini bisa bertanya laporan mana yang menunggu
  persetujuannya, KPI anggota yang belum diisi, kemajuan penilaian 360° tim, dan laporan pelanggaran yang mereka tangani (jumlah per
  status, saran tindak lanjut). Menyetujui, meminta perbaikan, mengisi KPI, dan menindaklanjuti laporan tetap dilakukan di website.
  Pertanyaan "berapa laporan hari ini" tidak bisa dijawab, karena waktu kirim sengaja tidak disimpan.
- **Direksi** kini bisa bertanya laporan pegawai mana pun (seperti Tinjauan Hasil Akhir), Dashboard Organisasi, dan status laporan
  seluruh perusahaan. Atasan dan Direksi mendapat skor dan ringkasan HRD, tanpa komentar asli.
- Agar atasan tetap bisa bertanya "kenapa ringkasan HRD-nya begini?", Claude kini menerima rerata rating per indikator (angka saja,
  tanpa penilaian diri). Indikator yang dinilai kurang dari 3 orang tidak diberi angka agar penilainya tidak mudah ditebak. Komentar
  aslinya tetap hanya bisa dibaca di website.
- Semua pegawai bisa bertanya status laporannya di periode aktif (tanpa angka) dan status laporan pelanggaran yang pernah dikirimnya.
- Claude tahu siapa koordinator di tim atasan (hasil uji staging 2026-12-30), dan memegang "peta waktu": kuartal yang sedang berjalan,
  laporan Final terbaru, dan rencana pengembangan yang bisa diisi beserta kuartal pelaksanaannya. Bila "kuartal ini" bisa berarti dua hal
  dengan jawaban berbeda, Claude bertanya dulu dengan pilihan; bila tidak, langsung menjawab dan menyebut nama kuartalnya.
- **HRD Admin** (2026-12-30) tetap memakai konektor yang sama. Sesuai bagian yang dipegangnya, HRD kini bisa bertanya status laporan
  seluruh perusahaan, siapa yang terlambat menilai beserta potongannya (jumlah saja, tanpa siapa yang dinilai), dan data pegawai yang perlu
  dibereskan (pegawai tanpa atasan, atasan nonaktif yang masih punya anggota, pegawai yang belum punya penilai). Semuanya hanya dibaca;
  perbaikannya tetap di website. HRD yang juga atasan mendapat keduanya, dan Claude diminta menyebut "sebagai supervisor" atau "sebagai
  HRD Admin" di jawabannya, serta bertanya dulu bila pertanyaannya bisa berarti tim atau seluruh perusahaan.
- Rencana berikutnya: menyambung lewat satu website induk untuk semua aplikasi Infarm.

### 2026-12-28 — Pengingat penilaian di Infarm Task Manager (rilis 2026-12-28, tersambung di production)
- Pegawai yang memakai Infarm Task Manager akan melihat pengingat **Dari Infarm 360** di halaman Tugas saya di sana, juga di kalendernya:
  kemajuan (mis. 1 dari 7 selesai) dan deadline-nya. Angkanya berubah dalam hitungan detik setiap ada penilaian terkirim dan setiap HRD
  mengubah periode, form, deadline, pemetaan, atau data pegawai. Pengiriman otomatis tiap 1 jam menjadi cadangan bila ada yang gagal.
- Keputusan pemilik: tanpa nama yang dinilai, dan hanya terlihat oleh pemiliknya. Kemajuan ditampilkan sejak 2026-12-28; sebelumnya hanya
  jumlah, dan saat diuji terlihat seperti tidak sinkron. Skor, komentar, dan laporan
  pelanggaran tidak pernah dikirim.
- Yang dihitung: penilaian Wajib dan ajuan yang disetujui HRD. Tandanya menjadi Selesai setelah semua terkirim, dan hilang saat form ditutup.
- Hanya satu arah: Task Manager tidak bisa membaca atau mengubah data di sini.

### 2026-12-27 — Perbaikan teks penilaian (rilis 2026-12-27)
- **Permohonan Saya:** ajuan yang disetujui kini tertulis wajib dikirim sebelum deadline, sama dengan label "Ajuan · wajib selesai" di
  daftar penilaian. Sebelumnya tertulis "Opsional".
- Pesan setelah mengirim penilaian: spasi yang hilang setelah "berhasil dikirim." ditambahkan.

### 2026-12-26 — Satu pegawai satu koordinator (rilis 2026-12-26)
- Keputusan pemilik: seorang pegawai hanya boleh berada di satu tim koordinator, supaya jelas siapa yang mengisi KPI, menyetujui
  laporan, dan menangani laporan pelanggarannya. Sebelumnya aplikasi membiarkan dua koordinator sekaligus.
- Di **Kelola Tim**, pegawai yang sudah di tim lain tampil dengan nama koordinatornya dan tidak bisa dipilih. Bila tetap dikirim,
  simpanan ditolak dan tim lama tidak berubah.
- Data yang sudah terlanjur ganda tidak diubah otomatis: HRD melepasnya dari salah satu tim.

### 2026-12-26 — Perbaikan keamanan dan kenyamanan (rilis 2026-12-26)
- Kerangka website (Next.js) dinaikkan ke versi terbaru karena ada celah keamanan yang sudah diumumkan.
- **Komentar anonim** di laporan tidak lagi mengikuti urutan penilai (rating sama → menurut abjad; jawaban esai menurut abjad), supaya penilainya
  tidak mudah ditebak.
- **Pegawai berkoordinator:** KPI-nya ditolak server bila diisi HRD (dulu hanya disembunyikan dari daftar). Persetujuan supervisor
  atau HRD juga tidak lagi lolos bila pegawai itu punya dua koordinator.
- **Akun yang dinonaktifkan** dikunci lebih dulu sebelum langkah lain yang bisa gagal.
- Bila data laporan gagal dibaca, muncul pesan gagal, bukan laporan yang tampak kosong.
- **Usulan Promosi & Suksesi** yang sudah diputuskan Direksi ditolak dengan pesan yang jelas bila diubah.
- **Monitoring & Audit KPI:** filter Divisi pindah ke kanan atas kartu, dan pindah halaman tidak menggulir layar ke atas.
- Perubahan database 0066 sudah terpasang di staging dan production sejak 2026-12-21.

### 2026-12-26 — Istilah "SPV" menjadi "supervisor" (rilis 2026-12-26)
- Semua teks yang dibaca pengguna kini menulis **supervisor**, sama dengan video panduan pegawai. Termasuk nama peran di halaman login,
  tombol **Mode Supervisor** dan **Rilis ke Supervisor**, pesan, email, serta PANDUAN.
- Hak akses, alur persetujuan, dan angka tidak berubah. Berkas impor lama yang berisi "SPV" tetap diterima.
- Hasil ekspor: status laporan "Ditinjau SPV" kini tertulis "Ditinjau Supervisor".
- Catatan lama di Log Aktivitas dan di dokumen ini tetap memakai "SPV".

### 2026-12-24 — Peran Manager (rilis 2026-12-26)
- Keputusan pemilik: ada tingkat Manager di antara SPV dan Direksi. Urutannya Pegawai → Koordinator → SPV → Manager → Direksi, dan
  tingkat yang tidak ada dilewati.
- Laporan dan Rencana Pengembangan SPV yang punya manager disetujui manager saja. Direksi melihat statusnya tanpa menyetujui lagi.
- Manager melihat tim SPV-nya hanya baca, dan menangani sendiri staf yang tidak punya koordinator atau SPV. Satu manager boleh
  membawahi SPV dari beberapa divisi.
- Pegawai yang tidak punya koordinator, SPV, maupun manager kini langsung ke Direksi (sebelumnya rencananya diurus HRD).
- Bila SPV keluar dan punya manager, timnya diurus manager itu. Tanpa manager, tetap SPV HRD dan Direksi.
- Laporan pelanggaran mengikuti urutan yang sama. Teks kerahasiaan di formulir kini menyebut manager.
- HRD memasangkan manager di Kelola Pegawai lewat kolom Atasan/SPV. Berlaku sejak dipasangkan, termasuk untuk laporan yang belum disetujui.
- Rumus dan bobot nilai tidak berubah.

### 2026-12-24 — Direksi bisa dilaporkan (rilis 2026-12-26)
- Keputusan pemilik: Direksi bisa dipilih di Laporkan Pelanggaran, dan laporannya dibaca serta ditindaklanjuti Direksi sendiri.
- Saat pelapor memilih Direksi, teks kerahasiaan di formulir memberi tahu hal itu sebelum laporan dikirim.

### 2026-12-24 — Laporan pelanggaran ditangani atasan, bukan HRD (rilis 2026-12-24)
- Keputusan pemilik: laporan masuk ke atasan langsung pegawai yang dilaporkan. Pegawai berkoordinator → koordinatornya, pegawai tanpa
  koordinator → SPV-nya, koordinator → SPV-nya, SPV → Direksi. SPV ikut membaca laporan pegawai berkoordinator tanpa bisa mengubah.
- Atasan mendapat menu **Laporan Pelanggaran Tim** untuk mengisi status dan tanggapan. Direksi melihat semua laporan beserta
  penanggung jawab dan statusnya (belum ditangani, sedang ditindaklanjuti, selesai).
- HRD tidak lagi bisa membaca: halamannya ditutup dan lembar Laporan Pelanggaran di Ekspor Dataset dihapus. HRD tetap membuka dan
  menutup pengiriman laporan di Kelola Periode.
- Laporan lama tidak dibuka ke atasan karena pelapornya dulu dijanjikan "hanya HRD". Laporan itu dilanjutkan Direksi. Laporan
  tentang pegawai yang tidak punya atasan aktif juga masuk ke Direksi.
- Teks kerahasiaan di formulir diganti: menyebut siapa pembacanya dan mengingatkan agar tidak menulis hal yang menunjukkan pelapor.

### 2026-12-24 — Masuk dengan Google (rilis 2026-12-24)
- Halaman login mendapat pilihan **Masuk dengan Google** di atas cara masuk yang sekarang (keputusan pemilik: masa transisi, dua-duanya
  bisa dipakai). Keduanya membuka akun yang sama, jadi data dan hak akses tidak berubah.
- Alasannya: sandi awal dan sandi reset diisi HRD, sedangkan lewat Google tidak ada sandi yang diketahui orang lain.
- Tidak ada saklar terpisah (permintaan pemilik). Tombolnya muncul sendiri setelah Google diaktifkan di pengaturan Supabase.
- Hanya Gmail yang sama dengan email pegawai aktif yang bisa masuk. Yang lain ditolak dengan pesan untuk menghubungi HRD.
- Bila HRD mengganti email pegawai, Gmail lama langsung dilepas dan pegawai itu keluar dari semua perangkat.
- Menyambungkan Claude tetap wajib login dengan sandi, karena lewat Google cukup memilih akun tanpa mengetik sandi.
- Halaman baru **Kebijakan Privasi**, bisa dibuka tanpa login. Google memintanya sebelum login Google boleh dipakai semua pegawai.

### 2026-12-22 — Koneksi Claude: jelas akun mana yang tersambung (di `dev`, belum dirilis)
- Saat menguji, website login sebagai satu akun sementara Claude masih memakai koneksi akun lain. Putuskan akses hanya memutus
  akun yang sedang login di website, jadi koneksi akun lain tetap hidup dan membingungkan.
- Claude kini bisa menjawab "tersambung sebagai siapa" beserta nama, peran, dan aksesnya.
- Kartu Koneksi Claude di Akun Saya menampilkan kapan terakhir dipakai Claude. Bila belum pernah dipakai sejak tersambung, muncul
  peringatan bahwa Claude mungkin memakai akun lain dan cara memutusnya.
- Halaman persetujuan punya "Bukan Anda? Ganti akun" untuk keluar lalu login dengan akun lain tanpa membuka website terpisah.
- **Menyambungkan Claude kini selalu meminta login ulang** (keputusan pemilik), baik sesudah Putuskan akses, konektor dihapus di
  Claude, maupun sambungan baru. Sesi browser yang masih hidup tidak lagi cukup, jadi Claude pasti tersambung ke akun yang baru login.
- Teks penjelas di halaman persetujuan disesuaikan: komentar asli hanya untuk HRD bagian Review & Finalisasi, nama orang disamarkan.

### 2026-12-22 — Koneksi Claude: jawaban panjang dan kuartal (di branch kerja, belum dirilis)
- Daftar pegawai yang panjang (dashboard tim, dashboard organisasi, laporan yang belum diringkas) kini dikirim per halaman berisi 40
  orang, dengan jumlah seluruhnya. Dengan begitu Claude tidak diam-diam melewatkan sebagian. Dashboard organisasi juga punya versi ringkas.
- Bila kuartal tidak disebut, jawaban kini menyebut kuartal yang dipakai: hasil pribadi memakai kuartal Final terbaru, sedangkan
  tim dan HRD memakai periode aktif, sama dengan website.
- Pesan "isian salah" dari Claude kini berbahasa Indonesia.
- Dua kolom lama dari rancangan konektor HRD terpisah diberi keterangan "tidak dipakai" di database.

### 2026-12-22 — Koneksi Claude: pengaman sebelum production (di branch kerja, belum dirilis)
Keputusan pemilik hari ini:
- **Komentar asli lewat Claude hanya untuk HRD Admin** (yang memegang bagian Review & Finalisasi), tetap anonim. Website tidak bisa
  membedakan akun Claude pribadi dari akun kantor, jadi aturannya per peran: SPV dan koordinator mendapat skor dan ringkasan HRD saja
  lewat Claude. Di website tidak ada yang berubah.
- **Catatan pemakaian kini mencatat pegawai mana yang dibuka** lewat Claude, tetap tanpa pertanyaan dan isi jawaban. HRD melihatnya di
  Manajemen Akses, tab Koneksi Claude.
- **Rencana dari Claude selalu berupa usulan.** Usulan tampil di Rencana Saya; rencananya baru berubah setelah pemiliknya menekan
  Pakai Usulan, dan bisa dibuang. Izin Tulis lewat Claude belum tersedia untuk Direksi, karena rencana Direksi tidak punya tahap persetujuan.

Pengaman lain:
- **Saklar darurat** di Manajemen Akses: HRD penuh bisa mematikan koneksi Claude untuk semua orang seketika, tanpa menunggu developer.
  Setiap perubahan tercatat di Log aktivitas.
- Batas 30 pertanyaan per orang per menit, satu permintaan per kiriman, dan batas waktu per pertanyaan, supaya website tidak melambat.
- Menyambungkan, memutus, dan menyalakan atau mematikan izin Tulis kini tercatat di Log aktivitas.
- Usulan ringkasan hanya disimpan dengan kode pegawai yang persis, balasannya menyebut nama pegawai, dan usulan HRD lain untuk bagian
  yang sama tidak diganti tanpa persetujuan.

### 2026-12-22 — Koneksi Claude: pengamanan tambahan dan jawaban yang lebih tepat (di branch kerja, belum dirilis)
- Kerangka website (Next.js) dinaikkan ke versi terbaru karena ada celah keamanan yang sudah diumumkan.
- Jawaban Claude yang berisi tulisan orang lain kini diawali peringatan bahwa isinya data, bukan perintah.
- Nama siapa pun yang dikenal di dalam komentar penilai disamarkan sebelum sampai ke Claude, bukan hanya nama pegawai yang dinilai.
- Komentar anonim di laporan kini diurutkan dari rating tertinggi lalu abjad, bukan menurut urutan penilai. Ini juga berlaku di website.
- Bila data gagal dibaca, Claude kini menerima pesan "gagal membaca", bukan jawaban kosong yang tampak benar.
- Dari uji 90 percakapan: tanggal rencana disebut "batas rencana disepakati" beserta artinya, kuartal yang formulirnya sudah ditutup tidak
  ditawarkan, tenggat rencana ikut di daftar tugas, skor kuartal yang baru berisi KPI ditandai sementara, dan Claude tidak lagi mengatakan
  sistem tidak menyimpan nama penilai.

### 2026-12-21 — Koneksi Claude: satu konektor untuk semua peran (di `dev`, belum dirilis)
- Keputusan pemilik: tidak ada lagi konektor Pegawai dan konektor HRD yang terpisah. Akun Claude gratis hanya bisa memasang satu
  konektor, sehingga HRD terpaksa memilih antara data dirinya dan data HRD.
- **Yang bisa ditanyakan mengikuti akses orangnya di website.** Pegawai: dirinya sendiri. SPV, HRD sebagai SPV, dan koordinator: juga
  timnya (dashboard, tren antar kuartal, laporan yang sudah dirilis beserta komentar anonim, rencana pengembangan). HRD Admin: juga
  dashboard organisasi, progress 360°, laporan semua pegawai di semua kuartal, dan usulan ringkasan, sesuai bagian yang dipegangnya.
- **Hak akses diperiksa pada setiap pertanyaan.** Bila seseorang dinonaktifkan atau izinnya dicabut, Claude langsung ikut tertutup.
- Berubah dari tahap HRD di bawah: pegawai kini disebut dengan nama, dan HRD bisa membaca kuartal lama. Nama penilai tetap tidak pernah dikirim.
- Izin **Tulis** kini satu tombol. Isinya tetap hanya draf rencana milik sendiri dan, untuk HRD, usulan ringkasan.
- Bila daftar laporan atau dashboard kosong, sebabnya disebutkan supaya Claude tidak menebak.
- Direksi baru bisa bertanya tentang dirinya sendiri. Laporan Pelanggaran tetap tidak bisa dibuka lewat Claude.

### 2026-12-21 — Koneksi Claude untuk HRD Admin (di `dev`, belum dirilis; konektornya sudah disatukan, lihat di atas)
- HRD bisa meminta Claude menunjukkan **progress 360° per divisi**, laporan yang **belum diringkas**, dan membuat **usulan ringkasan**
  dari komentar anonim periode aktif.
- **Usulan tidak langsung masuk laporan.** Usulan muncul di detail laporan pada Review & Finalisasi, lalu HRD memilih **Pakai** atau
  **Buang**. Skor, rilis, dan finalisasi tetap hanya di website.
- **Nama penilai tidak dikirim.** Pegawai disebut dengan kode, dan namanya disamarkan di dalam komentar. Nama orang lain yang ditulis
  penilai di komentar belum tersaring, jadi konektor ini untuk akun Claude kantor.
- Konektornya terpisah dari konektor pegawai, dan aksesnya dibuka per orang di Manajemen Akses khusus untuk pemegang izin HRD. Begitu
  izin HRD dicabut, Claude langsung ditolak.
- Kartu di Akun Saya dirapikan menjadi satu kartu **Koneksi Claude**: kedua konektor berdampingan dengan status dan izinnya. Langkah
  menyambungkan disembunyikan setelah terhubung.
- Penyamaran nama kini hanya mengenai kata utuh. Dulu nama pendek seperti "Adi" ikut mengubah kata "menjadi".
- Butuh perubahan database 0070.

### 2026-12-21 — Koneksi Claude: izin Baca/Tulis dan akses banyak orang (di `dev`, belum dirilis)
- Saat menyambungkan Claude, pegawai melihat izin **Baca** (selalu aktif) dan **Tulis** (pilihan, awalnya mati) beserta
  penjelasannya. Pilihan ini bisa diubah di Akun Saya.
- Izin Tulis hanya untuk mengisi **draf rencana pengembangan** milik sendiri. Mengirim ke atasan tetap di website. Aturannya sama
  dengan formulir: rencana yang sudah dikirim, disepakati, atau ditutup HRD tidak bisa diubah. Isi lama tidak diganti tanpa persetujuan.
- Sebelum menyusun rencana, Claude diarahkan **bertanya dulu** dari laporan kuartal mana, siapa pendampingnya, dan tenggatnya bila
  kuartal pelaksanaannya sudah lewat. Dulu ia langsung memakai kuartal terbaru.
- Draf dengan **tenggat yang sudah lewat ditolak**, dan isi yang tersimpan ditampilkan kembali untuk dicocokkan. Saat uji coba, Claude
  pernah menyimpan tenggat yang berbeda dari yang ditunjukkan di chat.
- Keputusan pemilik: penilaian 360° tidak ditulis lewat Claude, supaya nilainya tetap pendapat orangnya.
- HRD bisa memberi atau mencabut akses **banyak orang sekaligus**, dengan saringan nama dan divisi.
- Butuh perubahan database 0069.

### 2026-12-21 — Koneksi Claude untuk pegawai (di `dev`, belum dirilis)
- Pegawai bisa bertanya di akun Claude miliknya tentang **laporannya sendiri yang sudah Final**: hasil satu kuartal,
  perbandingan antar kuartal, rencana pengembangan, link PDF, dan tugas yang belum selesai. Hanya baca.
- **Komentar asli dan nama penilai tidak pernah dikirim**; yang ada hanya skor dan ringkasan HRD, sama dengan laporan pegawai.
- **Bawaannya tertutup.** HRD Admin dengan akses penuh memberi akses per orang di Manajemen Akses. Pegawai yang diberi akses
  melihat kartu Hubungkan ke Claude di Akun Saya dan bisa memutusnya kapan saja.
- **Tombol Keluar kini hanya mengakhiri sesi di browser itu.** Dulu semua perangkat ikut keluar, dan sambungan Claude ikut putus.
- HRD melihat siapa yang memakai dan kapan, tanpa pertanyaan atau jawabannya. Catatan dibuang setelah 90 hari.
- Akun Claude gratis sudah dicoba dan bisa dipakai. Butuh perubahan database 0068.

### 2026-12-21 — Uji teknis koneksi Claude (di `dev`, belum dirilis)
- Dasar untuk menghubungkan akun Claude ke aplikasi: halaman persetujuan dan satu alat percobaan (daftar kuartal yang sudah
  Final). **Hanya hidup di staging**, mati sendiri di production.
- **Izin untuk Claude tidak bisa dipakai membuka database langsung** (butuh perubahan database 0067) atau masuk ke aplikasi
  sebagai pengguna.
- **Tujuan setelah login kini lengkap.** Dulu bagian belakang alamat hilang, sehingga link PDF kuartal tertentu kehilangan
  pilihan kuartalnya bila pengguna belum login.

### 2026-12-07 — Pemeriksaan keamanan: aturan di layar ditegakkan juga di server (di `dev`, belum dirilis)
- **Data dasar tidak lagi terbaca tanpa login.** Daftar pegawai (nama, divisi, jabatan, status), periode, dan soal penilaian
  bisa diambil langsung dari database tanpa masuk ke aplikasi. Nilai, komentar, dan laporan tidak ikut terbuka.
- **Akun yang dinonaktifkan langsung kehilangan akses**, tidak menunggu sesinya habis, dan akun dikunci lebih dulu sebelum
  langkah lain yang bisa gagal.
- **Skor 360° sendiri** baru bisa dibaca setelah laporan Final, juga lewat jalur teknis.
- **Pegawai berkoordinator:** KPI-nya kini ditolak server bila diisi HRD (dulu hanya disembunyikan dari daftar). Persetujuan
  SPV/HRD juga tidak lagi lolos bila pegawai itu punya dua koordinator.
- **Usulan Promosi & Suksesi** yang sudah diputuskan Direksi benar-benar terkunci.
- Butuh perubahan database 0066.

### 2026-12-07 — SPV keluar: anak buahnya menjadi tanggung jawab SPV HRD dan Direksi (rilis 2026-12-07)
- Sebelumnya, bila SPV dinonaktifkan tanpa pengganti, tidak ada yang bisa mengisi KPI atau menyetujui laporan anak buahnya.
- Keputusan pemilik: koordinator keluar → anggotanya kembali ke SPV (sudah berlaku); **SPV keluar → anak buahnya,
  termasuk koordinator, diurus SPV HRD dan Direksi**. Keduanya setara; salah satu cukup. Anggota berkoordinator tetap diurus
  koordinatornya.
- Berlaku otomatis, juga untuk SPV yang sudah lebih dulu dinonaktifkan, dan berakhir sendiri begitu SPV baru dipilih. Tanpa
  perubahan database.

## November 2026

### 2026-11-25 — Pemilih Periode laporan di Rencana Pengembangan dibatasi empat tombol (di `dev`)
- Baris **Periode laporan** memuat semua periode yang laporan pegawainya Final, termasuk yang rencananya sudah ditutup
  HRD, sehingga bertambah satu tombol tiap kuartal tanpa batas. Kini hanya empat periode terbaru yang berupa tombol;
  periode lebih lama dipilih lewat daftar **Periode lain…** (permintaan pemilik). Berlaku di Rencana Saya, Tim Saya,
  halaman rencana anggota, dan Pantauan Rencana Pengembangan.

### 2026-11-19 — Bidang Koordinator; Transfer PDF ke Drive dibuat lalu dicabut (di `dev`, belum dirilis)
- Permintaan awal pemilik: HRD menyimpan PDF semua pegawai dalam satu klik ke Shared Drive, tersusun per divisi dan per
  atasan langsung (folder koordinator/SPV), lalu folder dibagikan ke atasan di luar aplikasi. Fitur sempat dibuat.
- **Dicabut di hari yang sama** (keputusan pemilik): PDF sudah bisa diunduh kapan saja dan dibuat ulang dari data
  terbaru, jadi salinan di Drive hanya menambah sumber data kedua yang bisa usang, akses folder yang harus diatur
  manual, dan kunci akun Google yang harus dijaga. Tidak ada yang dirilis.
- Yang dipertahankan: koordinator punya **Bidang** (mis. Konten, Purchasing, Warehouse), diisi di Manajemen Akses dan
  tampil di daftar koordinator. Keterangan saja, tidak mengubah akses (perubahan database 0065).

### 2026-11-18 — Tombol Unduh PDF lengkap (dengan komentar mentah) di detail laporan HRD dihapus (di `dev`)
- Permintaan pemilik: cetak laporan lengkap untuk HRD yang ikut memuat Rincian Komentar Asli tidak diperlukan. Panel aksi
  HRD kini hanya punya **Unduh PDF Pegawai** (tanpa komentar mentah, tanpa nama penilai).
- Tombol Unduh PDF di Laporan Hasil Saya (pegawai), Laporan Kinerja Tim (SPV/Koordinator/Direksi), dan Tinjauan Hasil
  Akhir tidak berubah.

### 2026-11-17 — Audit kalimat v2: istilah yang lazim kembali berbahasa Inggris (di `dev`, belum dirilis)
- Pemilik merevisi berkas audit kalimat (versi 2). Gaya baru: lugas, kalimat pendek, dan istilah yang sudah lazim dipakai
  tetap berbahasa Inggris. Seluruh perubahan versi pertama (13 November) dibatalkan lalu diganti dengan keputusan versi 2.
- Nama menu kembali seperti semula: **Review & Finalisasi**, **Dashboard Organisasi**, **Progress 360 Feedback**,
  **Monitoring & Audit KPI**, **Input KPI Anggota**. Istilah deadline, form, template, rating, heatmap, default, reset, link,
  dan sesi 1-on-1 dipakai lagi. Yang dipertahankan dari versi pertama: ACC → persetujuan (tombol **Setujui**), "menu
  samping" untuk sidebar, dan pesan tanpa nomor perubahan database.
- Pilihan relasi kini tampil sebagai **Rekan (Peer)**, **Lintas Divisi (Cross)**, **Diri Sendiri (Self)**; nilai yang
  disimpan dan dihitung tidak berubah.
- Tidak ikut diubah walau diusulkan berkas: nama kelas "B · Culture", "HRD Review", "No Score" (istilah HRD), dan aturan
  sandi minimal 6 karakter saat HRD mengatur sandi (pesannya tetap "minimal 6" sampai pemilik memutuskan). Catatan yang
  menyuruh "Klik Review" ditulis "Klik Tinjau" karena tombolnya memang bernama Tinjau.
- Kalimat tentang Folder Laporan (Drive) yang sudah dipensiunkan dilewati.

### 2026-11-17 — Impor Ringkasan dari Excel ikut memuat Kesimpulan & Masukan Lain dari Penilai (rilis)
- Isian **Kesimpulan** dan **Masukan Lain dari Penilai** (untuk PDF Pegawai) sudah ada di production, tetapi templat
  Impor Ringkasan dari Excel hanya memuat ringkasan aspek dan kualitatif, sehingga keduanya harus diketik satu per
  satu di tiap laporan. Permintaan pemilik: templat diperbarui.
- Jenis baru **Isian PDF Pegawai** dengan dua baris per pegawai (Kesimpulan, Masukan Lain dari Penilai). Aturan sama
  dengan jenis lain: menimpa per pegawai, sel kosong mempertahankan isi lama, laporan Final tidak diubah.
- Lembar **Ringkasan Naratif** di Ekspor ikut memuat kedua isian ini agar berkas ekspor tetap bisa diunggah kembali.

### 2026-11-17 — Ringkas otomatis bisa memakai Claude (di `dev`, hanya dev/staging)
- Permintaan pemilik: mencoba Claude untuk Ringkas otomatis. Claude ditambahkan sebagai penyedia kedua, bukan pengganti
  Gemini, supaya hasilnya bisa dibandingkan pada laporan yang sama.
- Pilihan model Claude dibatasi ke tiga model (keputusan pemilik): Haiku 5.5, Sonnet 5.5, Opus 5.5. Model lain dan model
  lama tidak ditampilkan agar pilihan HRD tetap rapi. Daftar Gemini ikut dibatasi ke empat model yang harganya
  dikenal aplikasi: 3.8 Flash, 3.6 Flash, 3.5 Flash-Lite, dan 3.1 Pro (pratinjau); model Gemini lain (Gemma, eksperimen,
  seri lama) tidak ditampilkan.
- Perbandingan dilakukan bergantian lewat Pengaturan AI (satu model untuk semua ringkasan tetap berlaku); tombol
  "bandingkan berdampingan" ditawarkan tetapi tidak dipilih.
- Pengaman tetap sama: tidak pernah aktif di production, dan yang dikirim hanya komentar tanpa nama penilai/pegawai.
  Untuk Sonnet dan Opus, bila model menolak bahan, permintaan otomatis diulang di model Claude lain.

### 2026-11-17 — PDF Pegawai format Laporan Performance Appraisal (di `dev`, belum dirilis)
- Permintaan pengguna: PDF laporan untuk pegawai dibuat dari aplikasi dengan susunan paket templat PDF HRD Q3 2026
  (dulu disusun di luar aplikasi). Tombol baru **Unduh PDF Pegawai** di detail laporan HRD membuka halaman cetak A4:
  skor, ringkasan HRD, skor dan narasi per aspek, kotak Rencana Pengembangan, jadwal tindak lanjut, komentar atasan, dan
  tanda tangan, dengan nomor halaman dan tanda KONFIDENSIAL. Tanpa komentar mentah dan tanpa nama penilai.
- **Unduh PDF** lama tetap ada untuk HRD (memuat Rincian Komentar Asli). Keputusan pemilik: tombol baru, bukan mengganti.
- HRD mendapat dua isian baru per laporan: **Kesimpulan** dan **Masukan Lain dari Penilai** (tanpa perubahan database).
  Kekuatan Utama dan Perlu Dikembangkan diambil dari ringkasan dua pertanyaan esai.
- Tanggal laporan dan tenggat tindak lanjut diatur HRD per periode (perubahan database 0063); bawaannya dihitung dari
  tanggal akhir periode, sama dengan jadwal templat Q3.
- Warna kategori di PDF mengikuti PDF HRD (Melampaui hijau, Memenuhi biru, Perlu Peningkatan kuning, Di Bawah merah),
  berbeda dari warna layar aplikasi — keputusan pemilik agar sama dengan dokumen HRD.
- Revisi setelah dibandingkan dengan PDF HRD (masukan pengguna): PDF kini dibuat di server, bukan lewat jendela cetak
  browser. Alasannya: kotak isian harus bisa diketik, huruf "i" sempat tampil rusak di Acrobat, serta kepala/kaki halaman
  dan margin harus sama dengan PDF HRD. Aturan dari Prompt Laporan PA v2.0 ikut diterapkan: mode Direksi (bagian 1–4),
  KPI menyusul, kalimat rata-rata lima aspek, dan huruf ringkasan mengecil agar muat di halaman 1. Blok tidak boleh
  terpotong antarhalaman. Seluruh kolom tabel tindak lanjut kini bisa diubah per periode.
- **Folder Laporan (Google Drive) dipensiunkan** (keputusan pemilik): HRD tidak lagi menyiapkan folder per pegawai. Ikon
  folder di Kelola Pegawai dihapus, dan Email Rilis cukup mensyaratkan laporan Final (tidak lagi "Folder Laporan terisi").
  Isi email rilis diubah: Unduh PDF langsung mengunduh berkas, bukan membuka folder Drive. Data tautan lama dibiarkan.
- Pegawai mengunduh PDF ini langsung dari **Laporan Hasil Saya** (tombol Unduh PDF), tidak lagi lewat folder Google
  Drive. Hanya laporan miliknya sendiri yang sudah Final.
- Perbaikan terkait: Unduh PDF dulu hanya mencetak satu halaman karena kerangka aplikasi setinggi layar; kini seluruh
  laporan tercetak.

### 2026-11-16 — Laporkan Pelanggaran: tindak lanjut HRD dan tab Laporan Saya (di `dev`, belum dirilis)
- Permintaan HRD: memberi kabar ke pelapor bila laporannya sudah ditindaklanjuti. HRD kini memberi **status**
  (Diterima → Sedang ditindaklanjuti → Selesai) dan **tanggapan untuk pelapor** (satu arah) di halaman Laporan
  Pelanggaran. Pelapor melihat semua laporannya beserta status dan tanggapan di tab **Laporan Saya**.
- Kode laporan per laporan sempat diusulkan, tetapi ditolak: merepotkan, pelapor belum tentu menyimpan kodenya, dan
  satu orang bisa melapor berkali-kali. Gantinya, laporan menyimpan **penanda tersembunyi** dari akun pelapor yang
  hanya dipakai untuk tab Laporan Saya.
- Akibatnya anonimitas berubah dari "pelapor sama sekali tidak tersimpan" menjadi "pelapor tersembunyi": HRD dan
  Direksi tetap tidak melihat siapa pelapornya di aplikasi mana pun, tetapi pengelola sistem yang memegang kunci
  rahasia secara teori bisa melacaknya. Risiko ini diterima pemilik. Teks pop-up diubah dari "Nama dan identitas Anda
  tidak disimpan" menjadi "Identitas Anda tidak ditampilkan".
- HRD tidak bisa menindaklanjuti laporan tentang dirinya sendiri (benturan kepentingan); HRD lain yang menangani.
- Ekspor Bahan Laporan lembar Laporan Pelanggaran mendapat kolom status dan tanggapan HRD.
- Butuh perubahan database baru (0062) dan kunci rahasia baru di server. Laporan yang masuk sebelumnya tidak tampil di
  Laporan Saya (fitur belum dipakai, diterima pemilik).

### 2026-11-16 — Laporkan Pelanggaran lepas dari penilaian 360° (di `dev`, belum dirilis)
- Permintaan pengguna: laporan pelanggaran harus bisa dibuka dan ditutup sendiri, tidak bergantung pada formulir 360°.
  Dulu laporan hanya bisa dikirim selama 360° aktif dan formulir penilaian dibuka, dan kartunya ada di tab Pengajuan
  Daftar Penilaian Saya (yang tertutup saat formulir ditutup).
- Kini: menu sendiri **Laporkan Pelanggaran** di Menu Utama (tidak tampil untuk penilai eksternal), dan HRD membuka/
  menutupnya lewat **Kelola Periode → ⋯ → Buka/Tutup Laporkan Pelanggaran**. Saklar berlaku per periode (keputusan
  pemilik), jadi laporan tetap tercatat per periode dan halaman Laporan Pelanggaran tetap disaring per periode.
  Periode baru mulai dalam keadaan tertutup.
- Rekan yang ada di daftar penilaian pelapor kini **boleh dilaporkan** kapan pun (pemilik; membalik keputusan
  2026-11-10). Alasannya: penilaian 360° menilai kinerja satu periode, sedangkan laporan mencatat satu kejadian untuk
  ditindaklanjuti HRD; aturan yang bergantung pada buka/tutup formulir membingungkan; dan mengecualikan rekan yang
  dinilai memberi petunjuk bahwa pelapor bukan penilai rekan itu. Halaman dan pop-up menjelaskan bahwa penilaian
  kinerja tetap lewat formulir penilaian.
- Kategori kini tercatat menurut **nama** aspek budaya, bukan aspek milik periode aktif: aspek budaya sama antarperiode
  (hanya indikatornya berganti, penjelasan pemilik). Pilihan kategori diambil dari periode terbaru yang punya aspek, jadi
  periode tanpa 360° tetap punya pilihan, dan laporan baru tidak lagi menghalangi HRD mengubah aspek.
- Butuh perubahan database baru (0061). Sebelum dijalankan, aplikasi tetap memakai aturan lama.

### 2026-11-13 — Audit kalimat: 567 teks layar ditulis ulang (dibatalkan 2026-11-17, diganti audit v2)
- Pemilik mengaudit seluruh kalimat aplikasi lewat berkas Excel dan menetapkan teks baru untuk kalimat yang kaku,
  memakai istilah Inggris, atau tidak konsisten. Semua keputusan "Ubah" sudah diterapkan.
- Nama menu ikut berubah: **Tinjauan & Finalisasi** (dulu Review & Finalisasi), **Dasbor Organisasi**, **Progres Umpan
  Balik 360°**, **Pemantauan & Audit KPI**, **Pengisian KPI Anggota**. Istilah lain: ACC → persetujuan (tombol
  **Setujui**), deadline → tenggat, form → formulir, rating → nilai, sesi 1-on-1 → sesi empat mata, Peer/Cross/Self →
  Rekan/Lintas Divisi/Diri Sendiri.
- Pesan yang dulu menyebut nomor perubahan database kini meminta pengguna menghubungi admin aplikasi.
- Yang **tidak** diubah: istilah yang ditetapkan HRD (ditandai "Tanya HRD", 31 baris), nama kelas "B · Culture" dan
  keterangan "HRD Review"/"No Score" yang terkait istilah HRD, serta pilihan relasi di formulir & impor pemetaan
  (Atasan/Peer/Cross/Bawahan) karena itu nilai data. Aturan sandi minimal 6 karakter saat HRD mengatur sandi juga tetap;
  usulan menjadi 8 karakter menunggu keputusan pemilik.

### 2026-11-13 — Tanggal kejadian di Laporkan Pelanggaran memakai kalender aplikasi (di `dev`, belum dirilis)
- Kolom **Tanggal kejadian** dulu memakai kalender bawaan browser (tampilan berbeda tiap perangkat, bahasa Inggris).
  Kini memakai kalender yang sama dengan Kelola Periode. Tanggal setelah hari ini (WIB) tidak bisa dipilih; aturan di
  server tetap sama.

### 2026-11-12 — Panduan Saya di Akun Saya (di `dev`, belum dirilis)
- Menggantikan kartu Panduan dan lampiran PDF lama yang sudah dihapus: Akun Saya kini berisi tautan ke panduan Notion.
- Keputusan pemilik: tiap panduan peran sudah berdiri sendiri (termasuk tugas sebagai penilai 360°), jadi cukup **satu
  panduan utama** per orang. Pengecualian: SPV yang memegang izin HRD Admin mendapat Panduan HRD Admin **dan** Panduan
  SPV, dan siapa pun yang menerima akses halaman atau izin HRD terbatas mendapat tambahan Akses Khusus.
- Daftar dihitung dari izin terkini tiap kali halaman dibuka, sama seperti menu. Pegawai yang diberi izin Koordinator
  langsung melihat Panduan Koordinator, dan kembali ke Panduan Pegawai begitu izinnya dicabut, tanpa data yang diubah.

### 2026-11-11 — Direksi bisa membaca Laporan Pelanggaran (di `dev`, belum dirilis)
- Keputusan pemilik: Direksi melihat **semua** laporan pelanggaran, termasuk laporan tentang dirinya sendiri. Halaman
  Laporan Pelanggaran kini ada di Menu Direksi, hanya baca, tampilannya sama dengan HRD. Pelapor tetap anonim karena
  namanya memang tidak disimpan.
- Unduhan Excel (Ekspor Bahan Laporan) tetap hanya untuk HRD, supaya salinan laporan di luar aplikasi tidak bertambah.

### 2026-11-11 — Pantauan Rencana Pengembangan tidak lagi untuk Direksi (di `dev`, belum dirilis)
- Keputusan pemilik: Direksi cukup memakai menu Rencana Pengembangan (rencana sendiri dan rencana timnya). Menu
  Pantauan dihapus dari Menu Direksi, dan Direksi tidak bisa lagi membuka rencana pegawai di luar timnya.
- Aturan yang sama dipasang juga di database (perubahan database 0059), supaya batasnya tidak hanya ada di tampilan:
  akun Direksi hanya bisa membaca rencana miliknya sendiri dan rencana SPV/pemimpin tim.

### 2026-11-10 — "Belum terbaca" kini hanya label tren (rilis lebih awal ke `main`)
- Dulu pegawai yang KPI-nya baru terisi 1 dari 3 bulan kuartal **dikeluarkan** dari rata-rata, sebaran, peringkat,
  heatmap, klasifikasi 4-Box, dan kategori. Akibatnya di awal kuartal (mis. Q4 setelah KPI Oktober masuk) Dashboard
  kosong: Rerata KPI 0,00 dan seolah turun jauh dari kuartal lalu.
- Keputusan pemilik: **"Belum terbaca" hanya untuk membaca naik-turun (kolom Trend KPI)**, bukan alasan
  menyembunyikan angka. Kini pegawai itu dihitung seperti biasa di Dashboard (semua tab dan mode "semua kuartal"),
  Monitor, Laporan Kinerja Tim, Rekap KPI, dan Ekspor Rekap. Kotak "Belum Terbaca (Tak Terkategori)" dan pilihan
  filter "Belum Terbaca" dihapus. Label "Belum terbaca" tetap ada di kolom Trend KPI.

### 2026-11-10 — Catatan di Luar Pemetaan menjadi Laporkan Pelanggaran (di `dev`, belum dirilis)
- Kartu di tab Pengajuan berganti nama **Laporkan Pelanggaran** dengan teks baru: pegawai menceritakan kejadian yang
  dialami dan diamati langsung dengan rekan yang dilaporkan, yang tidak harus rekan kerja langsungnya (permintaan
  pemilik). Rekan yang sudah ada di daftar penilaian pelapor tetap disampaikan lewat formulir penilaian.
- Pop-up mengikuti gaya formulir pengaduan: panduan (waktu, tempat, pihak terlibat, kronologi, dampak) dan penjelasan
  kerahasiaan di atas; isian **tanggal kejadian** (wajib), **kategori** budaya kerja atau **Lainnya** (wajib), dan
  **catatan** (opsional). Judul, instansi, dan lokasi sengaja tidak ada.
- HRD membaca laporan di halaman baru **Laporan Pelanggaran**, bukan lagi di rincian komentar laporan pegawai, supaya
  laporan bisa dipantau per pegawai yang dilaporkan dan per laporan. Pelapor tetap anonim: nama dan waktu kirim tidak
  disimpan; tanggal yang tersimpan adalah tanggal kejadian yang ditulis pelapor.
- Ekspor Bahan Laporan lembar 4 kini bernama Laporan Pelanggaran dan memuat tanggal kejadian, kategori, isi, dan catatan.
- Kode laporan dan Cek Status untuk pelapor dibahas tetapi **belum dibangun** (keputusan pemilik). Status tindak lanjut
  HRD juga belum diperlukan.

### 2026-11-06 — PDF panduan lama tidak dibagikan lagi (di `dev`, belum dirilis)
- Kartu **Panduan Pengguna** di Akun Saya, penanda **PANDUAN** di sidebar, dan lampiran PDF di email **Undangan** dihapus,
  karena PDF-nya sudah usang dan pegawai bisa memakai panduan yang salah (permintaan pemilik). Kelak Akun Saya menaut ke
  panduan Notion per peran. Panduan ringkas di badan email Undangan tetap ada.
- Empat berkas PDF lama ikut dihapus, jadi tautan lamanya tidak bisa dibuka lagi setelah rilis.

### 2026-11-06 — Dashboard: Klasifikasi & Peringkat tampil sekaligus (di `dev`, belum dirilis)
- Klasifikasi Pemain dan grafik sebarannya kini satu kartu: grafik di tengah, nama pegawai per kelas di kiri dan kanan
  sesuai kuadrannya, supaya tidak perlu menggulir atas-bawah (permintaan pemilik).
- Peringkat Skor Akhir, KPI, dan 360° menampilkan 10 teratas dan 10 terbawah sekaligus, masing-masing dua kolom isi 5
  orang. Tombol Teratas/Terbawah dan tombol halaman dihapus.
  Pegawai yang sudah tampil di Teratas tidak diulang di Terbawah, sehingga daftar Terbawah bisa lebih pendek atau kosong
  bila pegawainya kurang dari 20 (misalnya saat disaring satu divisi).
- Tulisan kategori di tiap baris peringkat diganti warna pada angka skor, dengan keterangan warna di bawah daftar.
- Monitor Kinerja, Pergerakan KPI: tiap sisi (Naik/Turun) kini menampilkan sampai 10 orang dalam dua kolom, bukan 3 orang.
  Tombol Lihat semua hanya muncul bila satu sisi lebih dari 10 orang. Pergerakan 360° dan Distribusi Kinerja tetap.
- Sidebar kini putih seluruhnya dengan tepi kanan lebih tegas, agar jelas terpisah dari lembar kerja (2026-11-05).
- Sub-tab di semua halaman kini berbentuk tab map, bukan kapsul, karena kapsul terbaca seperti filter (permintaan pemilik).
  Kapsul tetap dipakai untuk pilihan di dalam satu tampilan, misalnya pilihan periode.
- Analisis 360 Feedback mendapat peta warna baru, Divisi × Indikator. Kolomnya mengikuti indikator aktif di Kelola
  Pertanyaan pada periode itu; indikator yang dinonaktifkan HRD tidak tampil. Cara hitungnya sama dengan Divisi × Aspek.

### 2026-11-05 — Pemeriksaan login lebih hemat (di `dev`, belum dirilis)
- Kuota catatan (log) Supabase habis jauh melebihi batas, hampir seluruhnya dari pemeriksaan "apakah pengguna masih
  login" yang diulang-ulang. Penyebab terbesar: aplikasi memuat lebih dulu setiap halaman yang tautannya terlihat di
  menu, tab, dan daftar (walau tidak diklik), dan setiap muatan itu ikut diperiksa ke Supabase.
- Sekarang halaman hanya dimuat saat diklik, pemeriksaan di "pintu depan" aplikasi dilakukan di server aplikasi sendiri
  (tanda tangan tiket login dicek tanpa bertanya ke Supabase), dan pengecekan versi aplikasi tak lagi memeriksa login.
  Uji di staging untuk alur yang sama: 105 → 17 pemeriksaan.
- Keamanan tidak dilonggarkan: setiap halaman dan setiap tombol tetap memeriksa login dan hak akses ke Supabase sebelum
  menampilkan atau mengubah data. Efek yang terasa: pindah menu/tab sepersekian detik lebih lambat.
- Keterangan "Tersimpan otomatis" di form penilaian pindah ke bawah kotak evidence (permintaan pemilik).

### 2026-11-04 — Bilah atas & sidebar berwarna hijau (di `dev`, belum di production)
- Bilah atas (tombol menu + judul halaman) kini hijau dengan tulisan putih, menyambung dengan kepala sidebar (logo).
  Blok mode/periode/tugas dan bagian nama pengguna di sidebar berlatar hijau lembar kerja; daftar menu tetap putih.
- Alasan (pemilik): sidebar putih polos sulit dibedakan dari lembar kerja. Isi menu dan cara kerjanya tidak berubah.

### 2026-11-04 — Form penilaian: label skor seragam & Review langsung terbuka (di `dev`, belum di production)
- Indikator yang key point-nya belum diisi HRD kini memakai label umum yang sama dengan contoh di Kelola Pertanyaan:
  1 Belum terlihat · 2 Di bawah ekspektasi · 3 Sesuai ekspektasi · 4 Di atas ekspektasi · 5 Sangat konsisten (dulu
  "Evidence Paling Rendah … Evidence Paling Kuat"), sehingga tampil seragam dengan indikator yang sudah diisi.
- Layar Review sebelum Kirim menampilkan semua jawaban langsung, tanpa tombol buka-tutup per pertanyaan.

### 2026-11-04 — Seluruh aplikasi memakai Design System Infarm (di `dev`, belum di production)
- Halaman terakhir ikut diubah (permintaan pemilik): Persiapan Siklus (Kelola Periode, Kelola Pertanyaan, Bobot &
  Kalkulasi 360°, Pemetaan 360°), Daftar Penilaian Saya + form penilaian + Catatan di Luar Pemetaan, Laporan Hasil Saya
  dan detail laporan, Tinjauan Hasil Akhir, Rencana Pengembangan, Akun Saya, halaman Masuk, Lupa/Perbarui Sandi, dan
  Mode Maintenance.
- Komponen bersama (tombol, kotak konfirmasi, tampilan kosong, dropdown berpencarian, filter centang, paging, kalender,
  tooltip, menu ⋯) kini bergaya sama; emoji di kotak konfirmasi dan tampilan kosong otomatis tampil sebagai ikon garis.
- Laporan: "Evaluasi Diri" di radar tetap oranye; versi cetak/PDF tetap putih. Form penilaian: tombol bawah kini tetap
  terlihat saat menggulir. Logika, aturan Kirim, simpan otomatis, anonimitas, dan hak akses tidak berubah.

### 2026-11-04 — Halaman "Pelaksanaan" dan "Administrasi" memakai Design System Infarm (di `dev`, belum di production)
- Progress 360 Feedback, Flag Kepatuhan, Kelola Pegawai, dan Manajemen Akses kini bergaya sama dengan Dashboard,
  dengan ukuran rapat. Simbol dan emoji di tombol, lencana izin, dan status diganti ikon garis.
- Flag Kepatuhan: "Kirim terlambat" kini merah (sebelumnya kuning). Progress 360: chip "Wajib" di Rincian kini kuning
  (sebelumnya merah); bilah progres hijau. Logika, potongan keterlambatan, aturan izin, dan pemberian akses tidak berubah.

### 2026-11-04 — Halaman "Hasil & Tindak Lanjut" memakai Design System Infarm (di `dev`, belum di production)
- Review & Finalisasi, Pantauan Rencana Pengembangan, dan Promosi & Suksesi kini bergaya sama dengan Dashboard, dengan
  ukuran rapat. Tabel laporan di Tinjauan Hasil Akhir (Direksi) ikut berubah karena memakai tabel yang sama.
- Simbol dan emoji di halaman ini diganti ikon garis. Langkah rilis 1-2-3 tetap. Judul kartu baru: "Rencana per
  Pegawai" (Pantauan) dan "Daftar Pegawai" (Suksesi). Logika, finalisasi, email rilis, dan hak akses tidak berubah.

### 2026-11-04 — Halaman "Pemantauan & Laporan" memakai Design System Infarm (di `dev`, belum di production)
- Permintaan pemilik: semua halaman di grup Pemantauan & Laporan ikut gaya Dashboard Organisasi — Monitor Kinerja
  Pegawai, Struktur Organisasi, Monitoring & Audit KPI, Log Aktivitas HRD, Ekspor Dataset. Halaman SPV yang memakai
  bagian yang sama ikut berubah (pilihan pemilik): Monitor Kinerja, Laporan Kinerja Tim, dan Input KPI Anggota.
- Tampilan: latar hijau keputihan, kartu putih bergaris tepi, judul kartu berikon, judul bagian bergaris aksen,
  kartu ringkasan terpisah, catatan penjelas kecil, sub-tab berbentuk pil, font Montserrat/Geist/Geist Mono.
  Emoji di judul dan pilihan dropdown dihapus.
- Warna grafik Monitor kini memakai palet yang sama dengan Dashboard (Melampaui cokelat, tanpa biru/ungu); heatmap
  memakai gradasi yang sama dengan Dashboard. Garis "Teratas" di grafik sebaran tim kini cokelat (dulu biru).
- Tombol paging tabel di seluruh aplikasi kini memakai warna standar (bentuk dan cara kerja sama).
- Logika, angka, aturan ACC, input KPI, dan hak akses tidak berubah.

### 2026-11-04 — Sidebar putih yang bisa ditutup (di `dev`, belum di production)
- Pilihan pemilik dari mockup "Sidebar putih — terbuka vs ditutup" (versi B). Berlaku di semua halaman dan peran.
- Sidebar kini putih bergaya Design System Infarm: label grup cokelat tanah, menu aktif hijau, kartu periode krem.
  Isi menu, urutan, dan aturan akses tidak berubah.
- Bilah atas baru (komputer): tombol **☰** untuk menutup/membuka sidebar, dan nama grup › halaman. Saat sidebar
  ditutup, **▾** membuka daftar halaman lain di grup yang sama, serta periode, Tugas, dan tombol mode tampil sebagai
  pil di kanan. Pilihan buka/tutup diingat di browser. Di HP tetap memakai menu laci seperti sebelumnya.

### 2026-11-03 — Dashboard Organisasi memakai Design System Infarm (di `dev`, belum di production)
- Halaman pertama yang mengikuti Design System Infarm (sama dengan toko & dasbor pesanan Infarm), atas permintaan
  pemilik setelah meninjau mockup. Halaman lain belum berubah.
- Tampilan: latar hijau keputihan; kartu putih bersudut 16px dengan bayangan tipis; ringkasan tiap tab di pita hijau;
  sub-tab berbentuk pil; label bagian cokelat tanah; catatan berlatar krem; emoji di judul kartu dihapus.
- Font halaman ini mengikuti Design System: Montserrat (judul), Geist (teks), Geist Mono (angka). Geist Mono untuk
  semua teks sempat dicoba (2026-11-04) lalu dikembalikan. Halaman lain tetap font sistem. File font ikut aplikasi,
  tidak diambil dari Google saat halaman dibuka.
- Warna kategori skor: **Melampaui (≥ 90) kini cokelat** (dulu biru tua); Memenuhi hijau, Perlu Peningkatan kuning,
  Di Bawah merah — tetap. Heatmap memakai gradasi yang sama dengan sebelumnya, hanya ujung biru diganti cokelat.
  Warna badge peringkat kini sama dengan kategorinya (dulu Melampaui hijau, Memenuhi biru).
- Tautan "← Beranda" dihapus (halaman Beranda sudah tidak ada). Logika, angka, dan hak akses tidak berubah.
- Penyesuaian 2026-11-04 (masukan pemilik: bagian-bagian terasa menyaru): judul bagian kembali bergaris aksen dan
  bergaris pemisah; ringkasan kembali berupa kartu terpisah berikon (hanya angka utama yang hijau); judul kartu diberi
  ikon; kartu diberi garis tepi; catatan penjelas dibuat kecil dan netral; ukuran huruf dibuat lebih bertingkat.

### 2026-11-03 — Rencana Pengembangan: pengaman server & database (di `dev`, belum di production)
- Hasil pemeriksaan "apakah aturan di layar bisa dibobol lewat jalur teknis" (permintaan pemilik). Semua tombol sudah
  diperiksa ulang di server; tiga celah kecil ditutup:
  - tutup/buka rencana dan batas tanggal kini hanya bisa diubah lewat aplikasi (sebelumnya HRD berakses Kelola Periode
    bisa mengubahnya langsung ke database tanpa akses Rencana Pengembangan);
  - menyimpan prioritas kini satu langkah utuh di database, dan database menolak perubahan prioritas setelah rencana
    dikirim — menutup celah Simpan dan Kirim dari dua tab sekaligus;
  - ekspor Rencana Pengembangan hanya dari Mode Admin, juga bila dipanggil langsung.
- Sisa kode yang tidak dipakai dirapikan. Butuh perubahan database **0057** (sesudah 0056).

### 2026-11-03 — Rencana Pengembangan: Tarik Kembali & pemisahan mode HRD (di `dev`, belum di production)
- **Tarik Kembali** untuk pemilik rencana selama **Menunggu Atasan** — mis. untuk menambah prioritas, tanpa meminta
  atasan atau HRD.
- **Buka Kembali (ke Draf) dihapus** dari HRD (keputusan pemilik): setelah atasan menyetujui, rencana tidak bisa
  dikembalikan siapa pun. Perubahan di tengah kuartal dicatat lewat Sesi 1-on-1.
- **Pemisahan mode HRD diperketat** (temuan uji pemilik): di Mode Admin HRD hanya memakai wewenang HRD. Sebelumnya HRD
  yang menjadi SPV tim bisa berkomentar dan menyetujui rencana anggotanya dari Mode Admin, dan membuka rencana sendiri
  dari Pantauan malah membawa ke halaman isian (lengkap dengan tab Tim Saya). Kini rencana sendiri dan rencana tim
  hanya dilihat di Mode Admin; mengisi, menarik kembali, dan bertindak sebagai SPV dilakukan dari Mode SPV. HRD tetap
  menyetujui rencananya sendiri (Setujui (HRD)) dari Mode Admin setelah atasannya menyetujui.

### 2026-11-03 — Rencana Pengembangan Tahap 2 & 3: catatan sesi 1-on-1 dan ekspor (di `dev`, belum di production)
- Setelah rencana **Disepakati**, atasan mencatat **Sesi 1-on-1** (tanggal, catatan, status umum, kemajuan tiap prioritas)
  dan HRD mencatat **Tinjauan Bulanan HRD** — pengganti baris 3 dan 4 tabel "Tindak Lanjut" di PDF. Pegawai bisa
  menanggapi tiap sesi. Sesuai keputusan pemilik, aplikasi **hanya mencatat**: tidak ada hitungan atau penanda terlambat.
- Pantauan HRD menampilkan jumlah dan tanggal terakhir sesi serta tinjauan per pegawai.
- Ekspor Dataset baru **Rencana Pengembangan & 1-on-1** (bernama, 3 lembar).
- Butuh perubahan database **0056** (sesudah 0055).

### 2026-11-03 — Rencana Pengembangan Tahap 1 (di `dev`, belum di production)
- **Bagian 5, 7, dan 8 PDF laporan kini diisi di aplikasi** (permintaan pemilik), supaya HRD bisa memantau tindak
  lanjut 1-on-1. Menu baru **Rencana Pengembangan** untuk semua peran, dan **Pantauan Rencana Pengembangan** untuk HRD
  dan Direksi.
- Pegawai mengisi prioritas (bisa lebih dari satu) setelah laporannya Final, lalu **Kirim ke Atasan**. Atasan menulis
  komentar dan **Setujui** atau **Minta Perbaikan**; terakhir pegawai **berposisi HRD** menekan **Setujui (HRD)** →
  **Disepakati**. Setiap persetujuan mencatat nama dan waktu, menggantikan tanda tangan di PDF.
- Rencana melekat ke **periode laporan**, bukan periode aktif: laporan Q3 2026 menghasilkan Rencana Pengembangan
  Q4 2026 yang tetap bisa diisi walau periode aktif sudah Q4. HRD menetapkan batas "rencana disepakati" (informasi
  saja) dan menutup rencana per periode.
- Atasan: koordinator untuk binaannya, SPV untuk anggota lain dan koordinator, Direksi untuk SPV dan pemimpin tim,
  HRD untuk pegawai tanpa SPV/koordinator. Rencana Direksi tanpa persetujuan. Tidak memengaruhi skor maupun laporan.
- Butuh perubahan database **0055** (sesudah 0054). Sesi 1-on-1 dua mingguan dan ekspor menyusul (Tahap 2–3).

### 2026-11-03 — Catatan di Luar Pemetaan masuk ekspor Bahan Laporan (di `dev`, belum di production)
- Ekspor **Bahan Laporan per Pegawai** kini punya lembar ke-4 **Catatan di Luar Pemetaan** (permintaan pemilik), sebagai
  bahan bagian "Masukan Lain dari Penilai" di PDF laporan. Isinya periode, pegawai, divisi, aspek, dan isi catatan saja,
  tanpa nama, hubungan kerja, atau tanggal penulis. Lembar ini hanya ikut bila diekspor dari Mode Admin.

### 2026-11-03 — Rentang tanggal periode di kotak evidence (di `dev`, belum di production)
- Di formulir penilaian, di atas kotak **Komentar / Bukti Perilaku (Evidence)** kini tertulis rentang tanggal
  periode berjalan (mis. Q4 2026: 01 Okt 2026 – 31 Des 2026), dan contoh isian di dalam kotak ikut menyebutnya.
  Tujuannya (permintaan pemilik): penilai menulis bukti dari kejadian kuartal itu saja. Hanya petunjuk; isi
  evidence tidak diperiksa tanggalnya.

### 2026-11-03 — Catatan di Luar Pemetaan (di `dev`, belum di production)
- **Pegawai bisa mengirim catatan anonim kepada HRD tentang rekan di luar daftar penilaiannya** (permintaan
  pemilik, untuk Q4 2026). Di tab Pengajuan ada kartu baru **Catatan di Luar Pemetaan**: pilih rekan, pilih satu
  aspek budaya, tulis kejadiannya (minimal 20 karakter). Tanpa nilai, tanpa pertanyaan dari HRD.
- **Ini bukan Ad-Hoc.** Penambahan rekan Ad-Hoc instan **tetap dicabut** sejak Q3 2026, dan **Ajukan Penilaian**
  tetap berjalan seperti biasa. Catatan tidak menambah pemetaan, tidak menjadi penilaian, dan **tidak memengaruhi**
  Skor 360°, Skor Akhir, rerata nilai, Progress 360, Kepatuhan, potongan keterlambatan, tugas, maupun angka
  "x dari y" penilaian wajib.
- **Anonim sejak penyimpanan:** nama pengirim dan waktu kirim tidak disimpan sama sekali, catatan tidak masuk Log
  Aktivitas, dan urutan tampil mengikuti abjad isi (bukan urutan kirim). Pegawai tidak punya riwayat catatan;
  sesudah kirim hanya muncul konfirmasi. Catatan tidak bisa diubah atau dihapus.
- **Hanya HRD di Mode Admin yang membaca**, di Rincian Komentar laporan pegawai, di dalam kartu tiap aspek.
  Keputusan pemilik: HRD Admin **juga** melihat catatan tentang dirinya sendiri (tetap anonim), karena kalau tidak,
  catatan tentang HRD Admin tidak terbaca siapa pun. SPV, Koordinator, Direksi, Tinjauan Hasil Akhir, pemegang akses
  Review, HRD Mode SPV, dan pegawai yang dinilai tidak menerimanya. Catatan **tidak ikut tercetak** saat Unduh PDF,
  supaya tidak terbawa ke PDF yang dibagikan ke pegawai.
- Dibuka bersama form penilaian: bisa dikirim selama form dibuka HRD (deadline tidak menutupnya), tidak bisa saat
  tahap tinjau pemetaan. Penilai eksternal (vendor/freelance) **belum** boleh mengirim (keputusan pemilik).
- Butuh perubahan database **0054**.

### 2026-11-03 — Email Rilis Laporan bisa dijadwalkan (di `dev`, belum di production)
- **HRD bisa menjadwalkan Email Rilis Laporan** (permintaan HRD). Di dialog Email Rilis ada pilihan **Kirim
  sekarang** atau **Jadwalkan** (tanggal + jam WIB). Pada jam itu email terkirim sendiri, bertahap, sampai ±30
  menit sesudahnya. Keputusan pemilik (dari diskusi 2026-10-16):
  - **penerima dikunci** saat menjadwalkan, dan daftar penerima bisa dicentang sehingga pegawai tertentu bisa
    ditahan dulu;
  - **isi email dikunci** bersama jadwal; HRD bisa melihat, mengubah, atau membatalkan selama belum mulai terkirim;
  - saat jam tiba, syarat dicek ulang (laporan Final, folder terisi, punya email); yang sudah pernah dikirimi
    tidak dikirimi lagi;
  - hasil ("N terkirim · N dilewati · N gagal" beserta nama) tampil di dialog dan tercatat di Log Aktivitas.
- Pemicu jadwal berjalan otomatis lewat GitHub setiap ±10 menit (paket Vercel gratis tidak mendukung jadwal per
  menit). Butuh perubahan database 0053 dan satu kode rahasia yang dipasang sekali oleh pemilik.
- Kirim manual tidak berubah, hanya caranya kini berbagi satu inti dengan jadwal.

## Oktober 2026

### 2026-10-16 — Pemeriksaan kode otomatis bersih (belum di production)
- Semua 49 temuan pemeriksaan gaya kode (lint) dibereskan, dan pemeriksaan ini kini ikut berjalan otomatis di setiap
  PR. Tampilan dan perilaku tidak dimaksudkan berubah. Yang terasa sedikit berbeda (lebih baik):
  - isian di panel Manajemen Akses tidak lagi berisiko hilang/kehilangan fokus saat halaman memperbarui diri;
  - kalender pemilih tanggal, daftar pilihan bercari, dan tabel bercari me-reset tampilan tepat saat dibuka/diketik,
    tanpa kedip render ganda.
  Simpan otomatis penilaian 360° dan ringkasan sengaja tidak diubah.

### 2026-10-16 — Gelombang 3: detail laporan sadar mode, pesan Manajemen Akses (di `dev`, belum di production)
- **Detail laporan pegawai lain kini mengikuti mode HRD.** Dulu pemegang izin HRD berposisi Pegawai yang membuka
  alamat detail laporan saat di mode posisi asli tetap mendapat tampilan HRD penuh. Kini tampil pesan "hanya
  tersedia di Mode Admin"; di Mode Admin tidak berubah. Koordinator yang juga ber-izin HRD mendapat tampilan
  Koordinator saat di mode posisi asli.
- **Manajemen Akses:** setelah memberi akses (per peran atau per pegawai), pesan hasilnya tetap terlihat walau
  panelnya tertutup. Jumlah penerima per peran tidak lagi ikut menghitung pemberi akses sendiri, yang memang
  tidak pernah diberi (temuan uji rilis 15 Oktober).

### 2026-10-16 — Skor 360° resmi di Ekspor Ringkasan per Pegawai; aturan kerja `dev`
- **Ekspor "Penilaian 360° Lengkap" → lembar Ringkasan per Pegawai** kini juga berisi **Skor 360° resmi**
  (angka yang dipakai Rekap, Dashboard, dan laporan), potongan telat, dan **selisih**. Lembar ini menghitung Skor
  360° langsung dari nilai terbaru, sehingga bisa berbeda dari skor resmi bila ada penilaian berubah setelah
  Hitung Ulang. Selisih bukan 0 = perlu Hitung Ulang (kecuali Q1 2026 hasil impor, yang memang tidak dihitung ulang).
  Rencana lama agar Rekap ikut menghitung langsung dibatalkan, karena Rekap akan berbeda dari Dashboard dan laporan.
- **Perubahan kecil kini boleh langsung masuk `dev`** (keputusan pemilik) setelah tes, pemeriksaan tipe, dan build
  lulus. `main` tetap hanya lewat PR yang disetujui pemilik.

### 2026-10-16 — Keterangan "Belum Terbaca" diseragamkan
- **Tabel Hasil Seluruh Pegawai (Dashboard) dan Rekapitulasi Kuartal kini mengikuti Kompilasi.** Pegawai yang KPI-nya
  baru 1 dari 3 bulan kuartal terisi ditulis **Belum Terbaca**, bukan A/B/C atau kategori Skor Akhir. Dulu
  Kompilasi sudah mengeluarkan mereka dari klasifikasi, tetapi kedua tabel tetap memberi kelas sehingga jumlahnya
  tidak cocok. Angka KPI, 360°, dan Skor Akhir tetap tampil. Filter Player di Tabel Hasil mendapat pilihan
  "Belum Terbaca".
- Lanjutannya, **Monitor Kinerja, Laporan Kinerja Tim, dan Ekspor Rekap** juga menulis **Belum Terbaca** untuk
  pegawai yang sama (kolom Player; di Ekspor juga kolom kategori). Kini semua halaman sepakat.
- Di Kompilasi, kotak **HRD Review** dan **Belum Terbaca** kini berdampingan kiri-kanan.
- Keterangan "Skor Akhir (live)" di Tabel Hasil dihapus karena keliru: laporan Final memang sudah memakai angka
  tersimpannya.

### 2026-10-16 — Setelah rilis Q3: huruf kembali seperti semula, pemberitahuan di atas
- **Huruf kembali seperti sebelum rilis** (permintaan pengguna). Rilis Q3 ikut membetulkan cara aplikasi memuat
  huruf rancangan (Montserrat), yang ternyata selama ini tidak pernah termuat. Akibatnya huruf tiba-tiba terlihat
  lebih lebar. Kini aplikasi kembali memakai huruf bawaan perangkat yang sudah biasa dilihat pengguna.
- **Pemberitahuan "Aplikasi baru saja diperbarui" dan "Perubahan TIDAK tersimpan" pindah ke atas tengah layar**
  (permintaan pengguna), agar tidak menutupi tabel dan tombol di bagian bawah.

### 2026-10-16 — Rilis Q3 ke production
- **Isi `dev` dirilis ke production** (keputusan pemilik), setelah laporan Q3 Final (53 pegawai) dan email rilis
  laporan terkirim ke pegawai: perbaikan audit gelombang 1, 2, 2b, **kunci laporan Final** (berlaku juga untuk laporan
  Q3 yang sudah Final), nama penilai tak terkirim di tampilan HRD, layar Review Penilaian, Mode Maintenance (belum
  diaktifkan), filter Divisi, dan PDF panduan versi 1 Oktober apa adanya. Perubahan database 0048 dan 0049
  dijalankan di production hari yang sama.
- Fitur yang sama sempat dibuat dua kali sehingga penggabungan bentrok di 4 tempat (finalisasi massal, tombol
  Hitung Ulang, dan daftar cek database); diselesaikan dengan mempertahankan perilaku kedua versi.
- Langkah uji tambahan (nama penilai, bagian yang bentrok, Review Penilaian, filter Divisi) belum dijalankan;
  pesan perubahan untuk HRD, SPV/Koordinator, dan pegawai disiapkan.

### 2026-10-16 — Keputusan menjelang rilis Q3
- **Fitur 13–16 Oktober sudah langsung di production** (rilis lebih awal, keputusan pemilik): Impor & format
  Ringkasan, Folder Laporan, ukuran tabel tetap, Email Rilis Laporan, kokpit 3 langkah, sebab tombol Finalisasi
  nonaktif, pesan aksi gagal, dan Riwayat Laporan. Perubahan database **0050, 0051, 0052** sudah dijalankan di
  staging dan production. Rilis Q3 kini berisi sisa `dev` yang belum di production (perbaikan audit gelombang 1,
  2, 2b, kunci laporan Final, Mode Maintenance, Review Penilaian, filter Divisi, PDF panduan, 0048 dan 0049).
- **Satu fitur dibuat sekali.** Fitur-fitur di atas sempat dibuat dua kali (versi untuk production dan versi
  untuk `dev`), sehingga penggabungan rilis Q3 bentrok di 4 file. Mulai sekarang setiap perubahan yang masuk
  production langsung disinkronkan kembali ke `dev`. Branch `main` kini dilindungi: wajib lewat PR yang lulus
  pemeriksaan otomatis.
- **Laporan diri sendiri pemegang izin HRD — risiko diterima secara sadar.** HRD tetap mengurus laporannya sendiri
  (meringkas, merilis, memfinalisasi) dan tetap melihat komentar anonim di laporannya, karena tidak ada orang lain
  yang mengurus laporan HRD admin. Usulan aturan database yang melarang membaca penilaian atas diri sendiri tidak
  dikerjakan. Nama penilai tetap tidak dikirim ke browser.
- **PDF panduan ikut rilis Q3 apa adanya.** Isinya belum direvisi; revisi menyusul dan belum menjadi prioritas.
- **Riwayat Laporan dipakai mulai kuartal berikutnya.** Usulan menampilkan kejadian lama dari Log Aktivitas di
  panel itu dibatalkan karena tidak diperlukan.

### 2026-10-16 — Riwayat Laporan (langsung ke production)
- **Setiap perubahan ACC, status, dan Skor Akhir kini tercatat oleh database** (permintaan pengguna, setelah kasus
  "sudah ACC tanggal 15" yang tidak bisa dibuktikan). Dulu jejaknya hanya di Log Aktivitas yang dicatat aplikasi
  dan harus dibaca lewat SQL. Kini:
  - database mencatat sendiri setiap perubahan (nilai lama, nilai baru, jam, pelaku), apa pun jalurnya;
  - HRD bisa membukanya di panel **Riwayat Laporan** pada halaman detail laporan, dalam kalimat biasa
    (mis. "ACC dibatalkan — karena laporan disimpan sebagai Draf");
  - di tabel Review & Finalisasi, tanda **✔ ACC** menampilkan siapa dan kapan saat kursor diarahkan.
  Butuh perubahan database 0052. Riwayat dimulai sejak perubahan itu dijalankan.

### 2026-10-16 — Aksi yang gagal tersimpan kini terlihat (langsung ke production)
- **Kasus ACC 15–16 Okt:** HRD yakin sudah memberi ACC sejak 15 Okt, tetapi database dan log tidak pernah menerimanya.
  Penyebab paling mungkin: tombol gagal terhubung ke server (mis. halaman sudah terbuka sebelum aplikasi
  diperbarui pukul 16.52/16.56/20.42) dan tidak menampilkan pesan apa pun. Perbaikan:
  - tombol penting (ACC, Simpan Draf, Rilis, Finalisasi, finalisasi massal, Hitung Ulang, email rilis) menampilkan
    pesan **"perubahan TIDAK tersimpan, muat ulang halaman"** bila gagal terhubung;
  - ACC menampilkan **"ACC tersimpan pukul HH.MM"** setelah berhasil;
  - muncul banner **"Aplikasi baru saja diperbarui, muat ulang"** bila halaman sudah lama terbuka saat ada pembaruan,
    dan peringatan merah bila aksi di tombol mana pun gagal terkirim;
  - Log Aktivitas finalisasi massal mencatat **nama** pegawai yang difinalisasi, dilewati, dan gagal (dulu hanya jumlah).

### 2026-10-15 — Kokpit Review & Finalisasi jadi 3 langkah (langsung ke production)
- **Kokpit Review & Finalisasi disederhanakan** (permintaan pengguna: "terlalu banyak tombol, membingungkan"). Lima tombol
  yang dulu tersebar kini menjadi **tiga langkah berjajar**: ① Hitung Skor 360° → ② Finalisasi Laporan → ③ Kabari
  Pegawai. Tiap langkah menampilkan ringkasan singkat, dan hanya langkah yang sedang perlu dikerjakan yang
  tombolnya hijau. Keputusan pengguna:
  - tombol **Hitung Ulang** mati ("✓ Mutakhir") bila tak ada perubahan, supaya tidak ditekan tanpa alasan; jalan
    darurat "Hitung ulang paksa" tetap ada di menu ⋯;
  - kotak langkah berjajar ke samping, bukan bertumpuk (di HP otomatis bertumpuk);
  - penjelasan panjang dipindah ke ikon ⓘ, Atur Bobot dan Flag Kepatuhan jadi tautan kecil.
  Tombol Finalisasi yang nonaktif menyebut sebabnya ("Menunggu ACC (N)", "Masih ada draf (N)", "✓ Semua sudah
  Final"), bukan "Belum ada yang siap" yang menyesatkan saat semua laporan sudah Final. Tidak ada fungsi yang dihapus.

### 2026-10-15 — Email Rilis Laporan (langsung ke production)
- **Email Rilis Laporan dari Review & Finalisasi** (permintaan pengguna). HRD bisa mengabarkan pegawai bahwa PDF
  laporannya sudah bisa diunduh di Laporan Hasil Saya, **massal** (tombol di kokpit) atau **per pegawai** (ikon ✉
  di baris tabel). Isi email mengikuti dokumen HRD "Komunikasi Rilis Laporan PA Q3 2026", dibuat berlaku untuk
  periode mana pun. Keputusan pengguna:
  - email mengarahkan ke **portal** (bukan tautan Drive langsung), jadi "kami sampaikan melalui email ini"
    diganti "dapat Anda unduh melalui portal";
  - bagian yang berubah tiap kuartal (urutan siklus, Tahapan Selanjutnya) **diisi HRD saat kirim**; periode,
    bulan, aspek budaya, dan kategori skor otomatis dari data;
  - dua gambar (panduan setelah menerima laporan, cara mengunduh PDF) disisipkan **setelah isi email**, dengan
    kalimat cara mengunduh di antaranya. Gambar diunggah HRD per periode karena isinya bertuliskan kuartal.
  Hanya pegawai yang laporannya Final dan Folder Laporannya terisi yang dikirimi. Ada tombol kirim uji ke email
  sendiri, dan tiap pengiriman tercatat agar tidak terkirim dua kali tanpa sengaja. Butuh perubahan database
  0051 untuk gambar; tanpa itu email tetap terkirim tanpa gambar.

### 2026-10-15 — Ukuran tabel tetap (langsung ke production)
- **Ukuran tabel tidak lagi berubah-ubah** (permintaan pengguna). Saat pindah halaman tabel, menyaring, mencari,
  atau berganti tab, kolom dan tinggi tabel dulu ikut bergeser. Penyebabnya: scrollbar halaman yang muncul-hilang
  mengubah lebar layar; halaman terakhir yang barisnya lebih sedikit membuat tabel memendek dan tombol halaman
  melompat; dan teks panjang yang terlipat membuat baris lebih tinggi. Kini:
  - tempat scrollbar selalu disediakan, jadi lebar layar tetap;
  - tinggi area tabel hanya bisa bertambah (mengikuti halaman terpanjang yang pernah tampil) dan tombol
    halaman tetap di bawahnya, jadi tak ada yang melompat;
  - isi sel dibatasi **satu baris** (keputusan pengguna); teks yang terpotong "…" tampil utuh saat kursor
    diarahkan ke situ;
  - kolom daftar Penilaian dikunci agar tidak bergeser saat berpindah tab.
  Berlaku di semua tabel berhalaman, termasuk heatmap Monitor, Dashboard, Laporan Tim, Audit, dan Log Akses.
  Lebar heatmap tetap mengikuti jumlah aspek periode yang dipilih. Progress 360 tidak diubah karena barisnya
  bisa dibuka-tutup.

### 2026-10-15 (di `dev`, belum di production)
- **Uji rilis Q3 dijalankan** di database staging dengan daftar [UJI-RILIS-Q3.md](UJI-RILIS-Q3.md): 53 langkah lulus,
  0 gagal. Kunci laporan Final, Buka Kembali, ACC, Pemetaan, potongan telat, Manajemen Akses, Kelola Pegawai,
  Ekspor, dan aktivasi periode bekerja sesuai rencana. Temuan: Skor Akhir bisa berubah saat laporan dibuka kembali
  lalu difinalisasi ulang (potongan telat tertunda ikut diterapkan; benar, tetapi perlu diketahui HRD), dan pesan
  kecil di Manajemen Akses (dicatat untuk gelombang 3). Data uji di staging sudah dikembalikan.
- **Nama penilai tidak lagi terkirim ke browser di tampilan HRD** (2026-10-14). Sebelumnya nama itu ikut terkirim
  walau tak pernah tampil di layar (terbaca lewat alat developer). Kini dibuang di server; tampilan tak berubah,
  komentar anonim tetap ada. Ikut diperbaiki: aplikasi bisa dijalankan lagi di mode pengembangan.

### 2026-10-14 (langsung ke production atas keputusan pemilik, juga di `dev`)
- **"Unduh PDF" pegawai membuka folder Google Drive** (permintaan pengguna). PDF hasil cetak aplikasi kurang rapi
  dibanding PDF yang disusun HRD. Kini HRD menyimpan tautan **satu folder Drive per pegawai** di Kelola Pegawai.
  Folder itu dipakai terus untuk semua kuartal (isi mis. *Nama - Q3 2026*). Tombol **Unduh PDF** di Laporan Hasil
  Saya membuka folder tersebut. Keputusan pengguna:
  - satu folder per pegawai, bukan per periode, dan tautan diisi lewat Kelola Pegawai (bukan impor Excel);
  - pegawai hanya bisa melihat dan mengunduh, diatur dengan berbagi **Pelihat** dan akses **Dibatasi** di Drive;
  - bila tautan belum diisi, tombol menampilkan "PDF belum tersedia, hubungi HRD".
  Tautan hanya dikirim ke pemiliknya, dan hanya bila ia sudah punya laporan Final. Tombol Unduh PDF di laporan
  yang dibuka HRD/SPV/Direksi tetap mencetak dari aplikasi. Isi PDF di Drive tidak diperiksa aplikasi, jadi HRD
  wajib memastikan tak ada nama penilai dan PDF diganti bila laporan dibuka kembali.

### 2026-10-13 (langsung ke production atas permintaan pengguna, lalu digabung ke `dev`)
- **Impor Ringkasan dari Excel** di halaman Review & Finalisasi (permintaan pengguna). Ringkasan aspek dan
  ringkasan pertanyaan kualitatif banyak pegawai bisa diisi sekaligus dari Excel, tidak perlu diketik satu per
  satu di tiap laporan. Formatnya sama dengan lembar Ringkasan Naratif di Ekspor, jadi bisa unduh, sunting,
  lalu unggah lagi. Keputusan pengguna:
  - isi file **menimpa** ringkasan jenis yang sama, dan item yang tidak tercantum terhapus;
  - sel kosong dilewati (isi lama tetap);
  - boleh dipakai HRD dan penerima akses Review & Finalisasi (Meringkas/Finalisasi), sesuai lingkupnya.
  Pengaman tambahan: baris bermasalah memblokir baris lain milik pegawai dan jenis yang sama, supaya salah ketik
  nama aspek tidak menghapus ringkasan yang benar. Laporan Final tidak diubah, skor tidak tersentuh.
- **Ringkasan tampil rapi** (permintaan pengguna, mengikuti contoh laporan PDF): huruf tebal, poin berindentasi,
  dan paragraf, dengan tanda sederhana di teks (`**tebal**`, baris diawali `- ` atau `* ` = poin). Berlaku untuk
  hasil impor maupun ketikan, di layar dan di PDF. Ringkasan lama tanpa tanda tampil seperti dulu. Skor dan label
  kategori di judul aspek sengaja tidak ditambahkan (keputusan pengguna: teks saja).

### 2026-10-12 (di `dev`, belum di production)
- **Laporan Final kini terkunci** (keputusan pemilik; dirilis ke production setelah finalisasi Q3). Dulu, setelah
  laporan Final, rerata KPI, Skor 360°, dan skor aspek di laporan masih bisa bergeser bila ada yang mengubah data,
  sementara Skor Akhir tetap angka lama. Kini, selama laporan seorang pegawai Final, data yang memengaruhi
  laporannya tidak bisa diubah sampai HRD menekan **Buka Kembali (ke Draf)** (dulu "Kembalikan ke Draf"):
  - ditolak dengan pesan: input/edit/impor/hapus KPI (juga bila bulannya dipakai periode lain tempat pegawai itu
    Final), penilaian 360° untuknya (kirim/kirim ulang), Paksa Selesai, Batalkan/Pulihkan Validitas, koreksi
    relasi/tambah penilai, potongan telat & bobot khususnya, serta finalisasi ulang tanpa membuka kembali;
  - dilewati dan dihitung jumlahnya: Hitung Ulang Skor 360° dan Terapkan Potongan (termasuk penerapan otomatis);
  - terkunci untuk seluruh periode begitu ada satu laporan Final: bobot periode, pertanyaan & indikator,
    hidup/matikan 360° periode, dan hapus periode.
  Konfirmasi Buka Kembali menjelaskan bahwa ACC SPV/Direksi dihapus dan perlu diulang, dan pegawai tidak bisa
  melihat laporannya selama dibuka kembali. Tombol "Perbarui Laporan Final yang Berubah" dipertahankan sementara
  untuk merapikan selisih lama.
- **Perbaikan audit kode, gelombang 2b:**
  - **Pengaman skor Q1 2026 (hasil impor) lebih ketat**: bila pengecekannya gagal dibaca, perubahan ditolak (dulu
    dianggap boleh), dan potongan telat juga tak lagi bisa mengubah skor periode itu.
  - **ACC hanya untuk yang berhak**: tak seorang pun bisa meng-ACC laporannya sendiri; SPV hanya anggota timnya;
    HRD (Mode SPV) hanya pegawai sedivisi. HRD yang tak punya akses bagian Laporan kini bisa meng-ACC anggota
    divisinya, sama seperti SPV (dulu tidak bisa).
  - **Finalisasi massal jujur**: hanya laporan yang benar-benar tersimpan yang dihitung berhasil; yang gagal
    disebutkan namanya.
  - **Pengaturan Akses**: HRD tak bisa memberi akses halaman ke dirinya sendiri, dan isian izin tak bisa lagi
    salah terbaca.
  - **Batalkan/Pulihkan penilaian** kini memperingatkan bila Skor 360° belum ikut diperbarui, beserta langkahnya.
  - **Aktifkan & Hapus Periode** kini berjalan sekaligus (tidak tertinggal setengah jalan) setelah pembaruan
    database diterapkan; sebelum itu tetap memakai cara lama.
  - Perbaikan kecil: data periode lalu di Dashboard tak lagi berisiko terpotong; input KPI tak lagi membocorkan nama
    pegawai ke pengguna yang tak berwenang; `npm run lint` kembali berjalan (temuannya belum dibersihkan).
- **Perbaikan hasil audit kode, gelombang 2:**
  - **Grafik Dashboard dan Monitor kini memakai golongan skor yang sama dengan laporan.** Dulu pegawai dengan
    rerata KPI tepat di batas (mis. 79,996, tampil 80,00 "Memenuhi" di laporan) masuk irisan "Perlu Peningkatan"
    di diagram lingkaran dan batang distribusi, dan warna badge peringkat bisa tidak cocok dengan labelnya. Angka
    di tooltip dan kartu juga dibulatkan dengan cara yang sama seperti laporan. Laporan, skor tersimpan,
    finalisasi, dan ekspor tidak berubah.
  - **Daftar tugas HRD dan Monitor Kinerja tak lagi terpotong** bila datanya lebih dari 1.000 baris (mis. satu
    divisi besar dengan data KPI bertahun-tahun). Dulu sisanya hilang tanpa peringatan.
  - **Ekspor Excel tidak lagi menghasilkan file yang diam-diam tidak lengkap.** Bila pengambilan data gagal di
    tengah jalan, HRD mendapat pesan "Gagal mengambil data dari database … File tidak dibuat …" dan bisa
    mencoba lagi. Saat normal, isi file sama persis seperti sebelumnya.
  - **Pemegang izin HRD tidak bisa dipindah ke divisi lain** sebelum izinnya dicabut, agar izin HRD tidak
    tertinggal di luar divisi HRD-GA.
  - Tes baru untuk hitung ulang Skor 360°, potongan telat, finalisasi, buka/tutup periode, dan pengaturan akses.
    Beberapa perilaku yang tampak keliru ditemukan dan dicatat di RENCANA (belum diubah).
- **Perbaikan mendesak: potongan telat yang diubah ke 0 kini tersimpan** (dirilis terpisah ke production
  sebelum finalisasi Q3). Dulu, bila HRD sudah menetapkan potongan seorang pegawai (mis. −7) lalu mengubahnya
  menjadi 0 ("dikecualikan"), nilai lama −7 tetap berlaku di Skor 360°, padahal Log Aktivitas mencatat
  "Mengecualikan". Penyebabnya: nilai 0 disimpan tanpa menyertakan kolom nilainya, sehingga database
  mempertahankan angka lama. Kini nilai selalu disimpan, dan Log Aktivitas mencatat angka yang benar-benar
  tersimpan. Pegawai yang terdampak sebelum perbaikan perlu diatur ulang oleh HRD.
- **Perbaikan hasil audit kode, gelombang 1:**
  - **Nama penilai tidak lagi terkirim ke pemegang akses "Review & Finalisasi"** yang bukan HRD. Dulu nama
    penilai memang tidak tampil di layar, tetapi datanya ikut terkirim ke browser dan bisa dibaca lewat alat
    developer. Kini dibuang sebelum dikirim. Tampilan tidak berubah; komentar anonim tetap terlihat.
  - **Email pegawai tidak lagi ada di halaman login.** Halaman login bisa dibuka siapa saja, dan dulu memuat
    email semua pegawai aktif untuk dropdown "Pilih dari daftar". Dropdown tetap sama (nama, divisi, peran);
    email dicari oleh server saat pegawai menekan Masuk. Pesan gagal sengaja dibuat sama untuk semua sebab, agar
    tidak ketahuan apakah nama atau sandinya yang salah. Masuk dengan email manual tidak berubah.
  - **Menu "Monitoring & Audit KPI" langsung membuka Riwayat & Audit.** Dulu selalu jatuh ke Rekapitulasi.
  - Keputusan yang dicatat: pemegang akses Review boleh membaca komentar anonim sejak laporan masih draf (untuk
    menyusun ringkasan aspek); Monitor boleh menampilkan Skor 360° berjalan sebelum laporan dirilis; HRD hanya
    menginput KPI divisinya sendiri dan dirinya; izin HRD hanya untuk pegawai divisi HRD-GA; Progress 360 dan
    Flag Kepatuhan sengaja dipisah.
- **Mode Maintenance.** Halaman "Sedang Maintenance" untuk semua pengguna saat aplikasi dirawat, dinyalakan
  dari dashboard Vercel **tanpa deploy ulang**. Versi pertama memakai pengaturan yang butuh deploy ulang; di hari
  yang sama diganti ke saklar Edge Config. Sengaja tidak bergantung pada database, karena maintenance sering
  terjadi justru saat database dirawat. Hanya berlaku di production (agar versi uji `dev` tidak ikut terkunci).
  Hanya developer yang bisa lolos (lewat tautan rahasia, berlaku 12 jam); HRD pun ikut terkunci.
- **Layar "Review Penilaian" dikembalikan ke `dev`.** Sempat dikeluarkan pada 2026-10-02 untuk disimulasikan ke
  pegawai dulu. Isinya: ringkasan jawaban per aspek sebelum kirim, dengan tombol Edit. Tanpa rata-rata skor.
- **Penyeragaman tampilan tuntas**: Laporan Kinerja Tim, Tinjauan Hasil Akhir Direksi, halaman lupa/perbarui
  sandi, dan tampilan memuat. Keputusan pengguna: kartu ringkasan dan tabel pegawai di **Monitor ikut berubah**
  karena memakai komponen yang sama dengan Laporan Kinerja Tim. Warna label 4-Box dan Trend KPI tetap (dipakai
  juga Dashboard). Grafik Dashboard dan analitik Monitor tetap dibiarkan.
- **Filter Divisi di Monitoring & Audit KPI** untuk HRD dan pemegang akses. Filter menyaring di dalam lingkup
  akses, jadi tidak bisa dipakai menembus batas.
- **Langkah aktivasi "Lupa sandi?" diperbaiki**: email reset dikirim Supabase, jadi pengaturan email harus diisi
  di dashboard Supabase, bukan di Vercel. Diputuskan tetap dorman sampai Reset sandi oleh HRD merepotkan.
- **Tombol "Selanjutnya" macet di iPhone** (laporan 2026-06-26) ditutup karena tidak terulang selama pengisian
  Q3 2026. Bila muncul lagi: dugaan iOS Safari memakai ketukan pertama untuk menutup keyboard; perbaikan kandidat
  = merespons saat jari menyentuh, menutup keyboard lebih dulu, atau bar navigasi menempel.
- **Akses Direksi ke Monitor Kinerja Pegawai** tidak dibuat khusus; cukup diberikan lewat Manajemen Akses.
- **Dokumentasi dirapikan**: 23 file digabung menjadi 6 file inti. Branch lama `feature/review-penilaian` (sudah tercakup di `dev`) dan `docs/rapikan` dihapus.

### 2026-10-05 s.d. 10-08
- **Review & Finalisasi**: tombol Tinjau muncul untuk pegawai yang sudah dinilai walau skornya belum dihitung;
  Direksi tetap tampil walau Skor 360°-nya belum dihitung.
- **"Dinilai oleh" disamakan dengan Progress 360.** Dulu ikut menghitung pasangan nonaktif dan penilaian yang
  dibatalkan, sehingga tertulis "9/10" padahal Progress sudah 100%. Kini pasangan nonaktif tidak dihitung
  (kecuali pegawai yang dinilai sendiri sudah nonaktif), dan penilaian yang dibatalkan keluar dari total.
- **Umpan balik asli jadi tabel Rating | Komentar** per pertanyaan. Dulu nilai dan komentar ditampilkan sebagai
  dua daftar terpisah, sehingga nilai ke-n belum tentu milik komentar ke-n.
- **Siapa boleh melihat umpan balik asli (keputusan pengguna):** SPV melihat seluruh pegawai **sedivisi**
  (1 divisi = 1 SPV, koordinator dan timnya selalu sedivisi). Laporan **diri sendiri** tidak memuat umpan balik
  asli, kecuali untuk HRD Mode Admin dan Direksi. Anggota tim koordinator **wajib sedivisi**; anggota lama yang
  beda divisi ditandai untuk dilepas.
- **Ekspor baru "Bahan Laporan per Pegawai"** (3 lembar: Skor, Komentar Aspek, Komentar Esai).
- **Backup harian diperbaiki** (alat pembantu dipasang di folder terpisah karena galat npm).

### 2026-10-01 s.d. 10-02 (dirilis ke production 2026-10-02)
Keputusan HRD 2026-10-01 untuk Q3 2026:
- **4 status penilaian**: Belum Mulai · Sedang Diisi · Selesai – Tepat Waktu · Selesai – Terlambat, dari waktu
  kirim pertama. Paksa Selesai dan periode tanpa deadline dianggap tepat waktu. Tampil di Daftar Penilaian dan
  Progress 360 (kartu, chip, filter, info deadline).
- **"No Score"**: Skor 360° yang belum bisa dihitung tidak lagi tampil sebagai kosong/0.
- **Bobot 2 kelas otomatis** mulai Q3 2026: 40/60 bila penilai internal ≥ 2 orang, 60/40 bila 1 orang, 100%
  bila hanya satu sisi. 4 kelas dan bobot khusus pegawai tidak berubah.
- **HRD Review**: bila KPI **atau** 360° kosong, pegawai tidak lagi dianggap di bawah 80, tetapi berstatus HRD
  Review. Menggantikan kelompok "Data Belum Lengkap (1 Sumbu)" dari 2026-07-16.
- **Fitur Punishment dihapus.** Satu-satunya sanksi kini potongan keterlambatan −3 pada Skor 360° penilai.
  Input poin manual, kolom "Punish.", dan lembar ekspor Punishment dibuang. Tabelnya dibiarkan kosong. Sebagai
  gantinya Review & Finalisasi punya kolom **Potongan**, dan ekspor Kinerja punya lembar **Potongan Keterlambatan**.
- **Pembatalan validitas penilaian** dan **hapus pemetaan berdasar status**: penilaian terkirim tidak boleh
  dihapus; HRD bisa membatalkan validitasnya (disimpan sebagai arsip, tidak dihitung, kewajiban penilai gugur)
  atau memulihkannya. Hapus pemetaan hanya untuk Belum Mulai/Draft dengan alasan wajib.
- **Penilaian terkirim terkunci setelah deadline** (tombol menjadi Lihat). Yang belum terkirim tetap boleh
  dikirim (tercatat terlambat).
- **Tampilan kartu di HP** untuk Daftar Penilaian, dengan progres draf.
- Pemetaan tampil berdampingan; hitungan tenggat sidebar kini menuju **deadline penilaian**; lebar kolom tabel tetap.
- **Panel "Penilaian Ajuan"** di Progress 360. Ajuan tetap Opsional (tidak masuk kartu Wajib) tetapi tetap kena
  potongan. Notifikasi HRD dipisah Wajib vs Ajuan; dulu hitungannya selisih satu dengan kartu Wajib.
- **Persiapan tutup Q3**: Hitung Ulang ditolak bila bobot periode belum disimpan (dulu tertulis "pakai bawaan");
  **pengaman Q1** — skor 360° Q1 hasil impor tidak bisa tertimpa walau periodenya dibuka kembali; notifikasi
  ajuan disetujui dan permohonan diputuskan; **backup otomatis harian terenkripsi** (karena repo publik).
- Perbaikan Kirim Ulang. Layar Review Penilaian ditahan di cabang terpisah menunggu simulasi.

## September 2026

### 2026-09-30 — menutup celah yang hanya bisa dipakai lewat akses langsung ke database
Hasil audit (bukan lewat tombol aplikasi):
- Kirim penilaian diperiksa untuk **semua** indikator aktif, dan ditolak bila ada nilai, bukti (≥ 20 karakter),
  atau esai yang kurang.
- Isi penilaian hanya bisa ditulis saat periode aktif, 360° dibuka, formulir terbuka, dan pasangan aktif.
- Persetujuan permohonan memakai pasangan yang tertulis di permohonan dan diperiksa ulang.
- **Batas akses rekan HRD kini ditegakkan di database untuk perubahan data** (melihat tetap penuh).
- Izin (HRD Admin, bagian HRD, Koordinator) dan akun HRD/Direksi hanya bisa diubah HRD berakses penuh; tak ada
  yang bisa mengubah izin dirinya sendiri.
- ACC hanya di periode aktif dan selalu tercatat. Direksi hanya bisa merespons rencana suksesi yang diajukan.
- KPI pegawai eksternal ditolak. Pertanyaan hanya bisa diubah untuk periode aktif; esai yang sudah dijawab tak bisa dihapus.
- Total bobot = 100 dan aturan penilaian diri dijaga di database.
- Tautan "kembali ke halaman" setelah login tidak bisa diarahkan ke situs lain.
- Pemegang akses Review tidak bisa mengubah/memfinalisasi laporannya sendiri.
- Pemeriksaan keamanan otomatis bertambah 15 menjadi **56**.

### 2026-09-29 — audit besar & penyeragaman
- **Skor Akhir seragam di semua halaman (keputusan HRD).** Dulu dihitung di ±12 tempat dengan aturan berbeda
  (sebagian halaman memakai skor 360° saja bila KPI kosong, sebagian tidak; angka 79,996 tampil "80,00" tetapi
  dikelaskan di bawah 80; Laporan Tim menampilkan angka tersimpan apa pun statusnya). Kini satu rumus, rerata
  KPI dibulatkan hanya di akhir, klasifikasi atas angka terbulat, dan laporan Final selalu menampilkan angka
  tersimpan. Hanya Review & Finalisasi yang menunjukkan selisih. Dicek ke data: tidak ada kategori bergeser.
- **Pembulatan tampilan diperbaiki** (mis. 84,925 dulu tampil "84,92").
- **Trend KPI berdasar jumlah bulan terisi** (definisi HRD): kosong = belum ditetapkan, 0 = nilai sungguhan.
  Aturan lama "dua bulan 0 → Belum terbaca" dihapus. Pengecualian "Belum terbaca" kini juga di tren tahunan,
  distribusi per kuartal, dan mode "semua kuartal".
- **Kerapian 360°:** total bobot wajib 100% (dulu bebas, dan bobot semua 0 membuat pegawai hilang dari hasil);
  bobot khusus pegawai dipakai di semua perhitungan per pegawai (dulu hanya saat Hitung Ulang); tanda "perlu
  hitung ulang" juga menyala saat bobot berubah; skor pegawai yang tak lagi punya penilaian dihapus saat Hitung
  Ulang; galat membaca data kini menghentikan simpan/finalisasi (dulu Skor Akhir diam-diam = 360° saja).
- **ACC tercatat** di Log Aktivitas dan **batal** bila laporan kembali ke draf atau dirilis ulang dengan skor
  berbeda. Finalisasi massal melewati laporan yang skornya berubah sejak di-ACC.
- **Rencana kunci periode permanen dibatalkan** atas permintaan pengguna: periode terkunci tetap boleh dibuka
  kembali; laporan Final aman karena angkanya tidak berubah sendiri.
- Hapus periode kini mencatat jumlah nilai KPI dan jejak audit yang ikut terhapus.
- **Pengetatan akses langsung ke database:** penilaian hanya untuk pasangan aktif (dulu bisa menyuntik nilai
  untuk rekan mana pun); penilai tak bisa menurunkan penilaian terkirim jadi draf; SPV hanya bisa mengubah ACC
  dan hanya setelah rilis; KPI periode terkunci tak bisa diubah; pegawai yang dinilai tak bisa membaca data
  mentah tentang dirinya.
- **Kerahasiaan penilai (keputusan HRD):** siapa menilai siapa hanya untuk HRD. Pegawai tahu siapa yang **ia**
  nilai, bukan siapa yang menilainya. SPV dan Direksi tak lagi membaca pemetaan. **KPI hanya bisa diubah lewat
  aplikasi** (termasuk oleh HRD), dan skor + jejak audit ditulis bersamaan.
- **HRD bisa menetapkan nilai potongan** per pegawai (0 = dikecualikan). **Ajuan ikut potongan** mulai Q3 2026.
  Potongan diterapkan otomatis saat halaman Kepatuhan/Review dibuka dan sebelum simpan/finalisasi. Jadwal
  otomatis untuk potongan sempat dibuat lalu **dinonaktifkan** atas permintaan pengguna.
- **Pilihan N/A dicabut** (perhitungannya perlu divalidasi; data N/A saat itu 0). **Exposure Check dicabut total**.
- **Panduan BARS dengan key point** per nilai.
- **Nama menu disederhanakan:** "Review Hasil Akhir" (HRD) → **Review & Finalisasi**; halaman Direksi →
  **Tinjauan Hasil Akhir**. Tombol Hitung Ulang Skor 360° kini **hanya satu** (di Review & Finalisasi). Tombol
  "Finalisasi Ulang yang Berubah" → **② Perbarui Laporan Final yang Berubah**.
- **Bersih-bersih aturan lama:** flag "Belum self-assessment" dihapus (dulu menandai semua pegawai); pemegang
  akses non-HRD di Progress 360 dan Kepatuhan hanya melihat jumlah.
- Repo GitHub dijadikan **publik**. Daftar revisi isi 4 PDF panduan dibuat.

### 2026-09-18 — deadline penilaian & potongan keterlambatan (keputusan pengguna)
- HRD menetapkan **Deadline 360°**. Formulir **tidak** ditutup otomatis. Tepat waktu/terlambat dilihat dari
  **waktu kirim pertama**, dicatat jam server, karena waktu kirim biasa tertimpa setiap kali penilaian diedit.
- Penilai yang terlambat kena **−3 sekali** pada **Skor 360° miliknya** (bukan per penilaian, bukan Skor Akhir).
  Penilaian yang terlambat tetap dihitung penuh untuk yang dinilai.
- Awal pekerjaan Penilaian Q3 tahap 1–2.

## Agustus 2026
- **Penyeragaman tampilan dimulai** (dari gaya "template dashboard" ke palet resmi): acuan halaman Kelola
  Periode dan sidebar. Warna utama diganti hijau Infarm; huruf Montserrat; angka memakai huruf monospace.
  Halaman diubah bertahap; grafik Dashboard dan analitik Monitor sengaja dibiarkan atas permintaan.
- **Halaman Beranda dihapus** (2026-08-08); alamat utama langsung mengarah ke halaman awal tiap peran.
  Tab **Status Siklus** pindah ke Kelola Periode.
- **Konfirmasi hapus Ad-Hoc** jadi jendela di dalam aplikasi (2026-08-21) — demi konsistensi tampilan, bukan
  pengaman keteledoran.
- Koreksi pemetaan, periode di Laporan Tim, batas input KPI pegawai nonaktif mengikuti tanggal keluarnya.

## Juli 2026

### 2026-07-24 — Manajemen Akses "penerima-dulu" & izin 3 tingkat
- **Alasan:** dulu ada dua tempat memberi akses (akses halaman vs izin peran) dan kata "peran" punya dua arti.
  Kini satu alur: pilih **siapa** (pegawai / peran / halaman) → lihat semua aksesnya → beri/ubah/cabut.
- **Izin 3 tingkat** (Lihat / Meringkas / Finalisasi). Keputusan pengguna: peran "meringkas tanpa finalisasi"
  dipertahankan. Akses edit lama otomatis menjadi Finalisasi agar tidak ada yang diam-diam kehilangan kemampuan.
- **Peninjau Lintas Divisi dipensiunkan** sebagai fitur tersendiri; kini = akses Review & Finalisasi + lingkup
  "Selain divisinya" + Meringkas. Menu "Review Lintas Divisi" dihapus. Finalisasi kini bisa oleh HRD **atau**
  pemegang akses Finalisasi dalam lingkupnya.

### 2026-07-21 s.d. 07-22 — Manajemen Akses tahap lanjut
- Akses Review untuk non-HRD kini bisa **mengedit/memfinalisasi** (ditegakkan server).
- Lingkup **Diri sendiri**; lingkup boleh **lebih dari satu** (membalik keputusan 07-21 yang "pilih satu").
- **Akses per peran** diterapkan ke anggota **saat itu**; pegawai baru **tidak** otomatis ikut (keputusan).
  Sebagai gantinya ada kartu **Pegawai Baru**. Peringatan saat memberi izin edit ke peran luas.
- Lingkup **Tim naungannya** untuk koordinator (per daftar tim, bukan per divisi). "Supervisor" = "SPV".
- Tata letak tiga kolom.

### 2026-07-20
- **Laporan Hasil Saya lintas periode**: laporan Final tetap bisa dibuka setelah periodenya ditutup.
- Hitungan "laporan belum difinalisasi" di dialog Kunci & Akhiri disamakan dengan sidebar (dulu 6 vs 10 karena
  penilai eksternal ikut terhitung).
- **Skor 360° Q1 2026 diimpor ulang dengan presisi tinggi** dari Looker (250 nilai aspek, 50 skor utama,
  1 penilaian baru; 3 pegawai yang belum bergabung saat Q1 sengaja di luar). Backup dibuat sebelumnya.
- **6 nilai KPI dikoreksi langsung di database** atas permintaan (Q1 dan Juni), tercatat di jejak audit.
- Akses Review & Finalisasi untuk non-HRD tahap 1 (lihat saja).
- Ditemukan selisih skor 360° antar-lembar di satu file ekspor (masuk RENCANA).

### 2026-07-17 s.d. 07-20 — akses HRD per bagian & konsol Manajemen Akses
- **Akses HRD per bagian** (diminta 2026-06-30): HRD bisa membatasi rekan HRD ke sebagian halaman admin.
  Kesimpulan diskusi: layak dan tidak membuat aplikasi "terlalu dinamis", karena yang berubah adalah data, bukan
  kode. Kuncinya **katalog bagian tetap** (bukan alamat bebas). Bagian berisi data sensitif tidak cukup hanya
  disembunyikan dari menu.
- **Struktur Organisasi** (bagan & daftar).
- **Konsol Manajemen Akses** dan **akses halaman berlingkup** (pertama: Monitor). Semua kontrol izin pindah dari
  Kelola Pegawai. Prinsip: **menambah**, bukan mengganti akses bawaan; audit = status + riwayat.

### 2026-07-16 s.d. 07-18 — analitik Monitor & Dashboard
- **Monitor Kinerja Pegawai** untuk HRD (filter periode + divisi, selisih divisi vs organisasi).
- **"Penyebab Perubahan"**: perubahan rata-rata dipecah menjadi perubahan skor pegawai yang sama vs pegawai
  masuk/keluar. Pergerakan 360° per aspek.
- **Peta warna + diagram lingkaran aspek/indikator per pegawai** (klik untuk menyaring). Profil aspek tim
  dibanding organisasi. Penataan bagian Ringkasan → Komposisi → Arah → Rincian.
- **Dashboard**: scatter KPI × 360°, distribusi per kuartal, legenda ambang, ambang coaching 85 → 80, tabel
  10 per halaman. Audit kegunaan Monitor & Dashboard ditutup.
- 2026-07-16: **ekspor Log Aktivitas**; tombol **Finalisasi Semua Ber-ACC**; Dashboard memisahkan pegawai
  yang baru punya satu sumbu (kemudian menjadi HRD Review); tes otomatis untuk otorisasi tombol-tombol penting;
  semua alamat email contoh diganti email asli; pengingat email dipastikan berjalan; Hitung Ulang dijalankan
  ulang setelah perbaikan 07-08; backup manual dijalankan.

### 2026-07-15
- **Koordinator bisa meng-ACC dan menginput KPI** pegawai binaannya. SPV kini hanya untuk pegawai tanpa koordinator.
- **SPV, Koordinator, dan Direksi boleh melihat umpan balik asli tanpa nama** (keputusan pengguna). Nama penilai
  tetap tidak pernah ditampilkan. Risiko: pada kelompok penilai sangat kecil, asal komentar bisa tertebak.
  Mudah dibalik bila perlu.
- Log Aktivitas dipaginasi di server (hemat kuota data). Audit KPI menjadi daftar rata terbaru di atas.
- **Izin HRD Admin hanya untuk divisi HRD**; pencabutan boleh untuk siapa pun.
- **Skor 360° Q1 2026 dari penilaian eksternal dimasukkan** agar tampil di Dashboard (50 pegawai). Jangan hitung
  ulang Q1. Dashboard Analisis 360° ditata sejajar.

### 2026-07-12
- **Peran Koordinator** (sebagai izin, bukan peran baru): awalnya hanya melihat Laporan Kinerja Tim binaannya.
  Menambah koordinator = mengubah data, tanpa deploy.
- **Ekspor dirampingkan** jadi 4 file multi-lembar, dan angka kini 2 desimal (dulu 1 desimal memotong nilai).

### 2026-07-10
- **Tanggal masuk/keluar pegawai.** Dashboard memilih anggota per periode berdasarkan masa kerja **atau** adanya
  data, jadi kuartal lampau tetap menampilkan pegawai yang kini sudah keluar.
- **Trend KPI seragam** dan status **"Belum terbaca"** (dikecualikan dari rata-rata, bukan berarti rendah).
- Kartu ringkasan tim bersama Laporan Tim & Monitor; Monitor dirombak jadi dashboard SPV.
- **Skor 360° per aspek kini berbobot** (sama dengan skor utama) dan 2 desimal.

### 2026-07-09
- **Hapus skor KPI dengan alasan wajib**, tercatat di audit.
- **Laporan SPV ditinjau Direksi.** Direksi hanya meninjau laporan SPV (atau pemimpin tim). Baris "Anda" dihapus
  dari Laporan Kinerja Tim; SPV melihat laporannya lewat Laporan Hasil Saya. Kolom KPI dan 360° ditambahkan.
- **Tinjauan Hasil Akhir untuk Direksi** (hanya baca, semua pegawai termasuk draf).
- **Ringkasan Umpan Balik Kualitatif** per pertanyaan esai, terpisah dari ringkasan aspek.

### 2026-07-08
- **Direksi boleh dinilai 360°**: tampil di Review & Ekspor dengan Skor Akhir = Skor 360°; tetap di luar
  Dashboard, 4-Box, KPI, kepatuhan, dan monitor.
- **Bug batas 1.000 baris.** Pengambilan data besar diam-diam terpotong di 1.000 baris tanpa pesan galat.
  Ekspor 360° hanya berisi 1.000 dari ±4.500 baris, dan Hitung Ulang memakai data terpotong sehingga
  **51 dari 52 Skor 360° salah**. Data mentah aman; skor pulih setelah Hitung Ulang. Pelajaran: semua
  pengambilan data yang bisa melebihi 1.000 baris wajib dipecah per halaman. Tanda "skor basi" hanya memeriksa
  waktu, bukan kebenaran angka, sehingga bug ini lolos tanpa tanda.

### 2026-06-30 s.d. 07-01 — aplikasi live
- **Undangan Massal terkirim** (2026-07-01); setiap akun punya sandi unik. Aplikasi resmi dipakai.
- **Keputusan: tidak ada "page-builder"** — HRD hanya bisa memberi akses ke halaman yang sudah ada.
- **Peninjau Lintas Divisi** (kemudian dipensiunkan 07-24).
- **Pegawai nonaktif yang punya data tetap tampil** di halaman pelaporan, agar hasil kuartal pegawai yang resign
  tidak hilang. Di halaman siklus mereka tetap disembunyikan. Pegawai nonaktif tidak bisa dipetakan dan tidak
  menerima email.
- Minta Koreksi untuk baris Ad-Hoc. Matriks 9-Box dihapus dari tampilan (rumus tetap ada). Radar aspek bernomor.
- Ekspor 360° gabungan dan ekspor ringkasan naratif. **Tutup/Buka Form**. **Hapus Periode**. Lampiran PDF
  panduan per peran di email undangan. 6 akun uji dihapus permanen (backup dulu).

## Juni 2026
- **2026-06-25:** skrip backup & pemulihan dibuat dan diuji. Email **Undangan & Info Akun** (sandi acak per orang,
  karena sandi tersimpan satu arah sehingga tak bisa dikirim ulang; saat trial hanya ke `@gmail.com` agar akun
  tanpa email asli tidak terkunci). Email dikirim dalam versi HTML + teks agar tidak masuk spam. Pemeriksaan
  keamanan otomatis 21/21 lolos. Pustaka Excel diperbarui untuk menutup celah keamanan.
  **Keputusan: aplikasi menegakkan kebijakan, bukan menambal kelalaian** — tidak ada penegasan "wajib tekan Kirim".
  Pengingat: tawarkan backup terjadwal saat Q2 berjalan (terwujud 2026-10-02).
- **2026-06-24:** penilai eksternal; perbaikan dropdown nama di HP; semua pemetaan buatan HRD selalu Wajib dan
  Ad-Hoc bisa dihapus pemiliknya; halaman awal pegawai = Daftar Penilaian; perbaikan formulir di HP; email
  pengingat lewat Gmail mulai aktif.
- **2026-06-23:** formulir penilaian diperkuat (simpan otomatis, konfirmasi kirim, layar sukses, **esai wajib**,
  nilai mudah dibaca, rail responsif); banner Garis Hubungan. **Keputusan: semua komentar dan semua esai wajib
  (mutlak).** Periode trial "Q1 2026 - V2" direset untuk demo: penilaian, hasil, dan permohonan dihapus; semua
  relasi dikembalikan ke Peer; pemetaan, aspek, esai, bobot, dan KPI dipertahankan; backup dulu. Catatan
  persiapan demo/trial dan peluncuran Q2 ditulis.
- **2026-06-19:** **izin HRD menjadi izin, bukan jabatan**, dengan mode ganda (login dimulai di mode posisi asli).
  Teks yang terlalu pucat dipergelap dan ukuran minimal 10px (label di dalam grafik dikecualikan agar tidak
  berdesakan). **Keputusan: aksesibilitas tidak didorong sampai dukungan pembaca layar**, karena pengguna tidak
  membutuhkannya.
- **Sebelumnya:** perpindahan dari aplikasi lama ke versi baru dengan database dan login nyata; tahap laporan
  bertahap (Draf → Ditinjau → Final) dan penutupan akses SPV ke data bernama; banner "Skor 360° perlu dihitung
  ulang"; Akun Saya untuk ganti sandi sendiri; konfirmasi di dalam aplikasi; salin pertanyaan dari periode
  sebelumnya; standar KPI per kuartal; peta warna KPI per divisi; indikator tenggat periode; palet warna skor
  terpadu; arsip aplikasi lama dihapus.

---

## Fitur yang dicabut (jangan dihidupkan lagi tanpa keputusan baru)
| Fitur | Dicabut | Pengganti |
|---|---|---|
| Punishment manual pada Skor Akhir | 2026-10-01 | Potongan keterlambatan −3 pada Skor 360° |
| Pilihan N/A | 2026-09-29 | Semua indikator wajib dinilai |
| Exposure Check (tidak layak menilai) | 2026-09-29 | Ajukan Hapus |
| Penambahan rekan Ad-Hoc instan | Q3 2026 | Ajukan Penilaian (persetujuan HRD) |
| Penilaian diri sendiri (Self) | Q3 2026 | — (data lama tetap tampil di laporan lama) |
| Jadwal otomatis potongan | 2026-09-29 (nonaktif) | Diterapkan saat halaman dibuka |
| Peninjau Lintas Divisi tersendiri | 2026-07-24 | Akses halaman Review & Finalisasi berlingkup |
| Halaman Beranda | 2026-08-08 | Halaman awal per peran |
| Matriks 9-Box & Papan Suksesi di dashboard | 2026-06-30 | Rumus 9-Box tetap ada |
| Label Skor Akhir "live" vs "tersimpan" | 2026-09-29 | Satu rumus; Final = angka tersimpan |
| Kunci periode permanen | dibatalkan 2026-09-29 | Periode terkunci boleh dibuka kembali |
