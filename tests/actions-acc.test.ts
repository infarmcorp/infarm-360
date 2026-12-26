import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeClient, type MockClient } from './helpers/mock-supabase';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/orphan-team', () => ({ loadManagedOrphans: vi.fn(async () => []) }));
vi.mock('@/lib/team-reach', () => ({ direksiReach: vi.fn(), managerReach: vi.fn() }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { direksiReach, managerReach, type Reach } from '@/lib/team-reach';
import { setSpvAcc } from '@/app/(app)/laporan-tim/actions';

const mockCreate = vi.mocked(createClient);
const mockAdmin = vi.mocked(createAdminClient);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function actAs(c: MockClient) { mockCreate.mockResolvedValue(c as any); }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function setAdmin(c: MockClient) { mockAdmin.mockReturnValue(c as any); }

const UID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMP = '11111111-1111-1111-1111-111111111111';
const AP = { data: { id: 'p1' } };
const PERSON: Reach['handle'][number] = { id: EMP, role: 'spv', isActive: true, leads: true, sup: { kind: 'direksi', ids: [], viewerIds: [] } };

beforeEach(() => { vi.clearAllMocks(); });

describe('setSpvAcc — guard umum', () => {
  it('tolak bila sesi berakhir', async () => {
    actAs(makeClient({ user: null }));
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Sesi berakhir/i);
  });

  it('tolak bila tak ada periode aktif', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [{ data: { role: 'spv' } }], periods: [{ data: null }] } }));
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/periode aktif/i);
  });
});

describe('setSpvAcc — jalur SPV (lingkup dicek di server, simpan via service_role)', () => {
  const SPV_ME = { data: { role: 'spv', is_coordinator: false, dept: 'Ops' } };
  const TEAM = { data: { employee_id: EMP } };

  it('status koordinator gagal dibaca → ditolak (gagal tertutup)', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [SPV_ME], periods: [AP] } }));
    const svc = makeClient({ tables: { spv_team_members: [TEAM], coordinator_team_members: [{ data: null, error: { message: 'x' } }] } });
    setAdmin(svc);
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(false);
    expect(svc.calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('tolak ACC pegawai yang punya koordinator (di-ACC koordinatornya)', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [SPV_ME], periods: [AP] } }));
    setAdmin(makeClient({ tables: { spv_team_members: [TEAM], coordinator_team_members: [{ data: { employee_id: EMP } }] } }));
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/koordinatornya/i);
  });

  it('tolak bila laporan belum dirilis (status draft)', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [SPV_ME], periods: [AP] } }));
    setAdmin(makeClient({ tables: {
      spv_team_members: [TEAM], coordinator_team_members: [{ data: null }], final_reports: [{ data: { status: 'draft' } }],
    } }));
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/belum dirilis/i);
  });

  it('ACC sukses (anggota tim, in_review, bukan pegawai berkoordinator) — ditulis via service_role', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [SPV_ME], periods: [AP] } }));
    const admin = makeClient({ tables: {
      spv_team_members: [TEAM], coordinator_team_members: [{ data: null }],
      final_reports: [{ data: { status: 'in_review' } }, { data: [{ employee_id: EMP }] }],
    } });
    setAdmin(admin);
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.acc).toBe(true);
    expect(admin.calls.find((c) => c.table === 'final_reports' && c.op === 'update')?.payload).toEqual({ spv_acc: true });
  });
});

describe('setSpvAcc — jalur Koordinator', () => {
  it('tolak bila pegawai bukan di bawah koordinasinya', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [{ data: { role: 'employee', is_coordinator: true } }], periods: [AP] } }));
    setAdmin(makeClient({ tables: { coordinator_team_members: [{ data: null }] } }));
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/koordinasi Anda/i);
  });

  it('ACC sukses untuk pegawai naungannya (in_review)', async () => {
    actAs(makeClient({ user: { id: UID }, tables: { employees: [{ data: { role: 'employee', is_coordinator: true } }], periods: [AP] } }));
    setAdmin(makeClient({ tables: {
      coordinator_team_members: [{ data: { employee_id: EMP } }],
      final_reports: [{ data: { status: 'in_review' } }, { error: null }],
    } }));
    const r = await setSpvAcc(EMP, true);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.acc).toBe(true);
  });
});

describe.each([
  ['direksi', direksiReach, 'Direksi'], ['manager', managerReach, 'Manager'],
] as const)('setSpvAcc — jalur %s', (role, reach, via) => {
  const mockReach = (r: Reach, status = 'finalized') => {
    vi.mocked(reach).mockResolvedValue(r);
    actAs(makeClient({ user: { id: UID }, tables: { employees: [{ data: { role } }], periods: [AP] } }));
    const admin = makeClient({ tables: { final_reports: [{ data: { status } }, { error: null }], employees: [{ data: { name: 'Budi' } }], hrd_audit_log: [{ error: null }] } });
    setAdmin(admin);
    return admin;
  };
  const wrote = (c: MockClient) => c.calls.some((x) => x.op === 'update');

  it('menyetujui laporan yang ditanganinya', async () => {
    const admin = mockReach({ handle: [PERSON], view: [] });
    expect(await setSpvAcc(EMP, true)).toEqual({ ok: true, acc: true });
    expect(wrote(admin)).toBe(true);
  });
  it('yang hanya dilihat atau di luar jangkauan → ditolak, tak ada yang ditulis', async () => {
    for (const r of [{ handle: [], view: [PERSON] }, { handle: [], view: [] }]) {
      const admin = mockReach(r);
      const res = await setSpvAcc(EMP, true);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain(via);
      expect(wrote(admin)).toBe(false);
    }
  });
  it('susunan atasan gagal dibaca → ditolak', async () => {
    const admin = mockReach({ handle: [PERSON], view: [] });
    vi.mocked(reach).mockRejectedValue(new Error('x'));
    expect((await setSpvAcc(EMP, true)).ok).toBe(false);
    expect(wrote(admin)).toBe(false);
  });
  it('laporan masih draf → ditolak', async () => {
    const admin = mockReach({ handle: [PERSON], view: [] }, 'draft');
    expect((await setSpvAcc(EMP, true)).ok).toBe(false);
    expect(wrote(admin)).toBe(false);
  });
});
