-- ============================================================================
-- 0076 — Koneksi Claude: akses OTOMATIS untuk semua pegawai aktif, blokir per orang (pemilik 2026-12-29)
--
-- Sebelumnya baris mcp_access = pegawai diberi akses oleh HRD (bawaan tertutup). Sekarang semua pegawai aktif internal
-- boleh menyambungkan Claude tanpa diberi akses; baris mcp_access hanya menyimpan pilihan orangnya (izin Tulis, 0069)
-- dan blokir dari HRD penuh:
--   blocked_at : terisi = koneksi Claude orang ini ditolak sampai HRD membuka blokirnya.
--   blocked_by : HRD yang memblokir.
-- Kode lama (sebelum migrasi ini) tetap jalan: kolom baru hanya ditambahkan.
-- Pagar no_oauth_token & hanya service_role sudah berlaku untuk tabel ini sejak 0068.
-- Idempoten. Butuh 0068. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

alter table mcp_access add column if not exists blocked_at timestamptz;
alter table mcp_access add column if not exists blocked_by uuid references employees(id) on delete set null;

comment on table mcp_access is
  'Pilihan koneksi Claude per pegawai (izin Tulis) dan blokir dari HRD. Tanpa baris = boleh, hanya baca. Sejak 0076 baris BUKAN lagi tanda diberi akses.';
comment on column mcp_access.blocked_at is
  'Terisi = koneksi Claude orang ini ditolak (diblokir HRD penuh). Kosong = boleh.';
