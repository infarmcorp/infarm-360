import { describe, it, expect, vi, beforeEach } from 'vitest';
import { adopt, keepMine, mergeChanges, openEditor, settle, takeLatest, typeInto, unsaved } from '@/lib/summary-merge';
import { makeClient, type QResult } from './helpers/mock-supabase';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(async () => {}), logAuditAsService: vi.fn(async () => {}) }));
vi.mock('@/lib/late-server', () => ({ refreshLatePenalties: vi.fn(async () => 0) }));
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => ({ value: 'admin' }) })) }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logAuditAsService, logHrdAction } from '@/lib/audit/log';
import { saveAspectSummaries } from '@/app/(app)/admin/laporan/actions';

/** Ringkasan laporan disimpan PER ISIAN: dua orang yang mengisi bersamaan tak saling menimpa (0080). */

const KEYS = ['Integritas', 'Kerja Sama'];

describe('dua editor terbuka bersamaan atas laporan yang sama', () => {
  it('aspek BERBEDA → keduanya tersimpan', () => {
    const stored = { Integritas: '', 'Kerja Sama': '' };
    const ani = typeInto(openEditor(KEYS, stored), 'Integritas', 'dari Ani');
    const budi = typeInto(openEditor(KEYS, stored), 'Kerja Sama', 'dari Budi');
    const one = mergeChanges(stored, unsaved(ani));
    const two = mergeChanges(one.next, unsaved(budi));
    expect(two).toEqual({ next: { Integritas: 'dari Ani', 'Kerja Sama': 'dari Budi' }, conflicts: {}, saved: 1 });
  });

  it('aspek SAMA → yang kedua tidak menimpa, ketikannya tetap ada, isi terbaru tampil', () => {
    const stored = { Integritas: 'awal' };
    const ani = typeInto(openEditor(KEYS, stored), 'Integritas', 'dari Ani');
    const budi = typeInto(openEditor(KEYS, stored), 'Integritas', 'dari Budi');
    const one = mergeChanges(stored, unsaved(ani));
    const sent = unsaved(budi);
    const two = mergeChanges(one.next, sent);
    expect(two).toEqual({ next: { Integritas: 'dari Ani' }, conflicts: { Integritas: 'dari Ani' }, saved: 0 });

    const after = settle(budi, sent, two.conflicts);
    expect(after.vals.Integritas).toBe('dari Budi');
    expect(after.conflicts).toEqual({ Integritas: 'dari Ani' });
    expect(unsaved(after)).toEqual({}); // tak dikirim lagi sebelum ia memilih

    expect(takeLatest(after, 'Integritas')).toMatchObject({ vals: { Integritas: 'dari Ani' }, conflicts: {} });
    const mine = keepMine(after, 'Integritas');
    expect(mergeChanges(one.next, unsaved(mine))).toMatchObject({ next: { Integritas: 'dari Budi' }, conflicts: {}, saved: 1 });
  });
});

describe('mergeChanges', () => {
  it('dikosongkan = terhapus; isian lain tetap', () => {
    expect(mergeChanges({ A: 'x', B: 'y' }, { A: { base: 'x', value: ' ' } })).toEqual({ next: { B: 'y' }, conflicts: {}, saved: 1 });
  });
  it('mengubah isian yang baru dihapus orang lain → bentrok dengan isi terbaru kosong', () => {
    expect(mergeChanges({}, { A: { base: 'x', value: 'z' } })).toEqual({ next: {}, conflicts: { A: '' }, saved: 0 });
  });
  it('simpanan yang diulang (isi sudah sama) bukan bentrok; spasi & baris baru Windows diabaikan', () => {
    expect(mergeChanges({ A: 'x\ny' }, { A: { base: 'lama', value: ' x\r\ny ' } })).toEqual({ next: { A: 'x\ny' }, conflicts: {}, saved: 0 });
  });
});

describe('adopt — data terbaru dari server', () => {
  it('isian yang tidak sedang diubah ikut diperbarui; ketikan yang belum tersimpan tetap dan tetap terjaga', () => {
    const s = typeInto(openEditor(KEYS, { Integritas: 'awal', 'Kerja Sama': 'k' }), 'Integritas', 'ketikan');
    const n = adopt(s, KEYS, { Integritas: 'orang lain', 'Kerja Sama': 'k baru' });
    expect(n.vals).toEqual({ Integritas: 'ketikan', 'Kerja Sama': 'k baru' });
    expect(unsaved(n)).toEqual({ Integritas: { base: 'awal', value: 'ketikan' } }); // dasar lama → server menandai bentrok
  });
  it('mengetik lagi selagi menyimpan: lanjutannya disimpan dengan dasar yang baru', () => {
    let s = typeInto(openEditor(KEYS, {}), 'Integritas', 'satu');
    const sent = unsaved(s);
    s = settle(typeInto(s, 'Integritas', 'satu dua'), sent);
    expect(unsaved(s)).toEqual({ Integritas: { base: 'satu', value: 'satu dua' } });
    expect(adopt(s, KEYS, { Integritas: 'satu' }).vals.Integritas).toBe('satu dua');
  });
});

/* ───────────── Server Action ───────────── */
const UID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EMP = '11111111-1111-1111-1111-111111111111';
const HRD = { role: 'hrd', is_hrd_admin: false, hrd_sections: null, name: 'HRD' };
const change = { Integritas: { base: 'lama', value: 'baru' } };
type Res = { data: unknown; error: unknown };
function hrd(final: QResult[], rpcRes: Res) {
  const rpc = vi.fn(async (_fn: string, _args: unknown) => rpcRes);
  const c = Object.assign(makeClient({ user: { id: UID }, tables: {
    employees: [{ data: HRD }, { data: { name: 'Ani' } }], periods: [{ data: { id: 'p1', has_360: true } }], final_reports: final,
    period_months: [{ data: [{ ym: '2026-07' }] }], kpi_scores: [{ data: [{ score: 90 }] }], result_360: [{ data: { score: 70 } }],
  } }), { rpc });
  vi.mocked(createClient).mockResolvedValue(c as never);
  return { c, rpc };
}
const ok = (x: object = {}): Res => ({ data: { locked: false, saved: 1, conflicts: {}, ...x }, error: null });
const missing: Res = { data: null, error: { code: 'PGRST202' } };
const writes = (c: { calls: { op: string }[] }) => c.calls.filter((x) => x.op !== 'select');

describe('saveAspectSummaries', () => {
  beforeEach(() => vi.clearAllMocks());

  it('hanya isian yang berubah yang dikirim ke fungsi database, tanpa penulisan lain', async () => {
    const { c, rpc } = hrd([{ data: { status: 'draft' } }], ok());
    expect(await saveAspectSummaries(EMP, { ...change, 'Kerja Sama': { base: 'sama', value: ' sama ' } })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('final_report_merge_content', {
      p_employee: EMP, p_period: 'p1', p_changes: { aspectSummaries: change }, p_create: false, p_final_score: null,
    });
    expect(writes(c)).toHaveLength(0);
    expect(logHrdAction).toHaveBeenCalledTimes(1);
  });

  it('bentrok → isi terbaru dikembalikan; tak ada yang tersimpan = tak dicatat di Log', async () => {
    hrd([{ data: { status: 'draft' } }], ok({ saved: 0, conflicts: { aspectSummaries: { Integritas: 'orang lain' } } }));
    expect(await saveAspectSummaries(EMP, change)).toEqual({ ok: true, conflicts: { Integritas: 'orang lain' } });
    expect(logHrdAction).not.toHaveBeenCalled();
  });

  it('laporan belum ada → dibuat dengan Skor Akhir terhitung', async () => {
    const { rpc } = hrd([{ data: null }], ok());
    expect((await saveAspectSummaries(EMP, { A: { base: '', value: 'x' } })).ok).toBe(true);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_create: true, p_final_score: expect.any(Number) });
  });

  it('difinalkan orang lain di saat yang sama / akses ditolak / gagal membaca → pesan gagal', async () => {
    hrd([{ data: { status: 'draft' } }], ok({ locked: true, saved: 0 }));
    expect(await saveAspectSummaries(EMP, change)).toEqual({ ok: false, error: expect.stringMatching(/Buka Kembali/) });
    hrd([{ data: { status: 'draft' } }], { data: null, error: { code: '42501', message: 'x' } });
    expect(await saveAspectSummaries(EMP, change)).toEqual({ ok: false, error: expect.stringMatching(/akses ditolak/) });
    const { rpc } = hrd([{ data: null, error: { message: 'putus' } }], ok());
    expect((await saveAspectSummaries(EMP, change)).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('bentuk kiriman lama (tanpa isi lama) ditolak, bukan menimpa', async () => {
    expect((await saveAspectSummaries(EMP, { Integritas: 'baru' })).ok).toBe(false);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('pemegang akses Meringkas: ditulis lewat service_role dan dicatat atas namanya', async () => {
    vi.mocked(createClient).mockResolvedValue(makeClient({ user: { id: UID }, tables: {
      employees: [{ data: { role: 'employee', is_hrd_admin: false, hrd_sections: null, dept: 'Marketing', name: 'Ulfa' } }],
      page_grants: [{ data: [{ section: 'review', scope: 'own_division', scopes: ['own_division'], can_edit: true, can_finalize: false }] }],
    } }) as never);
    const rpc = vi.fn(async () => ok());
    vi.mocked(createAdminClient).mockReturnValue(Object.assign(makeClient({ tables: {
      employees: [{ data: { id: EMP, dept: 'Marketing' } }, { data: { name: 'Ani' } }], periods: [{ data: { id: 'p1', has_360: true } }], final_reports: [{ data: { status: 'draft' } }],
    } }), { rpc }) as never);
    expect(await saveAspectSummaries(EMP, change)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(logAuditAsService).toHaveBeenCalledTimes(1);
  });

  it('cadangan sebelum 0080 terpasang: aturan bentrok sama', async () => {
    const now = { data: { id: 'r1', status: 'draft', content: { aspectSummaries: { Integritas: 'orang lain', B: 'b' }, lain: 1 } } };
    const a = hrd([{ data: { status: 'draft' } }, now], missing);
    expect(await saveAspectSummaries(EMP, change)).toEqual({ ok: true, conflicts: { Integritas: 'orang lain' } });
    expect(writes(a.c)).toHaveLength(0);
    const b = hrd([{ data: { status: 'draft' } }, now, { data: [{ id: 'r1' }] }], missing);
    expect(await saveAspectSummaries(EMP, { B: { base: 'b', value: '' } })).toEqual({ ok: true });
    expect(writes(b.c)).toEqual([expect.objectContaining({ op: 'update', payload: { content: { aspectSummaries: { Integritas: 'orang lain' }, lain: 1 } } })]);
  });

  it('cadangan: laporan dibuat orang lain lebih dulu → digabung, bukan gagal', async () => {
    const { c } = hrd([
      { data: null }, { data: null }, { error: { code: '23505', message: 'duplicate' } },
      { data: { id: 'r1', status: 'draft', content: { aspectSummaries: { B: 'b' } } } }, { data: [{ id: 'r1' }] },
    ], missing);
    expect(await saveAspectSummaries(EMP, { A: { base: '', value: 'a' } })).toEqual({ ok: true });
    expect(writes(c).at(-1)).toMatchObject({ op: 'update', payload: { content: { aspectSummaries: { A: 'a', B: 'b' } } } });
  });
});
