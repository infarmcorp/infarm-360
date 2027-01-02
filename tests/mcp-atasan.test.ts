import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Koneksi Claude untuk ATASAN (pemilik 2026-12-29): hanya membaca + memberi saran. Persetujuan laporan, KPI yang belum diisi,
 * kemajuan penilaian 360° tim, laporan pelanggaran, dan Direksi. Tak ada alat yang menulis selain usulan.
 */
const auth = { getClaims: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));

type Query = { table: string; op: string; tests: ((r: Record<string, unknown>) => boolean)[] };
let tables: Record<string, Record<string, unknown>[]>;
const queries: Query[] = [];
/** Service role tiruan: eq, neq, dan in menyaring kolom yang ada di baris. */
function from(table: string) {
  const q: Query = { table, op: 'select', tests: [] };
  queries.push(q);
  const rows = () => (tables[table] ?? []).filter((r) => q.tests.every((t) => t(r)));
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'order', 'limit', 'lt', 'gte', 'not', 'range', 'or']) b[m] = () => b;
  b.eq = (c: string, v: unknown) => { q.tests.push((r) => !(c in r) || r[c] === v); return b; };
  b.neq = (c: string, v: unknown) => { q.tests.push((r) => r[c] !== v); return b; };
  b.in = (c: string, v: unknown[]) => { q.tests.push((r) => !(c in r) || v.includes(r[c])); return b; };
  for (const m of ['insert', 'upsert', 'update', 'delete']) b[m] = () => { q.op = m; return b; };
  b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
  b.then = (f: (r: unknown) => unknown, g: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(f, g);
  return b;
}
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({ from }),
  createClient: async () => ({ auth: { getUser: vi.fn() }, from }),
}));
const direksiLoader = vi.fn();
vi.mock('@/lib/report', async (orig) => ({ ...(await orig<object>()), loadReportForDireksiReview: (...a: unknown[]) => direksiLoader(...a) }));
const reach = vi.fn();
vi.mock('@/lib/team-reach', async (orig) => ({ ...(await orig<object>()), direksiReach: () => reach(), managerReach: () => reach() }));
vi.mock('@/lib/orphan-team', async (orig) => ({ ...(await orig<object>()), loadManagedOrphans: async () => [], loadOrphanIds: async () => [] }));
const visible = vi.fn();
vi.mock('@/lib/violation-access', async (orig) => ({ ...(await orig<object>()), loadVisibleViolations: (...a: unknown[]) => visible(...a) }));
const late = vi.fn();
let pendingLate: { employeeId: string }[] = [];
vi.mock('@/lib/late-server', () => ({ loadLateSummaries: (...a: unknown[]) => late(...a), loadPendingLatePenalties: async () => pendingLate }));
vi.mock('@/lib/todos/compute', () => ({ getTodos: async () => [] }));
vi.mock('@/lib/audit/log', () => ({ logAuditAsService: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { POST } from '@/app/api/mcp/route';

const ENV = { MCP_ENABLED: 'true', MCP_CLIENT_IDS: 'claude-1', NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', VERCEL_ENV: 'preview' };
const base = { emp_code: 'X', nickname: null, dept: 'Produksi', role: 'employee', is_active: true, is_external: false, is_hrd_admin: false, hrd_sections: null, is_coordinator: false };
const SPV = { ...base, id: 'u1', emp_code: 'S-1', name: 'Sari Supervisor', role: 'spv' };
const BUDI = { ...base, id: 'e2', emp_code: 'P-2', name: 'Budi Santoso' };
const CIA = { ...base, id: 'e3', emp_code: 'P-3', name: 'Cia Lestari' };
const DEDI = { ...base, id: 'e4', emp_code: 'P-4', name: 'Dedi Koordinasi' };
const EKO = { ...base, id: 'e5', emp_code: 'P-5', name: 'Eko Luar', dept: 'Gudang' };
const REPORT = {
  emp: { id: 'e2', name: BUDI.name, dept: BUDI.dept }, status: 'draft', finalScore: 80, kpiAvg: 80, s360: 80, latePenalty360: 0,
  aspects: [{ name: 'Integritas', score: 80, self: 90 }], aspectSummaries: { Integritas: 'RINGKASAN-HRD' }, qualSummaries: {}, pdfNotes: {}, qualQuestions: [],
  byAspect: [{ name: 'Integritas', indicators: [{ num: 1, text: 'Jujur', ratings: [4], entries: [{ rating: 4, comment: 'KOMENTAR-MENTAH' }] }] }],
  essays: [{ question: 'Kekuatan?', answers: ['ESAI-MENTAH'] }], assessors: [{ assessorName: 'NAMA-PENILAI' }],
};

function call(method: string, params: object = {}) {
  return POST(new Request('https://app.test/api/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer tok' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }));
}
const runTool = async (name: string, args: object = {}) => (await (await call('tools/call', { name, arguments: args })).json()).result;
const answer = async (name: string, args: object = {}) => JSON.parse((await runTool(name, args)).content[0].text);
const toolNames = async () => (await (await call('tools/list')).json()).result.tools.map((t: { name: string }) => t.name);
const as = (o: object) => { tables.employees = [{ ...SPV, ...o }, BUDI, CIA, DEDI, EKO]; };

beforeEach(() => {
  vi.clearAllMocks();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-1' } } });
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  queries.length = 0;
  tables = {
    employees: [SPV, BUDI, CIA, DEDI, EKO],
    mcp_access: [],
    periods: [{ id: 'p4', label: 'Q4 2026', has_360: true, form_open: true, status: 'active', start_date: '2026-10-01', assessment_deadline: null }],
    spv_team_members: [{ spv_id: 'u1', employee_id: 'e2' }, { spv_id: 'u1', employee_id: 'e3' }, { spv_id: 'u1', employee_id: 'e4' }],
    coordinator_team_members: [{ coordinator_id: 'k1', employee_id: 'e4' }],
    final_reports: [
      { period_id: 'p4', employee_id: 'e2', status: 'in_review', spv_acc: false },
      { period_id: 'p4', employee_id: 'e3', status: 'draft', spv_acc: false },
      { period_id: 'p4', employee_id: 'e4', status: 'in_review', spv_acc: false },
      { period_id: 'p4', employee_id: 'e5', status: 'finalized', spv_acc: true },
    ],
    period_months: [{ period_id: 'p4', ym: '2026-10' }, { period_id: 'p4', ym: '2099-01' }],
    kpi_scores: [{ employee_id: 'e2', ym: '2026-10', score: 90 }],
    mappings: [
      { assessor_id: 'e2', target_id: 'e3' }, { assessor_id: 'e2', target_id: 'e5' }, { assessor_id: 'e2', target_id: 'u1' },
      { assessor_id: 'e3', target_id: 'e2' },
    ],
    assessments: [
      { assessor_id: 'e2', target_id: 'e3', status: 'submitted' }, { assessor_id: 'e2', target_id: 'u1', status: 'invalidated' },
    ],
    culture_aspects: [{ id: 'a1', name: 'Integritas' }],
  };
  reach.mockResolvedValue({ handle: [], view: [] });
  late.mockResolvedValue({ deadline: null, byAssessor: new Map() });
  pendingLate = [];
  visible.mockResolvedValue({ reports: [], people: new Map() });
});
afterEach(() => vi.unstubAllEnvs());

describe('alat atasan hanya membaca', () => {
  it('alat baru bertanda hanya baca; pegawai biasa tidak mendapatkannya', async () => {
    const { result } = await (await call('tools/list')).json();
    for (const t of result.tools.filter((t: { name: string }) => ['persetujuan_laporan', 'kemajuan_penilaian_tim', 'laporan_pelanggaran'].includes(t.name))) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(true);
    }
    as({ role: 'employee' });
    const names = await toolNames();
    for (const t of ['persetujuan_laporan', 'kemajuan_penilaian_tim', 'laporan_pelanggaran', 'status_laporan_perusahaan']) expect(names).not.toContain(t);
  });

  it('persetujuan laporan: lingkup setSpvAcc (tanpa diri sendiri & anggota berkoordinator), tak ada yang ditulis', async () => {
    const a = await answer('persetujuan_laporan');
    expect(a.menunggu_persetujuan_anda).toEqual({ jumlah: 1, pegawai: [{ nama: 'Budi Santoso', divisi: 'Produksi', status_laporan: expect.any(String) }] });
    expect(a.belum_dirilis_hrd).toMatchObject({ jumlah: 1, pegawai: ['Cia Lestari'] });
    expect(JSON.stringify({ ...a, disetujui_koordinator: undefined })).not.toMatch(/Dedi|Eko|Sari/);
    expect(a.disetujui_koordinator.map((c: { nama: string }) => c.nama)).toEqual(['Dedi Koordinasi']); // disebut, tidak masuk daftar Anda
    expect(a.link).toBe('https://app.test/laporan-tim');
    expect(queries.filter((q) => q.op !== 'select' && q.table !== 'mcp_usage')).toEqual([]); // selain catatan pemakaian
  });

  it('koordinator di tim terlihat: dashboard_tim, KPI, dan persetujuan menyebut anggota yang diurus koordinator', async () => {
    tables.employees = [SPV, BUDI, CIA, DEDI, EKO, { ...base, id: 'k1', emp_code: 'K-1', name: 'Kiki Koordinator', is_coordinator: true }];
    tables.spv_team_members.push({ spv_id: 'u1', employee_id: 'k1' });
    const d = await answer('dashboard_tim');
    expect(d.kelompok_koordinator).toEqual([{ koordinator: 'Kiki Koordinator', anggota: ['Dedi Koordinasi'] }]);
    expect(d.pegawai.find((p: { nama: string }) => p.nama === 'Dedi Koordinasi')).toMatchObject({ koordinator: 'Kiki Koordinator' });
    expect(d.pegawai.find((p: { nama: string }) => p.nama === 'Kiki Koordinator')).toMatchObject({ adalah_koordinator: true, peran: 'Pegawai + Koordinator' });
    expect(d.pegawai.find((p: { nama: string }) => p.nama === 'Sari Supervisor')).toMatchObject({ peran: 'Supervisor' });
    expect((await answer('tugas_saya')).kpi_belum_diisi.diisi_koordinator).toEqual([{ nama: 'Dedi Koordinasi', koordinator: 'Kiki Koordinator' }]);
    expect((await answer('persetujuan_laporan')).disetujui_koordinator).toEqual([{ nama: 'Dedi Koordinasi', koordinator: 'Kiki Koordinator' }]);
    tables.coordinator_team_members = [];
    expect((await answer('dashboard_tim')).kelompok_koordinator).toEqual([]);
  });

  it('tugas_saya menyertakan KPI yang belum diisi (bulan yang sudah berjalan saja)', async () => {
    const a = await answer('tugas_saya');
    expect(a.kpi_belum_diisi.bulan).toEqual([{ bulan: '2026-10', belum_diisi: ['Cia Lestari', 'Sari Supervisor (Anda sendiri)'] }]);
    as({ role: 'employee' });
    expect((await answer('tugas_saya')).kpi_belum_diisi).toBeUndefined();
  });

  it('kemajuan penilaian tim: hanya jumlah wajib sebagai penilai; dibatalkan gugur; siapa yang dinilai tidak dibuka', async () => {
    const a = await answer('kemajuan_penilaian_tim');
    const budi = a.pegawai.find((p: { nama: string }) => p.nama === 'Budi Santoso');
    expect(budi).toMatchObject({ penilaian_wajib: 2, terkirim: 1, sisa: 1 });
    expect(a.pegawai.find((p: { nama: string }) => p.nama === 'Cia Lestari')).toMatchObject({ penilaian_wajib: 1, terkirim: 0 });
    expect(JSON.stringify(a.pegawai)).not.toMatch(/Eko|target/);
  });

  it('laporan pelanggaran: ringkasan per status & peran; tanpa penanda pelapor; bertanda tulisan orang lain', async () => {
    visible.mockResolvedValue({
      reports: [
        { id: 'v1', period_id: 'p4', target_id: 'e2', category: 'Integritas', aspect_id: null, body: 'Isi laporan', note: null, incident_date: '2026-12-01', status: 'received', hrd_response: null, access: 'handle', reporter_ref: 'RAHASIA' },
        { id: 'v2', period_id: 'p4', target_id: 'e3', category: 'Integritas', aspect_id: null, body: 'Lain', note: null, incident_date: '2026-11-01', status: 'done', hrd_response: 'Sudah', access: 'view', reporter_ref: 'RAHASIA' },
      ],
      people: new Map([['e2', { name: 'Budi Santoso', dept: 'Produksi', role: 'spv', is_coordinator: false }], ['e3', { name: 'Cia Lestari', dept: 'Produksi', role: 'employee', is_coordinator: true }]]),
    });
    const res = await runTool('laporan_pelanggaran');
    expect(res.content[0].text).not.toContain('RAHASIA');
    const a = JSON.parse(res.content[0].text);
    expect(a.PERINGATAN).toBeTruthy();
    expect(a.ringkasan).toEqual({ total: 2, belum_ditangani: 1, sedang_ditindaklanjuti: 0, selesai: 1, anda_tindaklanjuti_belum_selesai: 1 });
    expect(a.laporan.map((l: { peran_anda: string }) => l.peran_anda)).toEqual(['Anda yang menindaklanjuti', 'Hanya membaca (ditindaklanjuti atasan lain)']);
    expect((await answer('laporan_pelanggaran', { status: 'selesai' })).laporan).toHaveLength(1);
    expect(a.per_peran_terlapor).toEqual({ Supervisor: 1, 'Pegawai + Koordinator': 1 });
    expect(a.laporan[0].peran_terlapor).toBe('Supervisor');
    expect(a.catatan).toContain('Jangan membuat atau menawarkan file');
  });
});

describe('saringan laporan pelanggaran', () => {
  const v = (id: string, target: string, access: string) => ({ id, period_id: 'p4', target_id: target, category: 'Integritas', aspect_id: null, body: `Isi ${id}`, note: null, incident_date: '2026-12-01', status: 'received', hrd_response: null, access });
  beforeEach(() => visible.mockResolvedValue({
    reports: [v('v1', 'k1', 'handle'), v('v2', 'k2', 'view'), v('v3', 'e2', 'handle')],
    people: new Map([
      ['k1', { name: '[CONTOH] Rina Kembar', dept: 'Operasional (Contoh)', role: 'employee' }],
      ['k2', { name: '[CONTOH] Rina Kembar', dept: 'Penjualan (Contoh)', role: 'employee' }],
      ['e2', { name: 'Budi Santoso', dept: 'Produksi', role: 'spv' }],
    ]),
  }));
  it('terlapor: nama kembar diminta diperjelas, nama + divisi menyaring; di luar daftar = tidak ada', async () => {
    const kembar = await runTool('laporan_pelanggaran', { terlapor: 'Rina Kembar' });
    expect(kembar.isError).toBe(true);
    expect(kembar.content[0].text).toContain('Ada 2 pegawai yang cocok');
    const a = await answer('laporan_pelanggaran', { terlapor: 'rina operasional' });
    expect(a.ringkasan.total).toBe(1);
    expect(a.laporan.map((l: { isi: string }) => l.isi)).toEqual(['Isi v1']);
    expect((await runTool('laporan_pelanggaran', { terlapor: 'Eko' })).content[0].text).toContain('Tidak ada laporan pelanggaran tentang "Eko"');
  });
  it('tanggungan_saja: hanya yang pengguna tindak lanjuti', async () => {
    const a = await answer('laporan_pelanggaran', { tanggungan_saja: true });
    expect(a.ringkasan.total).toBe(2);
    expect(a.laporan.every((l: { peran_anda: string }) => l.peran_anda === 'Anda yang menindaklanjuti')).toBe(true);
  });
});

describe('peta waktu', () => {
  it('akun_tersambung membawa periode aktif, laporan Final terbaru, dan rencana yang bisa diisi beserta kuartal pelaksanaannya', async () => {
    tables.periods.push({ id: 'p3', label: 'Q3 2026', has_360: true, status: 'ended', start_date: '2026-07-01', dev_plan_closed_at: null, dev_plan_due: '2027-01-15' });
    tables.final_reports.push({ period_id: 'p3', employee_id: 'u1', status: 'finalized', spv_acc: true });
    const { peta_waktu: w } = await answer('akun_tersambung');
    expect(w.periode_aktif).toMatchObject({ kuartal: 'Q4 2026', bulan_kpi_berjalan: ['2026-10'], form_360_terbuka: true });
    expect(w.laporan_final_terbaru_saya).toBe('Q3 2026');
    expect(w.rencana_pengembangan_bisa_diisi).toEqual([expect.objectContaining({ dari_laporan: 'Q3 2026', dijalankan_di: 'Q4 2026' })]);
  });
  it('petunjuk: tanya bila "kuartal ini" bisa dua arti, sebut nama kuartal', () => {
    const src = readFileSync('lib/mcp/server.ts', 'utf8');
    expect(src).toContain('lihat peta_waktu di akun_tersambung');
    expect(src).toContain('jangan "kuartal ini"');
    expect(src).toContain('(bukan ACC)');
    expect(src).toContain('Jangan menawarkan atau membuat file (Excel');
  });
});

describe('Direksi', () => {
  beforeEach(() => as({ role: 'direksi', dept: 'BOD' }));
  it('laporan pegawai mana pun lewat jalur Tinjauan Hasil Akhir, tanpa komentar asli maupun nama penilai', async () => {
    direksiLoader.mockResolvedValue(REPORT);
    const res = await runTool('laporan_pegawai', { pegawai: 'Eko Luar' });
    expect(direksiLoader).toHaveBeenCalledWith('u1', 'e5', expect.objectContaining({ id: 'p4' }));
    for (const s of ['KOMENTAR-MENTAH', 'ESAI-MENTAH', 'NAMA-PENILAI']) expect(res.content[0].text).not.toContain(s);
    expect(res.content[0].text).toContain('RINGKASAN-HRD');
  });
  it('rerata rating per indikator: angka saja; penilai < 3 disembunyikan', async () => {
    const ind = (text: string, ratings: number[]) => ({ num: 1, text, ratings, entries: ratings.map((rating) => ({ rating, comment: 'KOMENTAR-MENTAH' })) });
    direksiLoader.mockResolvedValue({ ...REPORT, byAspect: [{ name: 'Integritas', indicators: [ind('Jujur', [5, 4, 3]), ind('Tepat waktu', [2, 1])] }] });
    const res = await runTool('laporan_pegawai', { pegawai: 'Eko Luar' });
    expect(res.content[0].text).not.toContain('KOMENTAR-MENTAH');
    expect(JSON.parse(res.content[0].text).rating_per_indikator.aspek).toEqual([{ aspek: 'Integritas', indikator: [
      { indikator: 'Jujur', rerata: 4, jumlah_penilai: 3 },
      { indikator: 'Tepat waktu', rerata: null, jumlah_penilai: 2, catatan: 'Disembunyikan: penilai kurang dari 3 orang' },
    ] }]);
  });
  it('status laporan perusahaan: jumlah per status & per divisi', async () => {
    const a = await answer('status_laporan_perusahaan');
    expect(a.semua.jumlah).toBe(5);
    expect(a.semua.sudah_disetujui_atasan).toBe(1);
    expect(a.per_divisi.map((d: { divisi: string }) => d.divisi)).toEqual(['BOD', 'Gudang', 'Produksi']);
    expect(a.link).toBe('https://app.test/review-hasil?period=p4');
  });
  it('status laporan tanpa kuartal: periode aktif + kuartal sebelumnya, Claude diminta menyebut keduanya; kuartal disebut = satu saja', async () => {
    tables.periods = [...tables.periods, { id: 'p3', label: 'Q3 2026', has_360: true, status: 'locked', start_date: '2026-07-01' }];
    tables.final_reports = [...tables.final_reports, { period_id: 'p3', employee_id: 'e2', status: 'finalized', spv_acc: true }, { period_id: 'p3', employee_id: 'e3', status: 'finalized', spv_acc: true }];
    const a = await answer('status_laporan_perusahaan');
    expect(a.periode).toBe('Q4 2026');
    expect(a.kuartal_sebelumnya).toMatchObject({ periode: 'Q3 2026', link: 'https://app.test/review-hasil?period=p3' });
    expect(a.kuartal_sebelumnya.semua.sudah_disetujui_atasan).toBe(2);
    expect(a.catatan_dua_kuartal).toContain('Q4 2026');
    expect(a.catatan_dua_kuartal).toContain('Q3 2026');
    const q3 = await answer('status_laporan_perusahaan', { kuartal: 'Q3 2026' });
    expect(q3.periode).toBe('Q3 2026');
    expect(q3).not.toHaveProperty('kuartal_sebelumnya');
    expect(q3).not.toHaveProperty('catatan_dua_kuartal');
  });
});

describe('HRD Admin (satu konektor, pemilik 2026-12-30)', () => {
  const HRD = { role: 'hrd', dept: 'HRD-GA', is_hrd_admin: true };
  const instructionsOf = async () => (await (await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })).json()).result.instructions as string;

  it('HRD jabatan mendapat alat tim + alat HRD Admin; petunjuk meminta menyebut kapasitas dan bertanya bila dua arti', async () => {
    as(HRD);
    expect(await toolNames()).toEqual(expect.arrayContaining(['persetujuan_laporan', 'dashboard_tim', 'status_laporan_perusahaan', 'kepatuhan_penilaian', 'periksa_data_pegawai']));
    const ins = await instructionsOf();
    expect(ins).toContain('dua kapasitas');
    expect(ins).toContain('Sebagai supervisor divisi HRD-GA');
    expect(ins).toContain('Tim Anda atau seluruh perusahaan?');
    expect(ins).toContain('HRD Admin tidak punya akses ke laporan pelanggaran');
    as({});
    expect(await instructionsOf()).not.toContain('dua kapasitas');
    as({ hrd_sections: ['laporan'], is_hrd_admin: true, role: 'employee' });
    expect(await instructionsOf()).not.toContain('dua kapasitas');
  });

  it('petunjuk ringkasan: hanya HRD bagian Laporan diwajibkan memanggil bahan_ringkasan dan mengikuti aturan HRD', async () => {
    as({ hrd_sections: ['laporan'], is_hrd_admin: true, role: 'employee' });
    const ins = await instructionsOf();
    expect(ins).toContain('WAJIB panggil bahan_ringkasan');
    expect(ins).toContain('Syarat meringkas satu laporan lewat Claude');
    expect(ins).toContain('JANGAN memilih sendiri: tanyakan dulu pegawai yang mana');
    expect(ins).toContain('cek dengan aturan_ringkasan');
    expect(ins).toContain('jangan memakai aturan dari ingatan');
    expect(ins).toContain('isi versi_aturan');
    expect(ins).toContain('aturan yang ditempel/dilampirkan pengguna di chat');
    expect(ins).toContain('siap_diringkas = false jangan ditawarkan');
    expect(ins).toContain('isi lanjut_tanpa_opsional = true (juga saat menyimpan) hanya bila ia setuju');
    as({ hrd_sections: ['kepatuhan'], is_hrd_admin: true, role: 'employee' });
    expect(await instructionsOf()).not.toContain('bahan_ringkasan');
    as({});
    expect(await instructionsOf()).not.toContain('bahan_ringkasan');
  });

  it('status laporan perusahaan untuk HRD bagian Laporan menautkan Review & Finalisasi', async () => {
    as({ role: 'employee', is_hrd_admin: true, hrd_sections: ['laporan'] });
    expect((await answer('status_laporan_perusahaan')).link).toBe('https://app.test/admin/laporan?period=p4');
  });

  it('kepatuhan: jumlah per penilai tanpa siapa yang dinilai; potongan, ketetapan HRD, dan yang belum masuk Skor 360°', async () => {
    as(HRD);
    late.mockResolvedValue({ deadline: '2026-01-01T00:00:00Z', byAssessor: new Map([
      ['e2', { late: [{ targetId: 'e3', firstSubmittedAt: '2026-01-02T00:00:00Z', kind: 'wajib' }, { targetId: 'e5', firstSubmittedAt: null, kind: 'ajuan' }], waived: false, waiveReason: null, override: null, auto: 3, penalty: 3 }],
      ['e3', { late: [{ targetId: 'e2', firstSubmittedAt: null, kind: 'wajib' }], waived: true, waiveReason: 'sakit', override: 0, auto: 3, penalty: 0 }],
    ]) });
    pendingLate = [{ employeeId: 'e2' }];
    const a = await answer('kepatuhan_penilaian');
    expect(a.deadline_sudah_lewat).toBe(true);
    expect(a.ringkasan).toEqual({ penilai_kena_potongan: 1, penilai_terlambat_kirim: 1, penilai_belum_kirim_lewat_deadline: 2, ditetapkan_hrd: 1, potongan_belum_masuk_skor_360: 1 });
    expect(a.penilai[0]).toEqual({ nama: 'Budi Santoso', divisi: 'Produksi', peran: 'Pegawai', terlambat_kirim: 1, belum_kirim_lewat_deadline: 1, potongan_berlaku: 3, belum_masuk_skor_360: true });
    expect(a.penilai[1]).toMatchObject({ nama: 'Cia Lestari', potongan_berlaku: 0, ditetapkan_hrd: 'dikecualikan' });
    const text = JSON.stringify(a);
    expect(text).not.toContain('sakit');
    expect(text).not.toContain('Eko Luar');
    expect(queries.filter((q) => q.op !== 'select' && q.table !== 'mcp_usage')).toEqual([]);
  });

  it('pemeriksaan data: tanpa atasan, pemimpin tanpa manager, atasan nonaktif, koordinator beda divisi, tanpa penilai', async () => {
    as(HRD);
    tables.employees.push({ ...base, id: 'k1', emp_code: 'K-1', name: 'Kiki Koordinator', dept: 'Gudang', is_coordinator: true },
      { ...base, id: 'x9', emp_code: 'X-9', name: 'Xena Keluar', role: 'spv', is_active: false });
    tables.spv_team_members.push({ spv_id: 'x9', employee_id: 'k1' });
    const a = await answer('periksa_data_pegawai');
    expect(a.tanpa_atasan.daftar.map((p: { nama: string }) => p.nama)).toEqual(['Eko Luar']);
    expect(a.pemimpin_tim_tanpa_manager.daftar.map((p: { nama: string }) => p.nama)).toEqual(['Sari Supervisor']);
    expect(a.supervisor_nonaktif_tanpa_manager.daftar.map((p: { nama: string }) => p.nama)).toEqual(['Kiki Koordinator']);
    expect(a.atasan_nonaktif_masih_punya_anggota.daftar).toEqual([{ nama: 'Xena Keluar', divisi: 'Produksi', peran: 'Supervisor', anggota_aktif: 1 }]);
    expect(a.anggota_koordinator_beda_divisi.daftar).toEqual([{ nama: 'Dedi Koordinasi', divisi: 'Produksi', koordinator: 'Kiki Koordinator', divisi_koordinator: 'Gudang' }]);
    expect(a.pemetaan_periode_aktif.tanpa_penilai.daftar.map((p: { nama: string }) => p.nama)).toEqual(['Dedi Koordinasi', 'Kiki Koordinator']);
    expect(queries.filter((q) => q.op !== 'select' && q.table !== 'mcp_usage')).toEqual([]);
  });

  it('SPV tanpa izin HRD tidak mendapat alat HRD Admin', async () => {
    const names = await toolNames();
    for (const t of ['kepatuhan_penilaian', 'periksa_data_pegawai', 'status_laporan_perusahaan']) expect(names).not.toContain(t);
  });
});

describe('aturan tertulis', () => {
  it('petunjuk server: hanya membaca & memberi saran; persetujuan/KPI/tindak lanjut di website', () => {
    const src = readFileSync('lib/mcp/lead-data.ts', 'utf8');
    expect(src).not.toMatch(/\.(insert|upsert|update|delete)\(/);
    expect(src).not.toContain('reporter_ref');
  });
});
