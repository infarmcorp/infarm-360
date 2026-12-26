import { cache } from 'react';
import { createAdminClient } from '@/lib/supabase/server';
import type { SupervisorInfo } from '@/lib/dev-plan';
import { loadTeamGraph } from '@/lib/dev-plan-server';

/**
 * Jangkauan MANAGER dan DIREKSI atas laporan & KPI (pemilik 2026-12-24), diturunkan dari susunan atasan yang sama dengan
 * Rencana Pengembangan dan Laporan Pelanggaran (`resolveSupervisor`), supaya semua alur menunjuk orang yang sama.
 *   handle = ia penanggung jawabnya (menyetujui laporan) · view = hanya baca, ditangani atasan yang lebih dekat.
 * SPV, HRD Mode SPV, dan koordinator tetap memakai lingkup timnya sendiri. Dibaca service_role; gagal baca = dilempar.
 */
export type ReachPerson = { id: string; role: string | null; isActive: boolean; leads: boolean; sup: SupervisorInfo };
export type Reach = { handle: ReachPerson[]; view: ReachPerson[] };

const loadPeople = cache(async (): Promise<ReachPerson[]> => {
  const { people, leads, resolve } = await loadTeamGraph(createAdminClient() as unknown as Parameters<typeof loadTeamGraph>[0]);
  return people.filter((p) => !p.is_external && p.role !== 'direksi')
    .map((p) => ({ id: p.id, role: p.role, isActive: p.is_active, leads: leads.has(p.id), sup: resolve(p) }));
});

/** Pemimpin tim: Manager, SPV, atau siapa pun yang menjadi atasan langsung seseorang (mis. HRD posisi). */
const isLeader = (p: ReachPerson) => p.role === 'manager' || p.role === 'spv' || p.leads;

export async function managerReach(managerId: string): Promise<Reach> {
  const people = (await loadPeople()).filter((p) => p.id !== managerId);
  return {
    handle: people.filter((p) => p.sup.ids.includes(managerId)),
    view: people.filter((p) => !p.sup.ids.includes(managerId) && p.sup.viewerIds.includes(managerId)),
  };
}

/**
 * Direksi menangani manager, SPV tanpa manager, dan pegawai tanpa atasan. Hanya dilihat: pemimpin tim yang punya manager,
 * dan pegawai berkoordinator yang tak punya atasan lain (mis. SPV-nya keluar).
 */
export async function direksiReach(): Promise<Reach> {
  const people = await loadPeople();
  const mine = (p: ReachPerson) => p.sup.kind === 'direksi' || p.sup.kind === 'caretaker';
  const onlyCoordinator = (p: ReachPerson) => p.sup.kind === 'coordinator' && p.sup.viewerIds.length === 0;
  return { handle: people.filter(mine), view: people.filter((p) => !mine(p) && (isLeader(p) || onlyCoordinator(p))) };
}

/**
 * Pegawai yang KPI-nya diisi Manager/Direksi. Manager, SPV, dan HRD posisi mengisi KPI-nya sendiri, jadi hanya pegawai biasa;
 * kecuali tim SPV yang keluar (`caretaker`), yang diurus bersama HRD Mode SPV apa pun posisinya.
 */
export const kpiHandled = (r: Reach): ReachPerson[] => r.handle.filter((p) => p.role === 'employee' || p.sup.kind === 'caretaker');

export const inReach = (r: Reach, id: string): boolean => [...r.handle, ...r.view].some((p) => p.id === id);

/** Penyetuju laporan di atas SPV, untuk label HRD ("Rilis ke …"). Tak tercantum = disetujui koordinator/SPV-nya. */
export async function upperApprovers(): Promise<Map<string, 'Manager' | 'Direksi'>> {
  return new Map((await loadPeople()).flatMap((p): [string, 'Manager' | 'Direksi'][] =>
    (p.sup.kind === 'manager' ? [[p.id, 'Manager']] : p.sup.kind === 'direksi' ? [[p.id, 'Direksi']] : [])));
}
