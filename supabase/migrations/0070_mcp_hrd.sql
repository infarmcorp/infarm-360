-- ============================================================================
-- 0070 — Koneksi Claude (MCP) untuk HRD Admin (Tahap 2, 2026-12-21)
--
--  mcp_access.hrd_access    : boleh memakai konektor HRD (/api/mcp/hrd). Diberikan HRD penuh; server TETAP memeriksa
--                             izin HRD bagian Review & Finalisasi pada setiap panggilan.
--  mcp_access.hrd_can_write : izin Tulis konektor HRD, dipilih orangnya sendiri. Hanya menyimpan USULAN ringkasan.
--  summary_proposals        : usulan ringkasan dari Claude per laporan & jenis. TERPISAH dari ringkasan resmi
--                             (final_reports.content); baru dipakai setelah HRD menekan Pakai di website.
--
-- Hanya service_role (RLS tanpa policy baca/tulis). Idempoten. Butuh 0069. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

alter table mcp_access add column if not exists hrd_access boolean not null default false;
alter table mcp_access add column if not exists hrd_can_write boolean not null default false;

create table if not exists summary_proposals (
  employee_id uuid not null references employees(id) on delete cascade,
  period_id   uuid not null references periods(id) on delete cascade,
  kind        text not null check (kind in ('aspect', 'qual', 'notes')),
  items       jsonb not null check (jsonb_typeof(items) = 'object'),
  created_by  uuid references employees(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (employee_id, period_id, kind)
);

alter table summary_proposals enable row level security;
revoke all on summary_proposals from anon, authenticated;
drop policy if exists no_oauth_token on summary_proposals;
create policy no_oauth_token on summary_proposals as restrictive for all to public
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
