-- ============================================================================
-- 0066 — Baca wajib login sebagai pegawai AKTIF + aturan layar ditegakkan di database (audit 2026-12-07)
--
--  A) Kebijakan baca lama `using (true)` (employees, periods, pertanyaan, bobot) juga berlaku TANPA LOGIN: kunci
--     publik aplikasi (memang terlihat di browser) cukup untuk mengunduh daftar pegawai & soal penilaian.
--     Kini: harus login DAN berstatus pegawai aktif. Login & halaman publik membaca lewat service_role → tak terpengaruh.
--  B) Akun yang dinonaktifkan langsung kehilangan wewenang (dulu sesi yang masih terbuka berlaku ± 1 jam).
--  C) Skor 360° milik sendiri baru terbaca setelah laporannya Final (sama dengan layar). SPV tetap (0009: pemantauan).
--  D) Usulan suksesi yang sudah diputuskan Direksi terkunci (sama dengan layar).
--
-- service_role (auth.uid() kosong) tak terpengaruh. Idempoten. Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

create or replace function is_active_user() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select is_active from employees where id = auth.uid()), false)
$$;

-- A) Semua kebijakan baca yang terbuka untuk siapa saja.
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public' and cmd = 'SELECT' and qual = 'true' loop
    execute format('alter policy %I on public.%I to authenticated using ((select public.is_active_user()))', r.policyname, r.tablename);
  end loop;
end $$;

-- B) Fungsi wewenang: hanya pegawai aktif (isi selain is_active sama dengan 0002/0008/0013/0045).
create or replace function is_hrd() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select is_active and (is_hrd_admin or role = 'hrd') from employees where id = auth.uid()), false)
$$;

create or replace function is_direksi() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select is_active and role = 'direksi' from employees where id = auth.uid()), false)
$$;

create or replace function is_spv() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select is_active and role = 'spv' from employees where id = auth.uid()), false)
$$;

create or replace function is_my_member(target uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select is_active_user() and exists (
    select 1 from spv_team_members where spv_id = auth.uid() and employee_id = target
  )
$$;

create or replace function hrd_can(sec text) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((
    select is_active and (role = 'hrd' or coalesce(is_hrd_admin, false))
       and (hrd_sections is null or cardinality(hrd_sections) = 0 or sec = any(hrd_sections))
    from employees where id = auth.uid()
  ), false)
$$;

create or replace function is_full_hrd() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((
    select is_active and (role = 'hrd' or coalesce(is_hrd_admin, false))
       and (hrd_sections is null or cardinality(hrd_sections) = 0)
    from employees where id = auth.uid()
  ), false)
$$;

-- C) Skor 360° sendiri: hanya bila laporan periode itu sudah Final.
drop policy if exists r360_read on result_360;
create policy r360_read on result_360 for select to authenticated using (
  is_hrd() or is_direksi() or is_my_member(employee_id)
  or (is_spv() and employee_id = auth.uid())
  or (employee_id = auth.uid() and exists (
    select 1 from final_reports f
    where f.employee_id = result_360.employee_id and f.period_id = result_360.period_id and f.status = 'finalized'
  ))
);

-- D) Usulan suksesi yang sudah diputuskan Direksi tak bisa diubah/dihapus pengguna.
create or replace function succession_guard_decided() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and old.status in ('approved', 'rejected') then
    raise exception 'Usulan ini sudah diputuskan Direksi dan terkunci' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_succession_guard_decided on succession_plans;
create trigger trg_succession_guard_decided
  before update or delete on succession_plans
  for each row execute function succession_guard_decided();
