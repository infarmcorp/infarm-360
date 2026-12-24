import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeClient, type MockClient } from './helpers/mock-supabase';
import { teamTables, SPV, KOOR, STAF, STAF2, DIR, HRD_POS } from './helpers/violation-team';

/**
 * Laporkan Pelanggaran 0062 — penanda tersembunyi pelapor & tindak lanjut penanggung jawab (0074).
 *
 * Dikunci:
 *  - reporterRef: deterministik per pegawai, beda antarpegawai, bukan id mentah, null tanpa kunci rahasia (gagal tertutup).
 *  - setViolationFollowUp: hanya penanggung jawab (koordinator / SPV / Direksi); HRD Mode Admin, SPV pengamat, Direksi atas
 *    laporan yang ditangani atasan, dan terlapor ditolak; tulis hanya kolom tindak lanjut; log tanpa isi tanggapan.
 */
let mode = 'admin';
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => ({ value: mode }) })) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logAuditAsService: vi.fn(async () => {}) }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logAuditAsService } from '@/lib/audit/log';
import { reporterRef } from '@/lib/violation-ref';
import { setViolationFollowUp } from '@/app/(app)/admin/pelanggaran/actions';

const mockCreate = vi.mocked(createClient);
const mockAdmin = vi.mocked(createAdminClient);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rls(c: MockClient) { mockCreate.mockResolvedValue(c as any); return c; }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function svc(c: MockClient) { mockAdmin.mockReturnValue(c as any); return c; }

const HRD = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const RID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const ROW = { is_hrd_admin: false, is_coordinator: false, name: 'Pelaku' };
/** Pengguna login + laporan tentang `target`; tabel tim dari helper bersama. */
function setup(uid: string, me: Record<string, unknown>, target: string, forLeader = true, save: unknown = { data: [{ id: RID }] }) {
  rls(makeClient({ user: { id: uid }, tables: { employees: [{ data: { ...ROW, ...me } }] } }));
  const t = teamTables();
  // Tiap tabel tim dibaca berpaginasi; employees dibaca dua kali (yang aktif, lalu semua).
  return svc(makeClient({ tables: {
    outside_mapping_notes: [{ data: { target_id: target, for_leader: forLeader } }, save as { data: unknown }],
    spv_team_members: [{ data: t.spv_team_members }],
    coordinator_team_members: [{ data: t.coordinator_team_members }],
    employees: [{ data: t.employees.filter((e) => e.is_active) }, { data: t.employees }],
  } }));
}

beforeEach(() => { vi.clearAllMocks(); mode = 'spv'; });

describe('reporterRef — penanda tersembunyi pelapor', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it('deterministik per pegawai, beda antarpegawai, bukan id mentah', () => {
    vi.stubEnv('VIOLATION_REPORTER_SECRET', 's'.repeat(40));
    const a = reporterRef(HRD)!;
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(reporterRef(HRD)).toBe(a);
    expect(reporterRef(OTHER)).not.toBe(a);
    expect(a).not.toContain(HRD.replace(/-/g, ''));
  });
  it('kunci lain → penanda lain (tanpa kunci tak bisa dicocokkan)', () => {
    vi.stubEnv('VIOLATION_REPORTER_SECRET', 's'.repeat(40));
    const a = reporterRef(HRD);
    vi.stubEnv('VIOLATION_REPORTER_SECRET', 't'.repeat(40));
    expect(reporterRef(HRD)).not.toBe(a);
  });
  it('kunci kosong/terlalu pendek → null (gagal tertutup)', () => {
    vi.stubEnv('VIOLATION_REPORTER_SECRET', '');
    expect(reporterRef(HRD)).toBeNull();
    vi.stubEnv('VIOLATION_REPORTER_SECRET', 'pendek');
    expect(reporterRef(HRD)).toBeNull();
  });
});

describe('setViolationFollowUp — gerbang', () => {
  it('tolak status/tanggapan tidak valid tanpa menyentuh DB', async () => {
    const c = rls(makeClient({ user: { id: SPV } }));
    expect((await setViolationFollowUp(RID, 'closed', '')).ok).toBe(false);
    expect((await setViolationFollowUp('x', 'done', '')).ok).toBe(false);
    expect((await setViolationFollowUp(RID, 'done', 'x'.repeat(2001))).ok).toBe(false);
    expect(c.calls).toHaveLength(0);
  });

  it.each([
    ['HRD Mode Admin', { role: 'hrd' }, 'admin'],
    ['SPV pemegang izin HRD di Mode Admin', { role: 'spv', is_hrd_admin: true }, 'admin'],
    ['pegawai', { role: 'employee' }, 'spv'],
  ])('tolak %s sebelum membaca laporan', async (_l, row, m) => {
    mode = m;
    const admin = setup(HRD, row, STAF2);
    expect((await setViolationFollowUp(RID, 'done', '')).ok).toBe(false);
    expect(admin.calls).toHaveLength(0);
  });

  it.each([
    ['SPV atas pegawai berkoordinator (hanya baca)', SPV, { role: 'spv' }, STAF, true, /atasan langsung/],
    ['Direksi atas laporan yang ditangani SPV', DIR, { role: 'direksi' }, STAF2, true, /atasan langsung/],
    ['SPV atas laporan lama (sebelum 0074)', SPV, { role: 'spv' }, STAF2, false, /tidak ditemukan/],
    ['HRD Mode SPV di luar timnya', HRD_POS, { role: 'hrd' }, STAF2, true, /tidak ditemukan/],
    ['koordinator atas laporan tentang dirinya', KOOR, { role: 'employee', is_coordinator: true }, KOOR, true, /tidak ditemukan/],
  ])('tolak %s', async (_l, uid, me, target, fl, msg) => {
    const admin = setup(uid, me, target, fl);
    expect(await setViolationFollowUp(RID, 'done', '')).toEqual({ ok: false, error: expect.stringMatching(msg) });
    expect(admin.calls.filter((x) => x.op === 'update')).toHaveLength(0);
  });

  it('gagal membaca laporan → ditolak', async () => {
    rls(makeClient({ user: { id: SPV }, tables: { employees: [{ data: { ...ROW, role: 'spv' } }] } }));
    const admin = svc(makeClient({ tables: { outside_mapping_notes: [{ error: { code: '57014', message: 'timeout' } }] } }));
    expect((await setViolationFollowUp(RID, 'done', '')).ok).toBe(false);
    expect(admin.calls.filter((x) => x.op === 'update')).toHaveLength(0);
  });
});

describe('setViolationFollowUp — simpan', () => {
  it.each([
    ['koordinator atas binaannya', KOOR, { role: 'employee', is_coordinator: true }, STAF, true],
    ['SPV atas pegawai tanpa koordinator', SPV, { role: 'spv' }, STAF2, true],
    ['SPV atas koordinatornya', SPV, { role: 'spv' }, KOOR, true],
    ['Direksi atas SPV', DIR, { role: 'direksi' }, SPV, true],
    ['Direksi atas laporan lama', DIR, { role: 'direksi' }, STAF, false],
  ])('%s', async (_l, uid, me, target, fl) => {
    const admin = setup(uid, me, target, fl);
    expect(await setViolationFollowUp(RID, 'done', '')).toEqual({ ok: true });
    expect(admin.calls.filter((x) => x.op === 'update')).toHaveLength(1);
  });

  it('menulis hanya kolom tindak lanjut; log tanpa isi tanggapan & tanpa nama terlapor', async () => {
    const admin = setup(SPV, { role: 'spv' }, STAF2);
    expect(await setViolationFollowUp(RID, 'in_progress', '  Sedang diperiksa.  ')).toEqual({ ok: true });
    const upd = admin.calls.find((x) => x.op === 'update')!;
    expect(upd.filters).toEqual([['eq', 'id', RID]]);
    expect(upd.payload).toMatchObject({ status: 'in_progress', hrd_response: 'Sedang diperiksa.' });
    expect(Object.keys(upd.payload as object).sort()).toEqual(['hrd_response', 'responded_at', 'status']);
    const [entry, actor] = vi.mocked(logAuditAsService).mock.calls[0];
    expect(JSON.stringify(entry)).not.toContain('Sedang diperiksa');
    expect(JSON.stringify(entry)).not.toContain(STAF2);
    expect(entry).toMatchObject({ action: 'violation.followUp', targetId: RID, targetLabel: null });
    expect(actor).toEqual({ id: SPV, name: 'Pelaku' });
  });

  it('kolom 0062 belum ada → pesan belum aktif, tanpa log', async () => {
    setup(SPV, { role: 'spv' }, STAF2, true, { error: { code: '42703', message: 'column outside_mapping_notes.status does not exist' } });
    expect(await setViolationFollowUp(RID, 'done', '')).toEqual({ ok: false, error: expect.stringMatching(/belum aktif/) });
    expect(logAuditAsService).not.toHaveBeenCalled();
  });
});
