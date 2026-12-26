import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeClient } from './helpers/mock-supabase';

// Anak buah SPV yang keluar → HRD posisi (Mode SPV) & Direksi (keputusan pemilik 2026-12-07).
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logAuditAsService: vi.fn(async () => {}) }));
vi.mock('@/lib/final-lock', () => ({ finalLockErrorForMonths: vi.fn(async () => 'LOLOS-LINGKUP') }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { orphansOf, deptOrIds } from '@/lib/orphan-team';
import { resolveSupervisor, canActAsSupervisor } from '@/lib/dev-plan';
import { saveKpiScores } from '@/app/(app)/kpi/actions';
import { setSpvAcc } from '@/app/(app)/laporan-tim/actions';

const UID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMP = '11111111-1111-1111-1111-111111111111';
const p = (id: string, is_active = true, role = 'employee', is_external = false) => ({ id, is_active, role, is_external });

describe('orphansOf', () => {
  const links = [{ spv_id: 'S', employee_id: 'A' }];
  const ids = (l: typeof links, ppl: ReturnType<typeof p>[]) => orphansOf(l, ppl).map((o) => o.id);
  it('SPV nonaktif → anak buahnya', () => expect(ids(links, [p('S', false, 'spv'), p('A')])).toEqual(['A']));
  it('SPV aktif → tidak', () => expect(ids(links, [p('S', true, 'spv'), p('A')])).toEqual([]));
  it('masih ada SPV lain yang aktif → tidak', () =>
    expect(ids([...links, { spv_id: 'T', employee_id: 'A' }], [p('S', false, 'spv'), p('T', true, 'spv'), p('A')])).toEqual([]));
  it('tak pernah punya SPV → tidak', () => expect(ids([], [p('A')])).toEqual([]));
  it('SPV yang keluar punya manager aktif → tidak (diurus manager)', () => {
    const l = [...links, { spv_id: 'M', employee_id: 'S' }];
    expect(ids(l, [p('S', false, 'spv'), p('M', true, 'manager'), p('A')])).toEqual([]);
    expect(ids(l, [p('S', false, 'spv'), p('M', false, 'manager'), p('A')])).toEqual(['A']);
  });
  it('SPV, Direksi, dan eksternal dikecualikan', () => {
    for (const x of [p('A', true, 'spv'), p('A', true, 'direksi'), p('A', true, 'employee', true)]) {
      expect(ids(links, [p('S', false, 'spv'), x])).toEqual([]);
    }
  });
});

it('deptOrIds mengutip nama divisi', () => {
  expect(deptOrIds('R&D, "Lab"', [])).toBe(String.raw`dept.eq."R&D, \"Lab\""`);
  expect(deptOrIds('Ops', ['a', 'b'])).toBe('dept.eq."Ops",id.in.(a,b)');
});

describe('Rencana Pengembangan', () => {
  const base = { employeeId: EMP, role: 'employee', leadsTeam: false, coordinatorIds: [] as string[], spvIds: [] as string[], spvLeft: true };
  it('SPV keluar → Direksi atau HRD Mode SPV, bukan HRD Mode Admin / SPV lain', () => {
    const info = resolveSupervisor(base);
    expect(info.kind).toBe('caretaker');
    expect(canActAsSupervisor(info, { id: 'd', role: 'direksi' }, EMP, 'spv')).toBe(true);
    expect(canActAsSupervisor(info, { id: 'h', role: 'hrd' }, EMP, 'spv')).toBe(true);
    expect(canActAsSupervisor(info, { id: 'h', role: 'hrd' }, EMP, 'admin')).toBe(false);
    expect(canActAsSupervisor(info, { id: 's', role: 'spv' }, EMP, 'spv')).toBe(false);
    expect(canActAsSupervisor(info, { id: EMP, role: 'hrd' }, EMP, 'spv')).toBe(false);
  });
  it('koordinator / SPV aktif tetap didahulukan', () => {
    expect(resolveSupervisor({ ...base, coordinatorIds: ['c'] }).kind).toBe('coordinator');
    expect(resolveSupervisor({ ...base, spvIds: ['s'] }).kind).toBe('spv');
  });
});

/** service_role: antrean `employees` = [awal..., daftar pegawai untuk loadOrphans, ...akhir]. */
function setup(role: string, o: { spvActive?: boolean; coordinated?: boolean; first?: unknown[] }) {
  const me = { role, is_coordinator: false, is_hrd_admin: false, dept: 'HRD-GA', name: 'X' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createClient).mockResolvedValue(makeClient({ user: { id: UID }, tables: { employees: [{ data: me }], periods: [{ data: { id: 'p1' } }] } }) as any);
  const admin = makeClient({ tables: {
    spv_team_members: [{ data: [{ spv_id: 'S', employee_id: EMP }] }],
    coordinator_team_members: [{ data: o.coordinated ? [{ coordinator_id: 'C', employee_id: EMP }] : [] }, { data: null }],
    employees: [...(o.first ?? []).map((data) => ({ data })), { data: [p('S', !!o.spvActive, 'spv'), p('C'), p(EMP)] }, { data: [] }],
    final_reports: [{ data: { status: 'in_review' } }, { data: [{ employee_id: EMP }] }],
  } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createAdminClient).mockReturnValue(admin as any);
  return admin;
}
const SALES = { id: EMP, dept: 'Sales', role: 'employee', is_external: false };
beforeEach(() => vi.clearAllMocks());

describe.each(['hrd', 'direksi'])('%s mengurus anak buah SPV yang keluar', (role) => {
  const kpi = (o: Parameters<typeof setup>[1]) => {
    setup(role, { ...o, first: role === 'hrd' ? [[SALES]] : [] });
    return saveKpiScores({ ym: '2026-11', rows: [{ employeeId: EMP, score: 90 }] });
  };
  const acc = (o: Parameters<typeof setup>[1]) => {
    const admin = setup(role, { ...o, first: role === 'hrd' ? [SALES] : [] });
    return setSpvAcc(EMP, true).then((r) => ({ r, wrote: admin.calls.some((c) => c.op === 'update') }));
  };
  it('KPI: boleh bila SPV keluar', async () => expect(await kpi({})).toEqual({ ok: false, error: 'LOLOS-LINGKUP' }));
  it('KPI: ditolak bila SPV masih aktif / pegawai berkoordinator', async () => {
    for (const o of [{ spvActive: true }, { coordinated: true }]) {
      const r = await kpi(o);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).not.toBe('LOLOS-LINGKUP');
    }
  });
  it('persetujuan: boleh bila SPV keluar', async () => expect(await acc({})).toEqual({ r: { ok: true, acc: true }, wrote: true }));
  it('persetujuan: ditolak bila SPV masih aktif / pegawai berkoordinator', async () => {
    for (const o of [{ spvActive: true }, { coordinated: true }]) {
      const { r, wrote } = await acc(o);
      expect(r.ok).toBe(false);
      expect(wrote).toBe(false);
    }
  });
});
