-- ============================================================================
-- 0077 — Aturan Penulisan Ringkasan (pemilik 2026-12-30 & 2026-12-31): aturan yang dipakai Claude saat menyusun usulan
-- ringkasan laporan (alat bahan_ringkasan) DIATUR HRD di website, bukan ditanam di kode. SATU dokumen (id = 1) yang HRD
-- unggah (Word atau .md) dan unduh (Word); judul di dalamnya memisahkan aturan umum dan aturan per jenis ringkasan. Tabel dibuat
-- KOSONG: isi awal diunggah HRD dari halaman itu (file Word atau .md). Selama kosong, bahan_ringkasan menolak.
--
-- Hanya service_role (RLS tanpa policy baca/tulis) + pagar no_oauth_token (pola 0067/0068). Hanya menambah. Idempoten.
-- Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

create table if not exists summary_rules (
  id               smallint primary key default 1 check (id = 1),
  rules_doc        text not null check (char_length(rules_doc) between 20 and 30000),
  version          integer not null default 1,
  updated_by       uuid references employees(id) on delete set null,
  updated_by_name  text,
  updated_at       timestamptz not null default now()
);

alter table public.summary_rules enable row level security;
revoke all on public.summary_rules from anon, authenticated;
drop policy if exists no_oauth_token on public.summary_rules;
create policy no_oauth_token on public.summary_rules as restrictive for all to public
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
