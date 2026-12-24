-- 0074 — Laporan Pelanggaran ditangani atasan pegawai yang dilaporkan, bukan HRD lagi (keputusan pemilik 2026-12-24).
--
--   for_leader : true  = laporan baru; pelapor sudah diberi tahu bahwa laporan dibaca atasan rekan itu & Direksi.
--                false = laporan sebelum perubahan ini (pelapor dijanjikan "hanya HRD") → TIDAK dibuka ke atasan;
--                        hanya Direksi yang membaca dan menindaklanjuti.
-- Bukan penanda pelapor dan bukan waktu kirim. Siapa atasannya tidak disimpan: dihitung dari struktur tim terkini.
--
-- Idempoten. Terapkan ke STAGING dulu (TEKNIS.md §1), dan SEBELUM kodenya dirilis: tanpa kolom ini laporan baru tetap
-- terkirim, tetapi diperlakukan sebagai laporan lama (hanya Direksi).

alter table outside_mapping_notes add column if not exists for_leader boolean not null default false;
