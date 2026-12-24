-- 0075 — Peran MANAGER di antara SPV dan Direksi (keputusan pemilik 2026-12-24).
--
-- Tidak ada tabel baru: atasan seorang SPV (atau staf tanpa SPV) dicatat di `spv_team_members` seperti atasan lain, dan
-- `spv_id` menunjuk pegawai berperan manager. Aplikasi menurunkan urutan Koordinator → SPV → Manager → Direksi dari sana
-- (`resolveSupervisor`, lib/dev-plan.ts). Tak ada data yang berubah sampai HRD mengisi manager di Kelola Pegawai.
--
-- Nilai enum yang baru ditambah tak boleh dipakai di transaksi yang sama → bandingkan sebagai teks (`role::text`).
-- Idempoten. Terapkan ke STAGING dulu (TEKNIS.md §1).

alter type user_role add value if not exists 'manager' before 'hrd';

-- Baca Direksi atas Rencana Pengembangan (0059) disamakan dengan aplikasi: manager, SPV/pemimpin tim tanpa manager aktif,
-- dan pegawai tanpa koordinator/SPV/manager aktif.
create or replace function dev_plan_direksi_reads(owner uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  with coord as (
    select c.coordinator_id as id from coordinator_team_members c
    join employees b on b.id = c.coordinator_id and b.is_active where c.employee_id = owner
  ), boss as (
    select s.spv_id as id from spv_team_members s where s.employee_id = owner and s.spv_id <> owner
  ), near as (
    select id from boss
    union select s.spv_id from spv_team_members s where s.employee_id in (select id from coord)
  ), above as (
    select id from near
    union select s.spv_id from spv_team_members s where s.employee_id in (select id from near)
  ), has_manager as (
    select exists (select 1 from employees m
                   where m.id in (select id from above) and m.id <> owner and m.is_active and m.role::text = 'manager') as yes
  )
  select is_direksi() and exists (
    select 1 from employees e, has_manager h
    where e.id = owner and e.role::text <> 'direksi' and (
      e.role::text = 'manager'
      or (not h.yes and (
        e.role::text = 'spv'
        or exists (select 1 from spv_team_members s where s.spv_id = owner)
        or (not exists (select 1 from coord)
            and not exists (select 1 from employees b where b.id in (select id from boss)
                            and b.is_active and b.role::text not in ('manager', 'direksi')))
      ))
    )
  )
$$;
revoke all on function dev_plan_direksi_reads(uuid) from public, anon;
grant execute on function dev_plan_direksi_reads(uuid) to authenticated;
