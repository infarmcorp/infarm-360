-- ============================================================================
-- 0071 — Koneksi Claude (MCP): pengaman sebelum production (audit MCP Tahap 3, 2026-12-22)
--
--  mcp_usage.subject_id : pegawai yang datanya DIBUKA lewat alat tim/HRD (keputusan pemilik 2026-12-22, temuan 7).
--                         Tetap TANPA pertanyaan dan TANPA isi jawaban; ikut dibuang setelah 90 hari.
--  mcp_usage index      : hitung pemakaian per orang per menit (batas permintaan, temuan 8).
--  mcp_settings         : saklar darurat satu baris. enabled = false → semua panggilan Claude ditolak tanpa deploy.
--                         Diubah HRD penuh di Manajemen Akses (tercatat di Log Aktivitas). Baris tidak ada = menyala;
--                         gagal membaca = ditolak (gagal tertutup).
--  plan_proposals       : USULAN rencana pengembangan dari Claude (keputusan pemilik 2026-12-22, temuan 1 & 17).
--                         Terpisah dari development_plans; baru masuk draf setelah pemiliknya menekan Pakai di website.
--
-- Hanya service_role (RLS tanpa policy baca/tulis) + pagar no_oauth_token (pola 0067/0068). Hanya menambah. Idempoten.
-- Butuh 0070. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

alter table mcp_usage add column if not exists subject_id uuid references employees(id) on delete set null;
create index if not exists mcp_usage_employee_created on mcp_usage (employee_id, created_at);

create table if not exists mcp_settings (
  id          smallint primary key default 1 check (id = 1),
  enabled     boolean not null default true,
  updated_by  uuid references employees(id) on delete set null,
  updated_at  timestamptz not null default now()
);
insert into mcp_settings (id) values (1) on conflict (id) do nothing;

create table if not exists plan_proposals (
  employee_id uuid not null references employees(id) on delete cascade,
  period_id   uuid not null references periods(id) on delete cascade,
  items       jsonb not null check (jsonb_typeof(items) = 'array'),
  created_at  timestamptz not null default now(),
  primary key (employee_id, period_id)
);

do $$
declare t text;
begin
  foreach t in array array['mcp_settings', 'plan_proposals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists no_oauth_token on public.%I', t);
    execute format(
      'create policy no_oauth_token on public.%I as restrictive for all to public
         using ((select auth.jwt() ->> ''client_id'') is null)
         with check ((select auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
end $$;
