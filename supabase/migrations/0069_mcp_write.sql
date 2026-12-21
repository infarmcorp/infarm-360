-- ============================================================================
-- 0069 — Koneksi Claude (MCP): izin Tulis pilihan pegawai (2026-12-21)
--
--  mcp_access.can_write : dipilih PEGAWAI sendiri saat menyambungkan atau di Akun Saya, bawaan MATI (hanya baca).
--                         Saat ini hanya membuka satu hal: mengisi DRAF rencana pengembangan miliknya.
--                         Mengirim ke atasan, skor, dan laporan tetap hanya di website.
--
-- Pagar no_oauth_token & hanya service_role sudah berlaku untuk seluruh tabel sejak 0068.
-- Idempoten. Butuh 0068. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

alter table mcp_access add column if not exists can_write boolean not null default false;
