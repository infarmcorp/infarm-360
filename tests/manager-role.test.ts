import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeDb } from './helpers/fake-postgrest';

/**
 * Peran MANAGER (pemilik 2026-12-24, migrasi 0075): Pegawai → Koordinator → SPV → Manager → Direksi, tingkat yang tidak ada
 * dilewati. Dijalankan dari data tim sampai ke hak di server: persetujuan, KPI, detail laporan, dan laporan pelanggaran.
 */
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logAuditAsService: vi.fn(async () => {}), logHrdAction: vi.fn(async () => {}) }));
vi.mock('@/lib/final-lock', () => ({ finalLockErrorForMonths: vi.fn(async () => 'LOLOS-LINGKUP') }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { direksiReach, kpiHandled, managerReach, upperApprovers } from '@/lib/team-reach';
import { loadVisibleViolations, violationPageAllowed } from '@/lib/violation-access';
import { loadReportForUpper, inSpvDivisionScope } from '@/lib/report';
import { saveKpiScores } from '@/app/(app)/kpi/actions';
import { setSpvAcc } from '@/app/(app)/laporan-tim/actions';
import { updateEmployee } from '@/app/(app)/admin/pegawai/actions';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [DIR, MGR, SPV, KOOR, BINAAN, STAF, SPV_KELUAR, YATIM, LANGSUNG, SPV_BEBAS, STAF_BEBAS, TANPA, KOOR_MGR, BINAAN_MGR, HRD, MGR_KELUAR, SPV_MK, SPV_LAIN] =
  Array.from({ length: 18 }, (_, i) => id(i + 1));
const p = (pid: string, role: string, x: Record<string, unknown> = {}) =>
  ({ id: pid, name: pid, dept: 'Ops', role, is_active: true, is_external: false, is_coordinator: false, is_hrd_admin: false, ...x });
const tables = (managerActive = true) => ({
  employees: [
    p(DIR, 'direksi'), p(MGR, 'manager', { is_active: managerActive }), p(SPV, 'spv'), p(SPV_LAIN, 'spv', { dept: 'Sales' }), p(KOOR, 'employee', { is_coordinator: true }),
    p(BINAAN, 'employee'), p(STAF, 'employee'), p(SPV_KELUAR, 'spv', { is_active: false }), p(YATIM, 'employee'), p(LANGSUNG, 'employee'),
    p(SPV_BEBAS, 'spv'), p(STAF_BEBAS, 'employee'), p(TANPA, 'employee'), p(KOOR_MGR, 'employee', { is_coordinator: true }),
    p(BINAAN_MGR, 'employee'), p(HRD, 'hrd'), p(MGR_KELUAR, 'manager', { is_active: false }), p(SPV_MK, 'spv'),
  ],
  spv_team_members: ([
    [DIR, MGR], [MGR, SPV], [MGR, SPV_LAIN], [SPV, KOOR], [SPV, BINAAN], [SPV, STAF], [MGR, SPV_KELUAR], [SPV_KELUAR, YATIM], [MGR, LANGSUNG],
    [SPV_BEBAS, STAF_BEBAS], [MGR, KOOR_MGR], [MGR_KELUAR, SPV_MK],
  ] as const).map(([spv_id, employee_id]) => ({ spv_id, employee_id })),
  coordinator_team_members: [{ coordinator_id: KOOR, employee_id: BINAAN }, { coordinator_id: KOOR_MGR, employee_id: BINAAN_MGR }],
  periods: [{ id: 'p1', status: 'active' }],
  final_reports: [] as Record<string, unknown>[],
});

/** Pengguna yang login + isi database (fakeDb hanya baca: jalur yang lolos lingkup berhenti di langkah berikutnya). */
function login(uid: string, db = fakeDb(tables())) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createClient).mockResolvedValue({ ...db, auth: { getUser: async () => ({ data: { user: { id: uid } } }) } } as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createAdminClient).mockReturnValue(db as any);
}
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();
beforeEach(() => { vi.clearAllMocks(); login(MGR); });

describe('jangkauan', () => {
  it('manager menangani SPV lintas divisi, staf langsung, koordinator tanpa SPV, dan tim SPV yang keluar; sisanya hanya dilihat', async () => {
    const r = await managerReach(MGR);
    expect(ids(r.handle)).toEqual(ids([SPV, SPV_LAIN, SPV_KELUAR, YATIM, LANGSUNG, KOOR_MGR].map((x) => ({ id: x }))));
    expect(ids(r.view)).toEqual(ids([KOOR, BINAAN, STAF, BINAAN_MGR].map((x) => ({ id: x }))));
  });
  it('Direksi menangani manager, SPV tanpa manager aktif, dan pegawai tanpa atasan; SPV yang punya manager hanya dilihat', async () => {
    const r = await direksiReach();
    expect(ids(r.handle)).toEqual(ids([MGR, SPV_BEBAS, TANPA, HRD, MGR_KELUAR, SPV_MK].map((x) => ({ id: x }))));
    expect(ids(r.view)).toEqual(ids([SPV, SPV_LAIN, SPV_KELUAR].map((x) => ({ id: x }))));
  });
  it('KPI: manager untuk staf tanpa SPV/koordinator, Direksi untuk pegawai tanpa atasan', async () => {
    expect(ids(kpiHandled(await managerReach(MGR)))).toEqual(ids([YATIM, LANGSUNG, KOOR_MGR].map((x) => ({ id: x }))));
    expect(ids(kpiHandled(await direksiReach()))).toEqual([TANPA]);
  });
  it('manager nonaktif dilewati → SPV-nya ke Direksi, tim SPV yang keluar ke HRD Mode SPV & Direksi', async () => {
    login(DIR, fakeDb(tables(false)));
    const h = ids((await direksiReach()).handle);
    for (const x of [SPV, SPV_LAIN, YATIM, LANGSUNG]) expect(h).toContain(x);
    expect(h).not.toContain(STAF); // SPV-nya masih ada
  });
  it('label penyetuju untuk HRD', async () => {
    const m = await upperApprovers();
    expect([m.get(SPV), m.get(LANGSUNG), m.get(MGR), m.get(TANPA), m.get(STAF), m.get(BINAAN)]).toEqual(['Manager', 'Manager', 'Direksi', 'Direksi', undefined, undefined]);
  });
});

describe('hak di server', () => {
  const NO_REPORT = 'Laporan belum tersedia (menunggu HRD membuat draf)'; // = lolos pemeriksaan lingkup
  const acc = async (uid: string, target: string) => { login(uid); const r = await setSpvAcc(target, true); return r.ok ? 'ok' : r.error; };
  it('persetujuan satu tahap: laporan SPV oleh manager, bukan Direksi', async () => {
    expect(await acc(MGR, SPV)).toBe(NO_REPORT);
    expect(await acc(DIR, SPV)).toMatch(/disetujui atasan langsungnya/);
    expect(await acc(DIR, MGR)).toBe(NO_REPORT);
    expect(await acc(DIR, TANPA)).toBe(NO_REPORT);
  });
  it('manager tak menyetujui tim SPV, orang luar, atau dirinya', async () => {
    for (const t of [STAF, BINAAN, KOOR, SPV_BEBAS, TANPA]) expect(await acc(MGR, t)).toMatch(/^Manager hanya dapat menyetujui/);
    expect(await acc(MGR, MGR)).toMatch(/laporan Anda sendiri/);
  });
  const kpi = async (uid: string, target: string) => {
    login(uid);
    const r = await saveKpiScores({ ym: '2026-12', rows: [{ employeeId: target, score: 90 }] });
    return r.ok ? 'ok' : r.error;
  };
  it('KPI', async () => {
    for (const t of [MGR, LANGSUNG, YATIM]) expect(await kpi(MGR, t)).toBe('LOLOS-LINGKUP');
    for (const t of [SPV, STAF, BINAAN, TANPA]) expect(await kpi(MGR, t)).toMatch(/^Manager hanya dapat/);
    expect(await kpi(DIR, TANPA)).toBe('LOLOS-LINGKUP');
    for (const t of [LANGSUNG, SPV_BEBAS, MGR]) expect(await kpi(DIR, t)).toMatch(/^Direksi hanya dapat/);
    expect(await kpi(HRD, MGR)).toMatch(/di luar divisi/); // HRD Mode SPV sedivisi, manager di atasnya
  });
  it('detail laporan: di luar jangkauan ditolak sebelum laporannya dibaca; belum dirilis → ditolak', async () => {
    const db = fakeDb(tables());
    login(MGR, db);
    const period = { id: 'p1', label: 'Q4 2026', has_360: true };
    expect(await loadReportForUpper(MGR, STAF_BEBAS, period)).toBeNull();
    expect(await loadReportForUpper(SPV, STAF, period)).toBeNull(); // bukan manager/Direksi
    expect(db.requests.final_reports).toBeUndefined();
    expect(await loadReportForUpper(MGR, STAF, period)).toBeNull(); // dalam jangkauan, belum dirilis
    expect(db.requests.final_reports).toBe(1);
  });
  it('SPV / HRD Mode SPV sedivisi tidak membuka laporan manager', () => {
    expect(inSpvDivisionScope({ dept: 'Ops' }, { dept: 'Ops', role: 'manager' })).toBe(false);
  });
});

describe('laporan pelanggaran', () => {
  const row = (target_id: string) => ({
    id: target_id, period_id: 'p1', target_id, aspect_id: null, category: null, is_other: true, incident_date: '2026-12-01',
    body: 'Isi laporan yang cukup panjang.', note: null, status: 'received', hrd_response: null, responded_at: null, for_leader: true,
  });
  const seen = async (uid: string, role: string) => {
    const db = fakeDb({ ...tables(), outside_mapping_notes: [MGR, SPV, STAF, BINAAN, LANGSUNG, YATIM, TANPA].map(row) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { reports } = await loadVisibleViolations(db as any, { id: uid, role });
    return Object.fromEntries(reports.map((r) => [r.target_id, r.access]));
  };
  it('tentang SPV & staf langsung → manager; tim SPV hanya dibaca; tentang manager → Direksi', async () => {
    expect(await seen(MGR, 'manager')).toEqual({ [SPV]: 'handle', [LANGSUNG]: 'handle', [YATIM]: 'handle', [STAF]: 'view', [BINAAN]: 'view' });
    expect(await seen(SPV, 'spv')).toEqual({ [STAF]: 'handle', [BINAAN]: 'view' });
    const d = await seen(DIR, 'direksi');
    expect([d[MGR], d[TANPA], d[SPV], d[LANGSUNG]]).toEqual(['handle', 'handle', 'view', 'view']);
  });
  it('gerbang halaman', () => {
    expect(violationPageAllowed({ role: 'manager' }, 'spv')).toBe(true);
    expect(violationPageAllowed({ role: 'manager', is_hrd_admin: true }, 'admin')).toBe(false);
  });
});

describe('Kelola Pegawai', () => {
  const input = (spvId: string | null) => ({ id: LANGSUNG, name: 'Nama Baru', empCode: 'EMP010', dept: 'Ops', role: 'manager', email: 'x@x.id', spvId });
  it('atasan manager hanya Direksi', async () => {
    login(HRD);
    expect(await updateEmployee(input(SPV))).toEqual({ ok: false, error: 'Atasan seorang Manager hanya Direksi. Pilih Direksi atau kosongkan atasannya.' });
  });
  it('koordinator harus dicabut dulu sebelum menjadi manager', async () => {
    login(HRD);
    const r = await updateEmployee({ ...input(DIR), id: KOOR });
    expect(r.ok ? '' : r.error).toMatch(/Cabut peran Koordinator/);
  });
});
