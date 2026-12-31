import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** Koneksi Claude per peran: SPV/koordinator hanya timnya, HRD sesuai bagiannya, dan usulan yang tak menyentuh laporan. */
const auth = { getClaims: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));

type Query = { table: string; op: string; payload?: unknown; filters: [string, unknown][]; tests: ((r: Record<string, unknown>) => boolean)[] };
let tables: Record<string, Record<string, unknown>[]>;
const queries: Query[] = [];
/** Service role tiruan: eq, neq, dan in benar-benar menyaring kolom yang ada di baris. */
function from(table: string) {
  const q: Query = { table, op: 'select', filters: [], tests: [] };
  queries.push(q);
  const rows = () => (tables[table] ?? []).filter((r) => q.tests.every((t) => t(r)));
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'order', 'limit', 'lt', 'gte', 'not', 'range', 'or']) b[m] = () => b;
  b.eq = (c: string, v: unknown) => { q.filters.push([c, v]); q.tests.push((r) => !(c in r) || r[c] === v); return b; };
  b.neq = (c: string, v: unknown) => { q.tests.push((r) => r[c] !== v); return b; };
  b.in = (c: string, v: unknown[]) => { q.tests.push((r) => !(c in r) || v.includes(r[c])); return b; };
  for (const m of ['insert', 'upsert', 'update', 'delete']) b[m] = (payload?: unknown) => { q.op = m; q.payload = payload; return b; };
  b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
  b.then = (f: (r: unknown) => unknown, g: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(f, g);
  return b;
}
const sessionUser = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({ from }),
  createClient: async () => ({ auth: { getUser: sessionUser }, from }),
}));
const loadReport = vi.fn(), teamLoader = vi.fn();
vi.mock('@/lib/report', async (orig) => ({
  ...(await orig<object>()), loadReport: (...a: unknown[]) => loadReport(...a),
  loadTeamReportForSpv: (...a: unknown[]) => teamLoader('spv', ...a), loadTeamReportForHrdSpv: (...a: unknown[]) => teamLoader('hrd', ...a),
  loadTeamReportForCoordinator: (...a: unknown[]) => teamLoader('koordinator', ...a),
}));
const logAuditAsService = vi.fn();
vi.mock('@/lib/audit/log', () => ({ logAuditAsService: (...a: unknown[]) => logAuditAsService(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { POST } from '@/app/api/mcp/route';
import { findPerson } from '@/lib/mcp/team-data';
import { maskName } from '@/lib/ai/summary-prompt';
import { isPublicPath } from '@/lib/supabase/middleware';
import { dropProposalKeys } from '@/lib/summary-proposals';

const ENV = { MCP_ENABLED: 'true', MCP_CLIENT_IDS: 'claude-1', MCP_HRD_CLIENT_IDS: 'claude-hrd', NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', VERCEL_ENV: 'preview' };
const HRD = { id: 'u1', emp_code: 'H-1', name: 'Nama HRD', nickname: null, dept: 'HRD-GA', role: 'hrd', is_active: true, is_external: false, is_hrd_admin: true, hrd_sections: null as string[] | null };
const BUDI = { ...HRD, id: 'e2', emp_code: 'P-2', name: 'Budi Santoso', nickname: 'Bud', dept: 'Produksi', role: 'employee', is_hrd_admin: false };
const REPORT = {
  emp: { id: 'e2', name: BUDI.name, dept: BUDI.dept }, status: 'draft', finalScore: 80, kpiAvg: 80, s360: 80, latePenalty360: 0,
  aspects: [{ name: 'Integritas', score: 80, self: 90 }], aspectSummaries: {}, qualSummaries: {}, pdfNotes: {}, qualQuestions: ['Kekuatan?'],
  byAspect: [{ name: 'Integritas', indicators: [{ num: 1, text: 'Jujur', ratings: [4], entries: [{ rating: 4, comment: 'Budi menjadi contoh, bud sangat jujur' }] }] }],
  essays: [{ question: 'Kekuatan?', answers: ['Teliti'] }], assessors: [{ assessorName: 'NAMA-PENILAI' }],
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
const writes = (table: string) => queries.filter((q) => q.table === table && q.op !== 'select');

beforeEach(() => {
  vi.clearAllMocks();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-1' } } });
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  sessionUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  queries.length = 0;
  tables = {
    employees: [HRD, BUDI],
    mcp_access: [{ employee_id: 'u1', can_write: false }],
    periods: [{ id: 'p4', label: 'Q4 2026', has_360: true, status: 'active', start_date: '2026-10-01', assessment_deadline: null }],
    assessments: [{ assessor_id: 'u1', target_id: 'e2', status: 'submitted' }, { assessor_id: 'e2', target_id: 'e2', status: 'submitted' }, { assessor_id: 'e2', target_id: 'u1', status: 'invalidated' }],
    mappings: [{ assessor_id: 'u1', target_id: 'e2' }, { assessor_id: 'e2', target_id: 'e2' }, { assessor_id: 'e2', target_id: 'u1' }],
    culture_aspects: [{ name: 'Integritas' }], qualitative_questions: [{ text: 'Kekuatan?' }], final_reports: [], summary_proposals: [], summary_rules: [{ id: 1, rules_doc: '## Umum\nANONIMITAS dijaga.\n## aspek\nTUGAS ASPEK', version: 3, updated_by_name: null, updated_at: null }], 
  };
  loadReport.mockResolvedValue(REPORT);
});
afterEach(() => vi.unstubAllEnvs());

const SPV = { ...HRD, role: 'spv', is_hrd_admin: false, dept: 'Produksi' };
const CIA = { ...BUDI, id: 'e3', emp_code: 'P-3', name: 'Cia Lestari', nickname: null, dept: 'Gudang' };
const as = (o: object) => { tables.employees = [{ ...HRD, ...o }, BUDI, CIA]; };
const PERSONAL = ['akun_tersambung', 'daftar_kuartal', 'hasil_kuartal', 'bandingkan_kuartal', 'rencana_pengembangan', 'link_pdf', 'tugas_saya'];
const TEAM = ['dashboard_tim', 'tren_tim', 'laporan_pegawai', 'rencana_pegawai'];
const SUMMARY = ['daftar_belum_diringkas', 'aturan_ringkasan', 'bahan_ringkasan'];
/** Alat pemimpin (baca + saran saja, pemilik 2026-12-29): persetujuan & kemajuan penilaian tim, lalu laporan pelanggaran. */
const LEAD = ['persetujuan_laporan', 'kemajuan_penilaian_tim', 'laporan_pelanggaran'];

describe('satu konektor, alat mengikuti hak akses website', () => {
  it('daftar alat per peran', async () => {
    const cases: [string, object, string[]][] = [
      ['pegawai', { role: 'employee', is_hrd_admin: false }, []],
      ['direksi', { role: 'direksi', is_hrd_admin: false }, [...LEAD, 'status_laporan_perusahaan', ...TEAM, 'dashboard_organisasi']],
      ['spv', SPV, [...LEAD, ...TEAM]],
      ['koordinator', { role: 'employee', is_hrd_admin: false, is_coordinator: true }, [...LEAD, ...TEAM]],
      ['hrd penuh', {}, [...LEAD, 'status_laporan_perusahaan', ...TEAM, 'dashboard_organisasi', 'progress_360', 'kepatuhan_penilaian', 'periksa_data_pegawai', ...SUMMARY]],
      ['hrd terbatas', { hrd_sections: ['progress'] }, [...LEAD, ...TEAM, 'progress_360']],
      ['pegawai berizin HRD', { role: 'employee', hrd_sections: ['laporan'] }, ['status_laporan_perusahaan', 'laporan_pegawai', ...SUMMARY]],
      ['pegawai berizin HRD bagian Pegawai', { role: 'employee', hrd_sections: ['pegawai'] }, ['periksa_data_pegawai']],
      ['pegawai berizin HRD bagian Kepatuhan', { role: 'employee', hrd_sections: ['kepatuhan'] }, ['kepatuhan_penilaian']],
      ['pegawai berizin HRD tanpa bagian yang ada alatnya', { role: 'employee', hrd_sections: ['ekspor'] }, []],
    ];
    for (const [name, o, extra] of cases) {
      as(o);
      expect(await toolNames(), name).toEqual([...PERSONAL, ...extra]);
    }
  });
  it('izin Tulis membuka usulan ringkasan hanya bagi HRD bagian Laporan; alat yang tak terdaftar tak bisa dipanggil', async () => {
    tables.mcp_access = [{ employee_id: 'u1', can_write: true }];
    expect(await toolNames()).toEqual(expect.arrayContaining(['simpan_usulan_rencana', 'simpan_usulan_ringkasan']));
    as(SPV);
    expect(await toolNames()).not.toContain('simpan_usulan_ringkasan');
    for (const t of ['simpan_usulan_ringkasan', 'dashboard_organisasi', 'progress_360', 'bahan_ringkasan']) {
      expect((await runTool(t, { kode: 'P-2', jenis: 'aspek', usulan: [{ kunci: 'Integritas', ringkasan: 'x' }] }))?.isError ?? true, t).toBe(true);
    }
    expect(writes('summary_proposals')).toEqual([]);
  });
  it('SPV nonaktif langsung ditolak; client konektor lama tidak berlaku', async () => {
    as({ ...SPV, is_active: false });
    expect((await call('tools/list')).status).toBe(403);
    as(SPV);
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-hrd' } } });
    expect((await call('tools/list')).status).toBe(401);
    expect(isPublicPath('/api/mcp/hrd')).toBe(false);
  });
});

describe('laporan pegawai lain', () => {
  const run = (pegawai: string, o: object = {}) => runTool('laporan_pegawai', { pegawai, ...o });
  it('SPV: hanya sedivisi, lewat loader tim yang memeriksa rilis; orang luar tak terbedakan dari yang tidak ada', async () => {
    as(SPV);
    const luar = await run('Cia Lestari'), kosong = await run('Tidak Ada');
    expect(luar).toMatchObject({ isError: true });
    expect(luar.content[0].text).toBe(kosong.content[0].text);
    expect(teamLoader).not.toHaveBeenCalled();
    teamLoader.mockResolvedValue(null);
    expect((await run('budi')).content[0].text).toContain('belum dirilis HRD');
    teamLoader.mockResolvedValue({ ...REPORT, status: 'in_review', assessors: [], pdfNotes: { Kesimpulan: 'CATATAN-PDF' } });
    const text = (await run('budi')).content[0].text;
    expect(teamLoader).toHaveBeenLastCalledWith('spv', 'u1', 'e2', expect.objectContaining({ id: 'p4' }));
    // Komentar mentah lewat Claude hanya untuk HRD bagian Laporan (keputusan pemilik 2026-12-22).
    expect(text).not.toContain('sangat jujur');
    expect(text).toContain('tidak dibuka lewat koneksi Claude');
    expect(text).not.toContain('CATATAN-PDF');
    expect(loadReport).not.toHaveBeenCalled();
  });
  it('koordinator: hanya pegawai yang dinaunginya', async () => {
    as({ role: 'employee', is_hrd_admin: false, is_coordinator: true, dept: 'Produksi' });
    tables.coordinator_team_members = [{ coordinator_id: 'u1', employee_id: 'e3' }, { coordinator_id: 'lain', employee_id: 'e2' }];
    teamLoader.mockResolvedValue({ ...REPORT, assessors: [] });
    expect((await run('Budi')).isError).toBe(true);
    expect((await run('Cia')).isError).toBeUndefined();
    expect(teamLoader).toHaveBeenCalledWith('koordinator', 'u1', 'e3', expect.anything());
  });
  it('HRD: semua divisi, kuartal lama, dan draf; nama penilai tak pernah ikut', async () => {
    as({});
    tables.periods.push({ id: 'p1', label: 'Q1 2026', has_360: true, status: 'locked', start_date: '2026-01-01' });
    const text = (await run('P-3', { kuartal: 'Q1 2026' })).content[0].text;
    expect(loadReport).toHaveBeenCalledWith(expect.anything(), 'e3', expect.objectContaining({ id: 'p1' }));
    expect(text).toContain('sangat jujur');
    expect(text).not.toContain('NAMA-PENILAI');
    expect((await run('P-3', { kuartal: 'Q3 2020' })).content[0].text).toContain('Periode tidak ditemukan');
  });
  it('nama yang cocok dengan beberapa orang diminta diperjelas', () => {
    const list = [BUDI, { ...BUDI, id: 'e4', emp_code: 'P-4', name: 'Budi Hartono' }] as Parameters<typeof findPerson>[0];
    expect(() => findPerson(list, 'budi')).toThrow('Ada 2 pegawai');
    expect(findPerson(list, 'budi har').id).toBe('e4');
    expect(findPerson(list, 'p-2').id).toBe('e2');
    for (const t of ['udi', '', ' ']) expect(() => findPerson(list, t), t).toThrow('tidak ditemukan');
  });
});

describe('dashboard', () => {
  beforeEach(() => {
    tables.period_months = [{ period_id: 'p4', ym: '2026-10' }];
    tables.kpi_scores = [{ employee_id: 'e2', ym: '2026-10', score: 90 }, { employee_id: 'e3', ym: '2026-10', score: 70 }];
    tables.result_360 = [{ employee_id: 'e2', period_id: 'p4', score: 80 }, { employee_id: 'e3', period_id: 'p4', score: 60 }];
  });
  it('SPV: hanya timnya dan dirinya, dibanding rerata perusahaan', async () => {
    as(SPV);
    tables.spv_team_members = [{ spv_id: 'u1', employee_id: 'e2' }, { spv_id: 'lain', employee_id: 'e3' }];
    const d = await answer('dashboard_tim');
    expect(d.pegawai.map((p: { nama: string }) => p.nama)).toEqual(['Budi Santoso', 'Nama HRD']);
    expect(d.pegawai[0]).toMatchObject({ kpi: 90, skor_360: 80, status_laporan: 'Belum ada laporan' });
    expect(d.rerata).toMatchObject({ kpi_tim: 90, kpi_perusahaan: 80 });
    const t = await answer('tren_tim');
    expect(t.rerata_tim).toMatchObject([{ kuartal: 'Q4 2026', kpi: 90, skor_360: 80 }]);
    expect(JSON.stringify([d, t])).not.toContain('Cia');
  });
  it('HRD: seluruh perusahaan atau satu divisi; divisi salah ditolak', async () => {
    as({});
    const d = await answer('dashboard_organisasi');
    expect(d.per_divisi).toMatchObject([{ divisi: 'Gudang', kpi: 70 }, { divisi: 'Produksi', kpi: 90 }]);
    expect((await answer('dashboard_organisasi', { divisi: 'gudang' })).rerata).toMatchObject({ pegawai_dinilai: 1, kpi: 70 });
    expect((await runTool('dashboard_organisasi', { divisi: 'X' })).content[0].text).toContain('Yang tersedia');
    tables.kpi_scores = []; tables.result_360 = [];
    expect((await answer('dashboard_organisasi')).catatan).toContain('Belum ada KPI');
  });
});

describe('alat baca', () => {
  it('progress per divisi; penilaian yang dibatalkan tidak dihitung', async () => {
    const r = await answer('progress_360');
    expect(r.total).toEqual({ penilaian_wajib: 2, selesai: 2 });
    expect(r.per_divisi).toHaveLength(2);
    tables.assessments = [];
    expect((await answer('progress_360')).per_divisi.find((x: { divisi: string }) => x.divisi === 'Produksi').penilai_belum_lengkap).toEqual([{ nama: 'Budi Santoso', sisa: 2 }]);
  });
  it('daftar: hanya yang ada penilaian orang lain, belum Final, dan belum lengkap', async () => {
    const r = await answer('daftar_belum_diringkas');
    expect(r.laporan).toEqual([expect.objectContaining({ kode: 'P-2', penilaian_masuk: 1, belum_diisi: { aspek: 1, pertanyaan: 1, kesimpulan: 1 }, link: 'https://app.test/laporan/e2' })]);
    tables.final_reports = [{ employee_id: 'e2', status: 'finalized', content: {} }];
    expect((await answer('daftar_belum_diringkas')).jumlah).toBe(0);
    tables.final_reports = [{ employee_id: 'e2', status: 'draft', content: { aspectSummaries: { Integritas: 'x' }, qualSummaries: { 'Kekuatan?': 'x' }, pdfNotes: { Kesimpulan: 'x' } } }];
    expect(await answer('daftar_belum_diringkas')).toMatchObject({ jumlah: 0, catatan: expect.stringContaining('ringkasannya lengkap') });
    tables.assessments = [];
    expect((await answer('daftar_belum_diringkas')).catatan).toContain('Belum ada penilaian 360°');
  });
  it('bahan: anonim, nama pegawai disamarkan, tanpa nama penilai', async () => {
    for (const jenis of ['aspek', 'pertanyaan', 'kesimpulan']) {
      const text = (await runTool('bahan_ringkasan', { kode: 'P-2', jenis })).content[0].text;
      expect(text, jenis).toContain('[pegawai] menjadi contoh, [pegawai] sangat jujur');
      expect(text, jenis).not.toMatch(/Budi|NAMA-PENILAI/);
    }
    expect(await answer('bahan_ringkasan', { kode: 'P-2', jenis: 'aspek' })).toMatchObject({ kunci: ['Integritas'], aturan_penulisan: '## Umum\nANONIMITAS dijaga.\n## aspek\nTUGAS ASPEK', versi_aturan: 3, cara_memakai_aturan: expect.stringContaining('"aspek"') });
    expect((await answer('bahan_ringkasan', { kode: 'P-2', jenis: 'kesimpulan' })).cara_memakai_aturan).toContain('"kesimpulan"');
  });
  it('aturan_ringkasan: isi aturan bisa dibaca kapan saja (tanpa menunggu penilaian); kosong = belum terisi + link', async () => {
    tables.assessments = [];
    expect(await answer('aturan_ringkasan')).toMatchObject({ terisi: true, versi_aturan: 3, aturan_penulisan: '## Umum\nANONIMITAS dijaga.\n## aspek\nTUGAS ASPEK', link: 'https://app.test/admin/aturan-ringkasan' });
    tables.summary_rules = [];
    expect(await answer('aturan_ringkasan')).toMatchObject({ terisi: false, link: 'https://app.test/admin/aturan-ringkasan' });
    expect(writes('summary_rules')).toEqual([]);
  });
  it('aturan penulisan diatur HRD di website: belum diisi = ditolak dengan link, tanpa aturan cadangan', async () => {
    for (const rows of [[], [{ id: 1, rules_doc: '  ', version: 1 }]]) {
      tables.summary_rules = rows;
      const r = await runTool('bahan_ringkasan', { kode: 'P-2', jenis: 'aspek' });
      expect(r.content[0].text).toContain('https://app.test/admin/aturan-ringkasan');
      expect(r.content[0].text).not.toContain('ANONIMITAS');
    }
    expect(loadReport).not.toHaveBeenCalled();
  });
  it('wajib belum masuk → ditolak; hanya opsional belum masuk → perlu konfirmasi (lanjut_tanpa_opsional) untuk bahan & simpan', async () => {
    tables.mcp_access = [{ employee_id: 'u1', can_write: true }];
    // Opsional dari e3 dan wajib dari x9 belum dikirim; diri sendiri (draf) dan yang dibatalkan (y9) tidak dihitung.
    tables.mappings = [...tables.mappings, { assessor_id: 'e3', target_id: 'e2', mandatory: false, is_adhoc: false },
      { assessor_id: 'x9', target_id: 'e2', mandatory: true, is_adhoc: false }, { assessor_id: 'y9', target_id: 'e2', mandatory: true, is_adhoc: false }];
    tables.assessments = [{ assessor_id: 'u1', target_id: 'e2', status: 'submitted' }, { assessor_id: 'e2', target_id: 'e2', status: 'draft' },
      { assessor_id: 'y9', target_id: 'e2', status: 'invalidated' }, { assessor_id: 'e3', target_id: 'e2', status: 'draft' }];
    const save = (o: object = {}) => runTool('simpan_usulan_ringkasan', { kode: 'P-2', jenis: 'aspek', versi_aturan: 3, usulan: [{ kunci: 'Integritas', ringkasan: 'Bagus' }], ...o });
    const bahan = (o: object = {}) => runTool('bahan_ringkasan', { kode: 'P-2', jenis: 'aspek', ...o });

    // Wajib belum masuk: ditolak walau pengguna setuju lanjut.
    const r = await bahan({ lanjut_tanpa_opsional: true });
    expect(r.content[0].text).toContain('masih ada 1 penilaian wajib');
    expect(r.content[0].text).not.toMatch(/Cia|e3|x9/);
    expect((await save({ lanjut_tanpa_opsional: true })).content[0].text).toContain('Belum bisa diringkas');
    expect(loadReport).not.toHaveBeenCalled();
    expect((await answer('daftar_belum_diringkas')).laporan[0]).toMatchObject({ siap_diringkas: false, penilaian_wajib_belum_masuk: 1, penilaian_opsional_belum_masuk: 1 });

    // Wajib lengkap, opsional belum: minta konfirmasi dulu.
    tables.assessments.push({ assessor_id: 'x9', target_id: 'e2', status: 'submitted' });
    expect((await bahan()).content[0].text).toContain('Perlu konfirmasi');
    expect(loadReport).not.toHaveBeenCalled();
    expect((await save()).content[0].text).toContain('lanjut_tanpa_opsional = true');
    expect(writes('summary_proposals')).toEqual([]);
    const d = await answer('daftar_belum_diringkas');
    expect(d).toMatchObject({ siap_diringkas: 1, catatan_opsional: expect.any(String) });
    expect(d.laporan[0]).toMatchObject({ siap_diringkas: true, penilaian_wajib_belum_masuk: 0, penilaian_opsional_belum_masuk: 1 });

    // Setelah pengguna setuju.
    expect(JSON.parse((await bahan({ lanjut_tanpa_opsional: true })).content[0].text)).toMatchObject({ versi_aturan: 3, penilaian_opsional_belum_masuk: 1 });
    expect(JSON.parse((await save({ lanjut_tanpa_opsional: true })).content[0].text)).toMatchObject({ versi_aturan: 3 });
    expect(writes('summary_proposals')).not.toEqual([]);
    expect(logAuditAsService.mock.calls.at(-1)?.[0]).toMatchObject({ meta: { optional_pending: 1 } });

    // Semua masuk: tanpa konfirmasi.
    tables.assessments[3].status = 'submitted';
    expect(JSON.parse((await bahan()).content[0].text)).not.toHaveProperty('penilaian_opsional_belum_masuk');
  });
  it('ditolak: Final, kode tak dikenal, periode tanpa 360°', async () => {
    const run = (kode = 'P-2') => runTool('bahan_ringkasan', { kode, jenis: 'aspek' });
    expect((await run('X')).content[0].text).toContain('tidak ditemukan');
    tables.final_reports = [{ employee_id: 'e2', status: 'finalized' }];
    expect((await run()).content[0].text).toContain('sudah Final');
    tables.periods = [{ id: 'p', label: 'Q', has_360: false, status: 'active' }];
    expect((await run()).isError).toBe(true);
    expect(loadReport).not.toHaveBeenCalled();
  });
});

describe('usulan ringkasan', () => {
  beforeEach(() => { tables.mcp_access = [{ employee_id: 'u1', can_write: true }]; });
  const save = (o: object = {}) => runTool('simpan_usulan_ringkasan', { kode: 'P-2', jenis: 'aspek', versi_aturan: 3, usulan: [{ kunci: 'Integritas', ringkasan: 'Bagus' }], ...o });
  it('disimpan terpisah, laporan tidak tersentuh, log tanpa isi', async () => {
    expect(JSON.parse((await save()).content[0].text)).toMatchObject({ usulan_tersimpan: ['Integritas'], status: 'Usulan, belum masuk laporan' });
    expect(writes('summary_proposals')).toMatchObject([{ op: 'upsert', payload: { employee_id: 'e2', period_id: 'p4', kind: 'aspect', items: { Integritas: 'Bagus' }, created_by: 'u1' } }]);
    expect(writes('final_reports')).toEqual([]);
    expect(JSON.stringify(logAuditAsService.mock.calls)).not.toContain('Bagus');
  });
  it('ditolak: kunci tak dikenal, terlalu panjang, laporan Final', async () => {
    expect((await save({ usulan: [{ kunci: 'Lain', ringkasan: 'x' }] })).content[0].text).toContain('Kunci tidak dikenal');
    expect((await save({ usulan: [{ kunci: 'Integritas', ringkasan: 'x'.repeat(2001) }] })).isError).toBe(true);
    tables.final_reports = [{ employee_id: 'e2', status: 'finalized' }];
    expect((await save()).isError).toBe(true);
    expect(writes('summary_proposals')).toEqual([]);
  });
  it('pagar aturan: tanpa versi_aturan, versi lama, atau aturan kosong → ditolak tanpa menyimpan; versi tercatat di log', async () => {
    const r1 = await runTool('simpan_usulan_ringkasan', { kode: 'P-2', jenis: 'aspek', usulan: [{ kunci: 'Integritas', ringkasan: 'Bagus' }] });
    expect(r1.isError).toBe(true);
    expect((await save({ versi_aturan: 2 })).content[0].text).toContain('versi 3. Panggil bahan_ringkasan lagi');
    tables.summary_rules = [];
    expect((await save()).content[0].text).toContain('https://app.test/admin/aturan-ringkasan');
    expect(writes('summary_proposals')).toEqual([]);
    tables.summary_rules = [{ id: 1, rules_doc: '## Umum\nANONIMITAS dijaga.', version: 3 }];
    expect(JSON.parse((await save()).content[0].text)).toMatchObject({ versi_aturan: 3 });
    expect(logAuditAsService.mock.calls.at(-1)?.[0]).toMatchObject({ meta: { rules_version: 3 } });
  });
  it('kunci yang sudah ditinjau dibuang, sisanya tetap', async () => {
    tables.summary_proposals = [{ employee_id: 'e2', period_id: 'p4', kind: 'aspect', items: { A: '1', B: '2' }, created_by: null, updated_at: 'x' }];
    const key = { employeeId: 'e2', periodId: 'p4', kind: 'aspect' as const };
    await dropProposalKeys({ from } as never, key, ['A']);
    await dropProposalKeys({ from } as never, key, ['A', 'B']);
    expect(writes('summary_proposals')).toMatchObject([{ op: 'update', payload: { items: { B: '2' } } }, { op: 'delete' }]);
  });
});

it('samaran nama hanya untuk kata utuh', () => {
  expect(maskName('Adi menjadi teladan. ADI, adi!', 'Adi Putra')).toBe('[pegawai] menjadi teladan. [pegawai], [pegawai]!');
});
