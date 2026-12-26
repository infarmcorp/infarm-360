import { cache } from 'react';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchAllByIds, fetchAllPaged } from '@/lib/supabase/paginate';

/**
 * Anak buah SPV yang KELUAR (keputusan pemilik 2026-12-07): selama semua SPV seorang pegawai nonaktif, ia menjadi tanggung
 * jawab bersama **HRD posisi (Mode SPV)** dan **Direksi** — input KPI, persetujuan laporan, Rencana Pengembangan. Termasuk
 * koordinator; anggota yang punya koordinator tetap diurus koordinatornya (HRD/Direksi hanya melihat).
 *
 * Bila SPV yang keluar itu punya MANAGER aktif, timnya diurus manager (pemilik 2026-12-24, lib/team-reach.ts), bukan di sini.
 *
 * DITURUNKAN dari data (keanggotaan tim tak dihapus saat SPV dinonaktifkan), jadi berakhir sendiri begitu HRD memilih SPV
 * baru atau SPV lama aktif kembali. Pegawai yang memang tak pernah punya SPV tidak termasuk.
 */
export type TeamLink = { spv_id: string; employee_id: string };
export type OrphanPerson = { id: string; role: string | null; is_active: boolean; is_external: boolean | null };

/** Murni: id pegawai yang punya SPV tetapi tak satu pun SPV-nya aktif, dan SPV itu tanpa manager aktif. Atasan langsung berperan
 *  Manager/Direksi bukan SPV. SPV, Manager, Direksi & eksternal dikecualikan. */
export function orphansOf(links: TeamLink[], people: OrphanPerson[]): { id: string; isActive: boolean }[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  const activeManager = (id: string) => byId.get(id)?.role === 'manager' && !!byId.get(id)?.is_active;
  const managed = new Set(links.filter((l) => activeManager(l.spv_id)).map((l) => l.employee_id)); // punya manager langsung
  const linked = new Set<string>();
  const covered = new Set<string>();
  for (const l of links) {
    if (l.spv_id === l.employee_id) continue;
    const boss = byId.get(l.spv_id);
    if (managed.has(l.employee_id) || managed.has(l.spv_id)) covered.add(l.employee_id);
    if (boss?.role === 'manager' || boss?.role === 'direksi') continue;
    linked.add(l.employee_id);
    if (boss?.is_active) covered.add(l.employee_id);
  }
  return people
    .filter((p) => linked.has(p.id) && !covered.has(p.id) && p.role !== 'spv' && p.role !== 'manager' && p.role !== 'direksi' && !p.is_external)
    .map((p) => ({ id: p.id, isActive: p.is_active }));
}

/** Dibaca via service_role, sekali per permintaan. Gagal baca = lempar (jangan diam-diam dianggap kosong). */
export const loadOrphans = cache(async () => {
  const admin = createAdminClient();
  const [links, people] = await Promise.all([
    fetchAllPaged<TeamLink>((from, to) =>
      admin.from('spv_team_members').select('spv_id, employee_id').order('spv_id').order('employee_id').range(from, to)),
    fetchAllPaged<OrphanPerson>((from, to) =>
      admin.from('employees').select('id, role, is_active, is_external').order('id').range(from, to)),
  ]);
  return orphansOf(links, people);
});

export async function loadOrphanIds(): Promise<string[]> {
  return (await loadOrphans()).map((o) => o.id);
}

/** Yang boleh DITULIS HRD/Direksi (KPI & persetujuan): tanpa pegawai berkoordinator (itu wewenang koordinatornya). */
export async function loadManagedOrphans(): Promise<{ id: string; isActive: boolean }[]> {
  const orphans = await loadOrphans();
  if (!orphans.length) return [];
  const admin = createAdminClient();
  const coord = await fetchAllByIds<{ employee_id: string }>(orphans.map((o) => o.id), (chunk, from, to) =>
    admin.from('coordinator_team_members').select('employee_id').in('employee_id', chunk).order('employee_id').range(from, to));
  const coordinated = new Set(coord.map((c) => c.employee_id));
  return orphans.filter((o) => !coordinated.has(o.id));
}

/** Filter PostgREST `or`: sedivisi ATAU termasuk daftar id. Nama divisi dikutip karena bisa memuat koma/kurung. */
export function deptOrIds(dept: string, ids: string[]): string {
  const d = `dept.eq."${dept.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
  return ids.length ? `${d},id.in.(${ids.join(',')})` : d;
}
