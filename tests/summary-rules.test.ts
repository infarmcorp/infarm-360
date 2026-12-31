import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeClient, type MockClient } from './helpers/mock-supabase';

/**
 * Aturan Penulisan Ringkasan (migrasi 0077, pemilik 2026-12-30): aturan untuk Claude diatur HRD di website, TIDAK
 * ditanam di kode. Diuji: tak ada aturan cadangan saat kosong/tabel belum ada, gagal baca = galat, dan simpan hanya
 * untuk HRD Mode Admin berbagian Laporan tanpa menimpa perubahan HRD lain.
 */
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(async () => {}) }));
const mode = { value: 'admin' };
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => mode })) }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logHrdAction } from '@/lib/audit/log';
import { composeRules, loadSummaryRules } from '@/lib/summary-rules';
import { saveSummaryRules } from '@/app/(app)/admin/aturan-ringkasan/actions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const setUser = (c: MockClient) => { vi.mocked(createClient).mockResolvedValue(c as any); return c; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const setAdmin = (c: MockClient) => { vi.mocked(createAdminClient).mockReturnValue(c as any); return c; };

const ROW = { rules_text: 'Aturan umum yang cukup panjang', aspect_text: 'Aturan aspek yang cukup panjang', qual_text: 'Aturan esai yang cukup panjang', notes_text: 'Aturan kesimpulan cukup panjang', version: 2, updated_by_name: 'HRD', updated_at: '2026-12-30T00:00:00Z' };
const INPUT = { rules: ROW.rules_text, aspect: ROW.aspect_text, qual: 'Aturan esai yang DIUBAH HRD', notes: ROW.notes_text, version: 2 };
const HRD = { data: { role: 'hrd', is_hrd_admin: false, hrd_sections: null, name: 'Rina', is_active: true } };

describe('loadSummaryRules — tanpa aturan cadangan di kode', () => {
  it('tersimpan → dipakai apa adanya', async () => {
    const r = await loadSummaryRules(makeClient({ tables: { summary_rules: [{ data: ROW }] } }));
    expect(r).toMatchObject({ state: 'ok', rules: { rules: ROW.rules_text, aspect: ROW.aspect_text, version: 2 } });
  });
  it('belum ada baris atau ada bagian kosong → empty', async () => {
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ data: null }] } }))).toEqual({ state: 'empty' });
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ data: { ...ROW, notes_text: '  ' } }] } }))).toEqual({ state: 'empty' });
  });
  it('tabel belum ada → missing; galat lain dilempar', async () => {
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ error: { code: 'PGRST205', message: "Could not find the table 'public.summary_rules'" } }] } }))).toEqual({ state: 'missing' });
    await expect(loadSummaryRules(makeClient({ tables: { summary_rules: [{ error: { code: '57014', message: 'timeout' } }] } }))).rejects.toThrow('timeout');
  });
  it('composeRules = aturan umum lalu aturan tugas', () => {
    expect(composeRules(' UMUM ', ' TUGAS ')).toBe('UMUM\n\nTUGAS');
  });
});

describe('saveSummaryRules', () => {
  beforeEach(() => { vi.clearAllMocks(); mode.value = 'admin'; });

  it('HRD Mode Admin: versi naik, hanya menimpa versi yang dibuka, tercatat di Log Aktivitas', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: ROW }, { data: [{ version: 3 }] }] } }));
    expect(await saveSummaryRules(INPUT)).toEqual({ ok: true, version: 3, changed: true });
    const w = admin.calls.find((c) => c.op === 'update')!;
    expect(w.payload).toMatchObject({ qual_text: INPUT.qual, version: 3, updated_by: 'u1', updated_by_name: 'Rina' });
    expect(w.filters).toEqual(expect.arrayContaining([['eq', 'id', 1], ['eq', 'version', 2]]));
    expect(vi.mocked(logHrdAction)).toHaveBeenCalledWith(expect.objectContaining({ action: 'summary_rules.save', category: 'laporan' }));
  });
  it('ditolak: Mode Supervisor, tanpa bagian Laporan, bukan HRD', async () => {
    for (const [me, m] of [[HRD.data, 'spv'], [{ ...HRD.data, is_hrd_admin: true, role: 'employee', hrd_sections: ['pegawai'] }, 'admin'], [{ ...HRD.data, role: 'spv' }, 'admin']] as const) {
      mode.value = m;
      setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [{ data: me }] } }));
      const admin = setAdmin(makeClient({ tables: {} }));
      expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: expect.stringContaining('Hanya HRD') });
      expect(admin.calls).toEqual([]);
    }
  });
  it('HRD lain sudah menyimpan sesudah halaman dibuka → ditolak, tidak menimpa', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: { ...ROW, version: 5 } }] } }));
    expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: expect.stringContaining('HRD lain') });
    expect(admin.calls.filter((c) => c.op !== 'select')).toEqual([]);
  });
  it('bersamaan: update tidak mengenai baris → ditolak', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    setAdmin(makeClient({ tables: { summary_rules: [{ data: ROW }, { data: [] }] } }));
    expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: expect.stringContaining('HRD lain') });
    expect(vi.mocked(logHrdAction)).not.toHaveBeenCalled();
  });
  it('isian kosong/pendek ditolak; tanpa perubahan tidak menulis', async () => {
    expect(await saveSummaryRules({ ...INPUT, notes: 'pendek' })).toMatchObject({ ok: false, error: expect.stringContaining('Aturan kesimpulan minimal') });
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: ROW }] } }));
    expect(await saveSummaryRules({ ...INPUT, qual: ROW.qual_text })).toEqual({ ok: true, version: 2, changed: false });
    expect(admin.calls.filter((c) => c.op !== 'select')).toEqual([]);
  });
  it('belum ada baris → disimpan sebagai versi 1; tabel belum ada → pesan tanpa istilah teknis', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: null }, { data: null }] } }));
    expect(await saveSummaryRules({ ...INPUT, version: 0 })).toEqual({ ok: true, version: 1, changed: true });
    expect(admin.calls.find((c) => c.op === 'upsert')?.payload).toMatchObject({ id: 1, version: 1 });
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    setAdmin(makeClient({ tables: { summary_rules: [{ error: { code: '42P01', message: 'relation "summary_rules" does not exist' } }] } }));
    const r = await saveSummaryRules(INPUT);
    expect(r).toMatchObject({ ok: false, error: 'Penyimpanan aturan belum disiapkan di database ini. Hubungi admin aplikasi.' });
  });
});
