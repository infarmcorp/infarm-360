-- ============================================================================
-- 0078 — Admin Aplikasi (pemilik 2027-01-02): akun developer/pengelola aplikasi, terpisah dari HRD Admin pegawai
--
-- Penandanya = nilai 'aplikasi' di employees.hrd_sections (bersama is_hrd_admin = true, is_external = true). Artinya:
--   * semua bagian HRD terbuka, KECUALI menulis bagian Laporan (Review & Finalisasi = lihat saja);
--   * saklar aplikasi (Koneksi Claude) hanya miliknya — ditegakkan di Server Action.
-- Akunnya hanya dibuat/diubah lewat service_role (scripts/buat-admin-aplikasi.ts), tidak dari aplikasi, dan tidak pernah
-- masuk pemetaan 360°. Idempoten. Terapkan ke STAGING dulu, lalu buat akunnya SESUDAH migrasi ini (TEKNIS.md §3.8).
-- ============================================================================

-- Pengguna yang sedang login = Admin Aplikasi aktif?
create or replace function is_app_admin() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((
    select is_active and coalesce(is_hrd_admin, false) and 'aplikasi' = any(hrd_sections)
    from employees where id = auth.uid()
  ), false)
$$;

-- Sama dengan canSection() di lib/auth/roles.ts.
create or replace function hrd_can(sec text) returns boolean
  language sql stable security definer set search_path = public as $$
  select case when is_app_admin() then sec <> 'laporan' else coalesce((
    select is_active and (role = 'hrd' or coalesce(is_hrd_admin, false))
       and (hrd_sections is null or cardinality(hrd_sections) = 0 or sec = any(hrd_sections))
    from employees where id = auth.uid()
  ), false) end
$$;

-- Sama dengan isFullHrd() di lib/auth/roles.ts.
create or replace function is_full_hrd() returns boolean
  language sql stable security definer set search_path = public as $$
  select is_app_admin() or coalesce((
    select is_active and (role = 'hrd' or coalesce(is_hrd_admin, false))
       and (hrd_sections is null or cardinality(hrd_sections) = 0)
    from employees where id = auth.uid()
  ), false)
$$;

-- Baris Admin Aplikasi tak bisa dibuat, diubah, atau dihapus siapa pun dari aplikasi (termasuk HRD penuh & dirinya).
create or replace function employees_guard_app_admin() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (
       (tg_op <> 'INSERT' and coalesce('aplikasi' = any(old.hrd_sections), false))
    or (tg_op <> 'DELETE' and coalesce('aplikasi' = any(new.hrd_sections), false))) then
    raise exception 'Akun Admin Aplikasi tidak dapat diubah dari aplikasi' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_employees_guard_app_admin on employees;
create trigger trg_employees_guard_app_admin
  before insert or update or delete on employees
  for each row execute function employees_guard_app_admin();

-- Admin Aplikasi bukan pegawai: tidak menilai dan tidak dinilai.
create or replace function mappings_block_app_admin() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from employees where id in (new.assessor_id, new.target_id) and 'aplikasi' = any(hrd_sections)) then
    raise exception 'Admin Aplikasi tidak ikut penilaian 360' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_mappings_block_app_admin on mappings;
create trigger trg_mappings_block_app_admin
  before insert or update of assessor_id, target_id on mappings
  for each row execute function mappings_block_app_admin();
