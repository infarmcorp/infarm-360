-- ============================================================================
-- 0072 — Koneksi Claude: tandai kolom sisa konektor HRD lama sebagai TIDAK DIPAKAI (audit MCP temuan 19, 2026-12-22)
--
-- Sejak konektor disatukan (2026-12-21) akses HRD lewat Claude mengikuti izin HRD di website (reachOf) dan izin Tulis
-- memakai mcp_access.can_write. Dua kolom dari 0070 tidak dibaca maupun ditulis aplikasi. Kolom TIDAK dihapus (hanya
-- menambah, aman bila kode lama masih berjalan); keterangan ini mencegah developer mengira kolom itu berlaku.
-- Idempoten. Butuh 0070. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

comment on column mcp_access.hrd_access is
  'TIDAK DIPAKAI sejak 2026-12-21 (konektor disatukan). Akses HRD lewat Claude = izin HRD di website (lib/mcp/access.ts reachOf). Jangan dibaca/ditulis.';
comment on column mcp_access.hrd_can_write is
  'TIDAK DIPAKAI sejak 2026-12-21 (konektor disatukan). Izin Tulis = mcp_access.can_write. Jangan dibaca/ditulis.';
