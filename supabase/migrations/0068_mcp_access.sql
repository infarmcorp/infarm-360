-- ============================================================================
-- 0068 — Koneksi Claude (MCP): akses per orang + catatan pemakaian (Tahap 1, 2026-12-21)
--
--  mcp_access : baris ada = pegawai boleh menyambungkan Claude. Bawaannya tertutup; diberikan HRD penuh di
--               Manajemen Akses. Mencabut (hapus baris) berlaku pada panggilan berikutnya.
--  mcp_usage  : siapa memakai alat apa, kapan, berhasil atau tidak. TANPA pertanyaan dan TANPA isi jawaban.
--               Baris > 90 hari dibuang server.
--
-- Hanya service_role (RLS tanpa policy baca/tulis). Idempoten. Butuh 0067. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

create table if not exists mcp_access (
  employee_id uuid primary key references employees(id) on delete cascade,
  granted_by  uuid references employees(id) on delete set null,
  granted_at  timestamptz not null default now()
);

create table if not exists mcp_usage (
  id          bigint generated always as identity primary key,
  employee_id uuid not null references employees(id) on delete cascade,
  tool        text not null check (char_length(tool) between 1 and 60),
  ok          boolean not null,
  created_at  timestamptz not null default now()
);
create index if not exists mcp_usage_created on mcp_usage (created_at);

do $$
declare t text;
begin
  foreach t in array array['mcp_access', 'mcp_usage'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists no_oauth_token on public.%I', t);
    execute format(
      'create policy no_oauth_token on public.%I as restrictive for all to public
         using ((select auth.jwt() ->> ''client_id'') is null)
         with check ((select auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
end $$;
