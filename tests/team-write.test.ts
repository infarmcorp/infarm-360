import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeClient, type QResult } from './helpers/mock-supabase';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(async () => {}) }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logHrdAction } from '@/lib/audit/log';
import { setCoordinator, setCoordinatorTeam, updateEmployee } from '@/app/(app)/admin/pegawai/actions';

/** Atasan & tim koordinator diganti utuh (0080): gagal = susunan lama tetap dan pengguna melihat pesan gagal. */

const UID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMP = '11111111-1111-1111-1111-111111111111';
const COORD = '22222222-2222-2222-2222-222222222222';
const A = '33333333-3333-3333-3333-333333333333';
const B = '44444444-4444-4444-4444-444444444444';
const BOSS = '55555555-5555-5555-5555-555555555555';
const HRD = { role: 'hrd', is_hrd_admin: false, hrd_sections: null };
const LIMITED = { role: 'employee', is_hrd_admin: true, hrd_sections: ['pegawai'] };
type Res = { data?: unknown; error: unknown };
const OK: Res = { data: null, error: null };
const MISSING: Res = { error: { code: 'PGRST202' } };
const BROKEN: Res = { error: { code: '23503', message: 'putus di tengah' } };

function setup(rpcRes: Res, tables: Record<string, QResult[]>) {
  const rpc = vi.fn(async (_fn: string, _args: unknown) => rpcRes);
  const c = Object.assign(makeClient({ user: { id: UID }, tables }), { rpc });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createClient).mockResolvedValue(c as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createAdminClient).mockReturnValue({ auth: { admin: { getUserById: async () => ({ data: { user: { email: 'sari@x.id' } } }), updateUserById: vi.fn() } } } as any);
  return { c, rpc, teamWrites: () => c.calls.filter((x) => x.table.endsWith('team_members') && x.op !== 'select').map((x) => x.op) };
}
const save = (x: object = {}) => updateEmployee({ id: EMP, name: 'Sari', empCode: 'EMP010', dept: 'Sales', role: 'employee', email: 'sari@x.id', spvId: BOSS, ...x });
const emp = (me: object = HRD) => [{ data: me }, { data: { is_hrd_admin: false, is_coordinator: false, dept: 'Sales' } }, { error: null }];

beforeEach(() => vi.clearAllMocks());

describe('updateEmployee — atasan', () => {
  it('diganti lewat satu fungsi database, tanpa hapus/isi bertahap', async () => {
    const { rpc, teamWrites } = setup(OK, { employees: emp() });
    expect((await save()).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('employee_set_boss', { p_employee: EMP, p_boss: BOSS, p_leave_coordinator: false });
    expect(teamWrites()).toEqual([]);
  });
  it('gagal → pesan GAGAL (dulu dilaporkan berhasil), perubahan data pegawainya tetap tercatat', async () => {
    setup(BROKEN, { employees: emp() });
    const r = await save();
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/atasannya gagal diganti.*Atasan yang lama tetap berlaku/) });
    expect(vi.mocked(logHrdAction).mock.calls[0][0]).toMatchObject({ meta: { atasan_gagal_disimpan: true } });
  });
  it('menjadi Manager → sekaligus dilepas dari tim koordinator', async () => {
    const { rpc } = setup(OK, { employees: emp() });
    expect((await save({ role: 'manager', spvId: null })).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('employee_set_boss', { p_employee: EMP, p_boss: null, p_leave_coordinator: true });
  });
  it('HRD terbatas + pegawai berkoordinator → Manager: ditolak sebelum ada yang disimpan', async () => {
    const { c, rpc } = setup(OK, { employees: [{ data: LIMITED }, { data: { role: 'employee', is_hrd_admin: false } }, ...emp().slice(1)], coordinator_team_members: [{ data: [{ coordinator_id: COORD }] }] });
    expect(await save({ role: 'manager', spvId: null })).toEqual({ ok: false, error: expect.stringMatching(/akses penuh/) });
    expect(rpc).not.toHaveBeenCalled();
    expect(c.calls.some((x) => x.op !== 'select')).toBe(false);
  });
  it('cadangan sebelum 0080: yang baru ditambah dulu; gagal menambah → yang lama tak tersentuh', async () => {
    const fine = setup(MISSING, { employees: emp(), spv_team_members: [{ data: [{ spv_id: A }] }, { error: null }, { data: [{ spv_id: A }] }] });
    expect((await save()).ok).toBe(true);
    expect(fine.teamWrites()).toEqual(['insert', 'delete']);
    const bad = setup(MISSING, { employees: emp(), spv_team_members: [{ data: [{ spv_id: A }] }, { error: { message: 'x' } }] });
    expect((await save()).ok).toBe(false);
    expect(bad.teamWrites()).toEqual(['insert']);
  });
  it('cadangan: penghapusan yang ditolak diam-diam (0 baris) dilaporkan gagal', async () => {
    setup(MISSING, { employees: emp(), spv_team_members: [{ data: [{ spv_id: A }] }, { data: [] }] });
    expect((await save({ spvId: null })).ok).toBe(false);
  });
});

describe('setCoordinatorTeam', () => {
  const tables = (extra: QResult[] = []) => ({
    employees: [{ data: HRD }, { data: { name: 'Andi', is_coordinator: true, dept: 'Sales' } }, { data: [{ id: A, name: 'Citra', dept: 'Sales' }] }],
    coordinator_team_members: [{ data: [] }, ...extra],
  });
  it('satu fungsi database; gagal → pesan gagal dan tak tercatat sebagai berhasil', async () => {
    const good = setup(OK, tables());
    expect((await setCoordinatorTeam(COORD, [A, A, COORD])).ok).toBe(true);
    expect(good.rpc).toHaveBeenCalledWith('coordinator_set_team', { p_coordinator: COORD, p_members: [A] });
    expect(good.teamWrites()).toEqual([]);
    vi.clearAllMocks();
    setup(BROKEN, tables());
    expect(await setCoordinatorTeam(COORD, [A])).toEqual({ ok: false, error: expect.stringMatching(/Susunan tim yang lama tetap berlaku/) });
    expect(logHrdAction).not.toHaveBeenCalled();
  });
  it('cadangan: gagal menambah → anggota lama tak dihapus', async () => {
    const { teamWrites } = setup(MISSING, tables([{ data: [{ employee_id: B }] }, { error: { message: 'x' } }]));
    expect((await setCoordinatorTeam(COORD, [A])).ok).toBe(false);
    expect(teamWrites()).toEqual(['insert']);
  });
});

describe('setCoordinator(false)', () => {
  it('pencabutan & pengosongan tim = satu fungsi; gagal → pesan gagal', async () => {
    const t = { employees: [{ data: HRD }, { data: { name: 'Rina' } }] };
    const good = setup(OK, t);
    expect((await setCoordinator(COORD, false)).ok).toBe(true);
    expect(good.rpc).toHaveBeenCalledWith('coordinator_revoke', { p_coordinator: COORD });
    setup(BROKEN, t);
    expect((await setCoordinator(COORD, false)).ok).toBe(false);
  });
});
