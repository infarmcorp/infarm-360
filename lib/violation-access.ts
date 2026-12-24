import type { createClient } from '@/lib/supabase/server';
import { fetchAllPaged } from '@/lib/supabase/paginate';
import { canAdmin, type ActorRow } from '@/lib/auth/roles';
import type { SupervisorInfo } from '@/lib/dev-plan';
import { loadSupervisorResolver } from '@/lib/dev-plan-server';
import { loadViolationReports, type ViolationRow } from '@/lib/outside-notes';

type SB = Awaited<ReturnType<typeof createClient>>;

/**
 * Siapa membaca & menindaklanjuti Laporan Pelanggaran (keputusan pemilik 2026-12-24, menggantikan HRD Mode Admin):
 *  - punya koordinator → koordinatornya menangani, SPV & manager-nya hanya membaca;
 *  - hanya punya SPV (termasuk koordinator) → SPV-nya, manager-nya hanya membaca; HRD Mode-SPV sama dengan SPV (paritas);
 *  - SPV / pemimpin tim, atau pegawai tanpa koordinator & SPV → manager-nya;
 *  - manager, tanpa atasan aktif, dan laporan sebelum 0074 → Direksi;
 *  - Direksi membaca semuanya. HRD Mode Admin tidak punya akses. Orang yang dilaporkan tak melihat laporannya,
 *    KECUALI Direksi (tak ada atasannya; pemilik 2026-12-24: dibuka Direksi sendiri, pelapor diberi tahu di formulir).
 * Urutan atasan = `resolveSupervisor` (Rencana Pengembangan), dihitung dari tim terkini.
 */
export type ViolationHandler = { kind: 'coordinator' | 'spv' | 'manager' | 'direksi'; ids: string[]; viewerIds: string[] };
type LeadAs = 'coordinator' | 'spv' | 'manager';
export type ViolationAccess = 'handle' | 'view' | null;
export type ViolationActor = ActorRow & { id: string };
export type ViolationPerson = {
  id: string; name: string; dept: string; role: string | null; is_active: boolean; is_coordinator: boolean | null;
};

const DIREKSI: ViolationHandler = { kind: 'direksi', ids: [], viewerIds: [] };

/** Gerbang halaman: Direksi, atau Manager / SPV / HRD posisi / Koordinator di luar Mode Admin. Datanya disaring lagi per laporan. */
export function violationPageAllowed(m: ActorRow | null | undefined, hrdMode: 'admin' | 'spv'): boolean {
  if (!m) return false;
  if (m.role === 'direksi') return true;
  if (canAdmin(m) && hrdMode === 'admin') return false;
  return m.role === 'manager' || m.role === 'spv' || m.role === 'hrd' || !!m.is_coordinator;
}

/**
 * Penanggung jawab satu laporan. `canLead` membuang atasan yang tak bisa membuka halamannya (mis. izin koordinator sudah
 * dicabut) agar laporan naik ke tingkat berikutnya, bukan tertahan pada orang yang tak melihatnya.
 */
export function violationHandler(
  sup: SupervisorInfo, forLeader: boolean, canLead: (id: string, as: LeadAs) => boolean,
): ViolationHandler {
  if (!forLeader) return DIREKSI;
  const above = sup.kind === 'coordinator' ? sup.viewerIds : [...sup.ids, ...sup.viewerIds];
  const spvs = above.filter((id) => canLead(id, 'spv'));
  const managers = above.filter((id) => canLead(id, 'manager'));
  if (sup.kind === 'coordinator') {
    const coords = sup.ids.filter((id) => canLead(id, 'coordinator'));
    if (coords.length) return { kind: 'coordinator', ids: coords, viewerIds: [...spvs, ...managers].filter((id) => !coords.includes(id)) };
  }
  if (spvs.length) return { kind: 'spv', ids: spvs, viewerIds: managers };
  if (managers.length) return { kind: 'manager', ids: managers, viewerIds: [] };
  return DIREKSI;
}

/** Hak satu pengguna atas satu laporan. Pemanggil sudah lolos `violationPageAllowed`. */
export function violationAccess(h: ViolationHandler, actor: ViolationActor, targetId: string): ViolationAccess {
  if (actor.role === 'direksi') return h.kind === 'direksi' ? 'handle' : 'view';
  if (actor.id === targetId) return null;
  if (h.ids.includes(actor.id)) return 'handle';
  return h.viewerIds.includes(actor.id) ? 'view' : null;
}

export type VisibleViolation = ViolationRow & { access: 'handle' | 'view'; handler: ViolationHandler };

/** Penentu penanggung jawab + data pegawai (sekali baca). Gagal baca = dilempar, bukan dianggap kosong. */
async function loadHandlerResolver(admin: SB) {
  const [resolve, people] = await Promise.all([
    loadSupervisorResolver(admin),
    fetchAllPaged<ViolationPerson>((from, to) =>
      admin.from('employees').select('id, name, dept, role, is_active, is_coordinator').order('id').range(from, to)),
  ]);
  const byId = new Map(people.map((p) => [p.id, p]));
  const canLead = (id: string, as: LeadAs) => {
    const p = byId.get(id);
    if (!p?.is_active) return false;
    if (as === 'manager') return p.role === 'manager';
    return as === 'coordinator' ? !!p.is_coordinator : p.role === 'spv' || p.role === 'hrd';
  };
  const handlerOf = (r: Pick<ViolationRow, 'target_id' | 'for_leader'>): ViolationHandler => {
    const t = byId.get(r.target_id);
    return t ? violationHandler(resolve({ id: t.id, role: t.role }), r.for_leader, canLead) : DIREKSI;
  };
  return { byId, handlerOf };
}

/**
 * Laporan yang boleh dilihat pengguna ini saja (semua periode). Laporan lain dibuang DI SERVER, bukan disembunyikan di
 * layar. Dipanggil setelah `violationPageAllowed`, dengan klien service_role.
 */
export async function loadVisibleViolations(
  admin: SB, actor: ViolationActor,
): Promise<{ reports: VisibleViolation[]; people: Map<string, ViolationPerson> }> {
  const [rows, { byId, handlerOf }] = await Promise.all([loadViolationReports(admin), loadHandlerResolver(admin)]);
  const reports: VisibleViolation[] = [];
  for (const r of rows) {
    const handler = handlerOf(r);
    const access = violationAccess(handler, actor, r.target_id);
    if (access) reports.push({ ...r, access, handler });
  }
  return { reports, people: byId };
}

/** Hak pengguna atas satu laporan, dihitung ulang saat menyimpan. */
export async function violationAccessFor(
  admin: SB, actor: ViolationActor, report: Pick<ViolationRow, 'target_id' | 'for_leader'>,
): Promise<ViolationAccess> {
  const { handlerOf } = await loadHandlerResolver(admin);
  return violationAccess(handlerOf(report), actor, report.target_id);
}
