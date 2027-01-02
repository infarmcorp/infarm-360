import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Pengaman koneksi Claude sebelum production (audit MCP Tahap 3, 2026-12-22): saklar darurat, batas permintaan, kiriman
 * bertumpuk & ukuran, batas waktu, catatan pegawai yang dibuka, komentar mentah hanya HRD bagian Laporan, usulan ringkasan
 * dengan kode persis, usulan rencana yang baru berlaku setelah pemiliknya menekan Pakai Usulan.
 */
const auth = { getClaims: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));

type Query = { table: string; op: string; payload?: unknown; head: boolean; tests: ((r: Record<string, unknown>) => boolean)[] };
let tables: Record<string, Record<string, unknown>[]>;
let failing: Map<string, { message: string; code: string }>;
const queries: Query[] = [];
const MISSING = { message: 'relation "x" does not exist', code: '42P01' };
const BROKEN = { message: 'rusak', code: 'XX000' };
/** Service role tiruan: eq/in/gte menyaring baris, `count` dihitung; tabel di `failing` menjawab galatnya. */
function from(table: string) {
  const q: Query = { table, op: 'select', head: false, tests: [] };
  queries.push(q);
  const res = () => {
    const err = failing.get(table);
    if (err) return { data: null, error: err, count: null };
    const rows = (tables[table] ?? []).filter((r) => q.tests.every((t) => t(r)));
    return { data: q.head ? null : rows, error: null, count: rows.length };
  };
  const b: Record<string, unknown> = {};
  for (const m of ['order', 'limit', 'lt', 'not', 'range', 'or', 'is']) b[m] = () => b;
  b.select = (_c?: string, o?: { head?: boolean }) => { q.head = !!o?.head; return b; };
  b.eq = (c: string, v: unknown) => { q.tests.push((r) => !(c in r) || r[c] === v); return b; };
  b.neq = (c: string, v: unknown) => { q.tests.push((r) => r[c] !== v); return b; };
  b.in = (c: string, v: unknown[]) => { q.tests.push((r) => !(c in r) || v.includes(r[c])); return b; };
  b.gte = (c: string, v: string) => { q.tests.push((r) => String(r[c]) >= v); return b; };
  for (const m of ['insert', 'upsert', 'update', 'delete']) b[m] = (payload?: unknown) => { q.op = m; q.payload = payload; return b; };
  b.maybeSingle = async () => { const r = res(); return r.error ? r : { data: r.data?.[0] ?? null, error: null }; };
  b.single = b.maybeSingle;
  b.then = (f: (r: unknown) => unknown, g: (e: unknown) => unknown) =>
    Promise.resolve(q.op === 'select' ? res() : { data: null, error: failing.get(table) ?? null }).then(f, g);
  return b;
}
const rpc = vi.fn();
const sessionUser = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({ from, rpc }),
  createClient: async () => ({ auth: { getUser: sessionUser }, from }),
}));
let hrdMode = 'spv';
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (k: string) => (k === 'hrd_mode' ? { value: hrdMode } : undefined) }) }));
const loadReport = vi.fn(), teamLoader = vi.fn();
vi.mock('@/lib/report', async (orig) => ({
  ...(await orig<object>()), loadReport: (...a: unknown[]) => loadReport(...a),
  loadTeamReportForSpv: (...a: unknown[]) => teamLoader('spv', ...a), loadTeamReportForHrdSpv: (...a: unknown[]) => teamLoader('hrd', ...a),
  loadTeamReportForCoordinator: (...a: unknown[]) => teamLoader('koordinator', ...a),
}));
const savePlanDraft = vi.fn();
vi.mock('@/lib/dev-plan-write', async (orig) => ({ ...(await orig<object>()), savePlanDraft: (...a: unknown[]) => savePlanDraft(...a) }));
const logAuditAsService = vi.fn(), logHrdAction = vi.fn();
vi.mock('@/lib/audit/log', async (orig) => ({
  ...(await orig<object>()),
  logAuditAsService: (...a: unknown[]) => logAuditAsService(...a), logHrdAction: (...a: unknown[]) => logHrdAction(...a),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { POST } from '@/app/api/mcp/route';
import { answerFor, McpUserError } from '@/lib/mcp/answer';
import { logMcpUsage } from '@/lib/mcp/access';
import { MCP_CALLS_PER_MINUTE, MCP_MAX_BODY, withTimeout } from '@/lib/mcp/guard';
import { RAW_HRD_ONLY } from '@/lib/mcp/team-data';
import { loadPlanProposal } from '@/lib/plan-proposals';
import { applyPlanProposal, discardPlanProposal } from '@/app/(app)/pengembangan/actions';
import { setClaudeSwitch } from '@/app/(app)/admin/akses/claude-actions';
import { ACCESS_AUDIT_ACTIONS } from '@/lib/audit/log';
import { PAGE_SIZE, pageOf, QUARTER_RULE, withQuarterNote } from '@/lib/mcp/paging';
import { toolErrorText } from '@/lib/mcp/messages';

const ENV = { MCP_ENABLED: 'true', MCP_CLIENT_IDS: 'claude-1', NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', VERCEL_ENV: 'preview' };
const PERIOD = '22222222-2222-4222-8222-222222222222';
const ME = { id: 'u1', emp_code: 'H-1', name: 'Dewi Anggraini', nickname: null, dept: 'Produksi', role: 'spv', is_active: true, is_external: false, is_hrd_admin: false, is_coordinator: false, hrd_sections: null as string[] | null };
const BUDI = { ...ME, id: 'e2', emp_code: 'P-2', name: 'Budi Santoso', nickname: 'Bud', role: 'employee' };
const HRD = { role: 'hrd', is_hrd_admin: true, hrd_sections: null };
const REPORT = {
  emp: { id: 'e2', name: BUDI.name, dept: BUDI.dept }, status: 'finalized', finalScore: 80, kpiAvg: 80, s360: 80, latePenalty360: 0,
  aspects: [{ name: 'Integritas', score: 80, self: 90 }], aspectSummaries: { Integritas: 'Ringkasan HRD' }, qualSummaries: {}, pdfNotes: {}, qualQuestions: ['Kekuatan?'],
  byAspect: [{ name: 'Integritas', indicators: [{ num: 1, text: 'Jujur', ratings: [4], entries: [{ rating: 4, comment: 'KOMENTAR-MENTAH' }] }] }],
  essays: [{ question: 'Kekuatan?', answers: ['ESAI-MENTAH'] }], assessors: [{ assessorName: 'NAMA-PENILAI' }],
};
const ITEM = { area: 'Ketelitian', target: '100%', actions: 'Daftar cek', due_text: 'Maret 2027', companion: 'Atasan', success_indicator: 'Tanpa ralat' };

const post = (body: string) => POST(new Request('https://app.test/api/mcp', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer tok' }, body,
}));
const call = (method: string, params: object = {}) => post(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
const runTool = async (name: string, args: object = {}) => (await (await call('tools/call', { name, arguments: args })).json()).result;
const as = (o: object) => { tables.employees = [{ ...ME, ...o }, BUDI]; };
const usage = () => queries.filter((q) => q.table === 'mcp_usage' && q.op === 'insert').map((q) => q.payload);
const writes = (table: string) => queries.filter((q) => q.table === table && q.op !== 'select');

beforeEach(() => {
  vi.clearAllMocks();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-1' } } });
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  sessionUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  hrdMode = 'spv';
  queries.length = 0;
  failing = new Map();
  tables = {
    employees: [ME, BUDI],
    mcp_access: [{ employee_id: 'u1', can_write: true }],
    mcp_settings: [{ id: 1, enabled: true }],
    mcp_usage: [],
    summary_rules: [{ id: 1, rules_doc: '## Umum\nAturan HRD.', version: 3, updated_by_name: null, updated_at: null }],
    periods: [{ id: 'p4', label: 'Q4 2026', has_360: true, status: 'active', start_date: '2026-10-01', assessment_deadline: null }],
    spv_team_members: [{ spv_id: 'u1', employee_id: 'e2' }],
    final_reports: [], summary_proposals: [], plan_proposals: [],
    culture_aspects: [{ name: 'Integritas' }], qualitative_questions: [{ text: 'Kekuatan?' }],
  };
  loadReport.mockResolvedValue(REPORT);
  teamLoader.mockResolvedValue({ ...REPORT, assessors: [] });
  savePlanDraft.mockResolvedValue({ ok: true });
});
afterEach(() => vi.unstubAllEnvs());

describe('saklar darurat (0071)', () => {
  it('dimatikan = semua panggilan ditolak sebelum alat mana pun berjalan', async () => {
    tables.mcp_settings = [{ id: 1, enabled: false }];
    const res = await call('tools/call', { name: 'laporan_pegawai', arguments: { pegawai: 'Budi' } });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('sedang dimatikan');
    expect(teamLoader).not.toHaveBeenCalled();
    expect(usage()).toEqual([]);
  });
  it('gagal membaca saklar = ditolak; tabel belum dibuat atau baris tidak ada = menyala', async () => {
    failing.set('mcp_settings', BROKEN);
    expect((await call('tools/list')).status).toBe(503);
    failing.set('mcp_settings', MISSING);
    expect((await call('tools/list')).status).toBe(200);
    failing.clear();
    tables.mcp_settings = [];
    expect((await call('tools/list')).status).toBe(200);
  });
  it('hanya Administrator Sistem yang bisa mengubahnya (0078), dan tercatat di Log Akses', async () => {
    as({ ...HRD, role: 'employee', hrd_sections: ['aplikasi'] });
    expect(await setClaudeSwitch(false)).toEqual({ ok: true });
    expect(writes('mcp_settings')).toMatchObject([{ op: 'upsert', payload: { id: 1, enabled: false, updated_by: 'u1' } }]);
    expect(logHrdAction.mock.calls[0][0]).toMatchObject({ action: 'access.claude_switch', summary: expect.stringContaining('Mematikan') });
    expect(ACCESS_AUDIT_ACTIONS).toContain('access.claude_switch');
    for (const o of [HRD, { role: 'spv' }, { role: 'direksi' }, { ...HRD, hrd_sections: ['laporan'] }]) {
      as(o);
      expect((await setClaudeSwitch(true)).ok, JSON.stringify(o)).toBe(false);
    }
    expect((await setClaudeSwitch('ya')).ok).toBe(false);
    expect(writes('mcp_settings')).toHaveLength(1);
  });
});

describe('batas permintaan, kiriman bertumpuk, ukuran, batas waktu (temuan 8)', () => {
  const recent = (n: number, who = 'u1') => Array.from({ length: n }, () => ({ employee_id: who, created_at: new Date().toISOString() }));
  it('lewat batas per menit = 429; pemakaian orang lain dan yang lebih dari semenit tidak dihitung', async () => {
    tables.mcp_usage = [...recent(MCP_CALLS_PER_MINUTE - 1), ...recent(50, 'lain'), { employee_id: 'u1', created_at: '2020-01-01T00:00:00Z' }];
    expect((await call('tools/list')).status).toBe(200);
    tables.mcp_usage.push(...recent(1));
    const res = await call('tools/call', { name: 'daftar_kuartal', arguments: {} });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(usage()).toEqual([]);
  });
  it('gagal menghitung = ditolak (gagal tertutup)', async () => {
    failing.set('mcp_usage', BROKEN);
    expect((await call('tools/list')).status).toBe(503);
  });
  it('kiriman bertumpuk, JSON rusak, dan kiriman terlalu besar ditolak', async () => {
    const one = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
    expect((await post(JSON.stringify([one, { ...one, id: 2 }]))).status).toBe(400);
    expect((await post('{rusak')).status).toBe(400);
    expect((await post(JSON.stringify({ ...one, params: { x: 'a'.repeat(MCP_MAX_BODY) } }))).status).toBe(413);
    expect((await post(JSON.stringify(one))).status).toBe(200);
  });
  it('alat yang terlalu lama dihentikan dengan pesan yang bisa dibaca, dan dicatat untuk developer', async () => {
    await expect(withTimeout(new Promise(() => {}), 5, () => new McpUserError('habis'))).rejects.toThrow('habis');
    await expect(withTimeout(Promise.resolve(1), 50, () => new Error('x'))).resolves.toBe(1);
    vi.useFakeTimers();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pending = answerFor('u1')('lambat', () => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(26_000);
    const r = await pending;
    vi.useRealTimers();
    expect(r).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('terlalu lama') }] });
    expect(err).toHaveBeenCalledWith('[mcp] alat melewati batas waktu', { tool: 'lambat' });
    err.mockRestore();
  });
});

describe('catatan pegawai yang dibuka (temuan 7)', () => {
  it('alat tim mencatat pegawai yang dibuka, juga bila gagal; alat pribadi tidak; tanpa isi', async () => {
    await runTool('laporan_pegawai', { pegawai: 'Budi' });
    teamLoader.mockResolvedValue(null);
    await runTool('laporan_pegawai', { pegawai: 'Budi' });
    await runTool('laporan_pegawai', { pegawai: 'Tidak Ada' });
    await runTool('daftar_kuartal');
    expect(usage()).toEqual([
      { employee_id: 'u1', tool: 'laporan_pegawai', ok: true, subject_id: 'e2' },
      { employee_id: 'u1', tool: 'laporan_pegawai', ok: false, subject_id: 'e2' },
      { employee_id: 'u1', tool: 'laporan_pegawai', ok: false },
      { employee_id: 'u1', tool: 'daftar_kuartal', ok: true },
    ]);
  });
  it('kolom belum ada (0071 belum dijalankan) = dicatat tanpa pegawai', async () => {
    failing.set('mcp_usage', { message: "Could not find the 'subject_id' column", code: 'PGRST204' });
    const ins: unknown[] = [];
    // Sisipan pertama gagal karena kolom; ulangan tanpa kolom berhasil.
    await logMcpUsage('u1', 'laporan_pegawai', true, 'e2');
    for (const q of queries.filter((x) => x.table === 'mcp_usage' && x.op === 'insert')) ins.push(q.payload);
    expect(ins).toEqual([{ employee_id: 'u1', tool: 'laporan_pegawai', ok: true, subject_id: 'e2' }, { employee_id: 'u1', tool: 'laporan_pegawai', ok: true }]);
  });
});

describe('komentar mentah lewat Claude hanya untuk HRD bagian Laporan (keputusan pemilik 2026-12-22)', () => {
  it('SPV, HRD posisi tanpa bagian Laporan, koordinator: skor & ringkasan HRD saja; HRD bagian Laporan: komentar anonim', async () => {
    tables.coordinator_team_members = [{ coordinator_id: 'u1', employee_id: 'e2' }];
    for (const o of [{}, { role: 'hrd', is_hrd_admin: true, hrd_sections: ['progress'] }, { role: 'employee', is_coordinator: true }]) {
      as(o);
      const text = (await runTool('laporan_pegawai', { pegawai: 'Budi' })).content[0].text;
      expect(text, JSON.stringify(o)).toContain('Ringkasan HRD');
      expect(text, JSON.stringify(o)).toContain(JSON.stringify(RAW_HRD_ONLY).slice(1, -1));
      expect(text, JSON.stringify(o)).not.toMatch(/KOMENTAR-MENTAH|ESAI-MENTAH|NAMA-PENILAI/);
      const desc = (await (await call('tools/list')).json()).result.tools.find((t: { name: string }) => t.name === 'laporan_pegawai').description;
      expect(desc).toContain('tanpa komentar asli');
    }
    as(HRD);
    const text = (await runTool('laporan_pegawai', { pegawai: 'Budi' })).content[0].text;
    expect(text).toContain('KOMENTAR-MENTAH');
    expect(text).not.toContain('NAMA-PENILAI');
  });
});

describe('usulan ringkasan: kode persis, nama di balasan, usulan HRD lain tidak tertimpa (temuan 16)', () => {
  const save = (o: object = {}) => runTool('simpan_usulan_ringkasan', { kode: 'P-2', jenis: 'aspek', versi_aturan: 3, usulan: [{ kunci: 'Integritas', ringkasan: 'Bagus' }], ...o });
  beforeEach(() => as(HRD));
  it('sebagian nama ditolak; kode persis disimpan dan balasannya menyebut nama pegawai', async () => {
    for (const kode of ['Budi', 'budi santoso', 'P-']) expect((await save({ kode })).content[0].text, kode).toContain('kode pegawai persis');
    expect(writes('summary_proposals')).toEqual([]);
    expect(JSON.parse((await save({ kode: 'p-2' })).content[0].text)).toMatchObject({ pegawai: 'Budi Santoso', kode: 'P-2', status: 'Usulan, belum masuk laporan' });
    expect(usage().at(-1)).toMatchObject({ tool: 'simpan_usulan_ringkasan', subject_id: 'e2' });
  });
  it('usulan HRD lain untuk bagian yang sama butuh persetujuan; milik sendiri boleh diganti', async () => {
    tables.summary_proposals = [{ employee_id: 'e2', period_id: 'p4', kind: 'aspect', items: { Integritas: 'Lama' }, created_by: 'e9' }];
    tables.employees.push({ ...ME, id: 'e9', name: 'Sari HRD' });
    const r = await save();
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('dari Sari HRD');
    expect(writes('summary_proposals')).toEqual([]);
    expect((await save({ ganti_usulan_orang_lain: true })).isError).toBeUndefined();
    tables.summary_proposals[0].created_by = 'u1';
    expect((await save()).isError).toBeUndefined();
    expect(writes('summary_proposals')).toHaveLength(2);
  });
});

describe('usulan rencana dipakai pemiliknya di website (temuan 1 & 17)', () => {
  const key = { employee_id: 'u1', period_id: PERIOD };
  beforeEach(() => { tables.plan_proposals = [{ ...key, items: [ITEM], created_at: '2026-12-22T01:00:00Z' }]; });
  it('Pakai Usulan = jalur Simpan Draf yang sama, lalu usulannya dihapus dan tercatat', async () => {
    expect(await applyPlanProposal(PERIOD)).toEqual({ ok: true });
    expect(savePlanDraft).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'u1' }), PERIOD, [ITEM]);
    expect(writes('plan_proposals')).toMatchObject([{ op: 'delete' }]);
    expect(logAuditAsService.mock.calls[0][0]).toMatchObject({ action: 'devplan.claude_apply', targetId: 'u1' });
  });
  it('ditolak tanpa menghapus usulan: rencana terkunci, Mode Admin, usulan tidak ada, periode rusak, tanpa sesi', async () => {
    savePlanDraft.mockResolvedValue({ ok: false, error: 'Rencana sedang ditinjau atau sudah disepakati — isinya tidak bisa diubah' });
    expect((await applyPlanProposal(PERIOD)).ok).toBe(false);
    savePlanDraft.mockResolvedValue({ ok: true });
    as(HRD); hrdMode = 'admin';
    expect((await applyPlanProposal(PERIOD)).ok).toBe(false);
    as({}); hrdMode = 'spv';
    expect((await applyPlanProposal('bukan-uuid')).ok).toBe(false);
    tables.plan_proposals = [];
    expect(await applyPlanProposal(PERIOD)).toEqual({ ok: false, error: 'Usulan tidak ditemukan — muat ulang halaman' });
    sessionUser.mockResolvedValue({ data: { user: null } });
    expect((await applyPlanProposal(PERIOD)).ok).toBe(false);
    expect(writes('plan_proposals')).toEqual([]);
    expect(savePlanDraft).toHaveBeenCalledTimes(1);
  });
  it('hanya usulan milik sendiri yang dibaca atau dibuang', async () => {
    tables.plan_proposals.push({ employee_id: 'e2', period_id: PERIOD, items: [{ ...ITEM, area: 'MILIK-BUDI' }], created_at: '2026-12-22T01:00:00Z' });
    expect(await discardPlanProposal(PERIOD)).toEqual({ ok: true });
    const del = writes('plan_proposals')[0];
    expect(del.tests.map((t) => t({ employee_id: 'e2', period_id: PERIOD }))).toContain(false);
    expect(logAuditAsService.mock.calls[0][0]).toMatchObject({ action: 'devplan.claude_discard' });
  });
  it('isi usulan yang tidak sah dianggap tidak ada; tabel belum dibuat = tidak ada; galat lain = melempar', async () => {
    const db = { from } as never;
    tables.plan_proposals = [{ ...key, items: [{ area: 1 }], created_at: 'x' }];
    expect(await loadPlanProposal(db, { employeeId: 'u1', periodId: PERIOD })).toBeNull();
    failing.set('plan_proposals', MISSING);
    expect(await loadPlanProposal(db, { employeeId: 'u1', periodId: PERIOD })).toBeNull();
    failing.set('plan_proposals', BROKEN);
    await expect(loadPlanProposal(db, { employeeId: 'u1', periodId: PERIOD })).rejects.toThrow();
  });
});

describe('Tahap 4: ukuran jawaban, kuartal bawaan, pesan isian salah (temuan 15 & 18)', () => {
  it('daftar dipotong per halaman dengan jumlah seluruhnya; halaman di luar jangkauan ditolak', () => {
    const rows = Array.from({ length: 85 }, (_, i) => i);
    const p1 = pageOf(rows);
    expect(p1.items).toHaveLength(PAGE_SIZE);
    expect(p1.info).toMatchObject({ jumlah_seluruh: 85, halaman: 1, jumlah_halaman: 3, halaman_berikutnya: 2 });
    expect(p1.info.catatan_halaman).toContain('halaman = 2');
    const p3 = pageOf(rows, 3);
    expect(p3.items).toEqual([80, 81, 82, 83, 84]);
    expect(p3.info).not.toHaveProperty('halaman_berikutnya');
    expect(pageOf([]).info).toMatchObject({ jumlah_seluruh: 0, jumlah_halaman: 1 });
    expect(() => pageOf(rows, 4)).toThrow('hanya 3 halaman');
  });
  it('kuartal tidak disebut = jawaban menyebut kuartal yang dipakai dan aturannya; disebut = tanpa catatan', async () => {
    const text = (await runTool('laporan_pegawai', { pegawai: 'Budi' })).content[0].text;
    expect(JSON.parse(text).catatan_kuartal).toBe(QUARTER_RULE.team('Q4 2026'));
    expect(JSON.parse((await runTool('laporan_pegawai', { pegawai: 'Budi', kuartal: 'Q4 2026' })).content[0].text)).not.toHaveProperty('catatan_kuartal');
    expect(withQuarterNote({ a: 1 }, '  ', 'x')).toEqual({ a: 1, catatan_kuartal: 'x' });
    const tools = (await (await call('tools/list')).json()).result.tools as { name: string; inputSchema: { properties: object } }[];
    expect(Object.keys(tools.find((t) => t.name === 'dashboard_tim')!.inputSchema.properties)).toEqual(['kuartal', 'halaman']);
  });
  it('pesan isian salah & alat yang tak tersedia berbahasa Indonesia; pesan kita sendiri diteruskan', async () => {
    as(HRD);
    const bad = (await runTool('simpan_usulan_ringkasan', { jenis: 'lain', usulan: [] })).content[0].text;
    expect(bad).toMatch(/^Isian untuk simpan_usulan_ringkasan belum sesuai: /);
    expect(bad).toContain('kode: wajib diisi');
    expect(bad).toContain('jenis: harus salah satu dari "aspek", "pertanyaan", "kesimpulan"');
    expect(bad).toContain('usulan: minimal satu isian');
    expect(bad).not.toMatch(/Required|Invalid|Expected|Array must/);
    expect((await runTool('tidak_ada')).content[0].text).toContain('Alat tidak_ada tidak tersedia untuk akun ini');
    expect(toolErrorText('Input validation error: Invalid arguments for tool x: Maksimal 10 prioritas at prioritas\nString must contain at most 40 character(s) at prioritas.0.area'))
      .toBe('Isian untuk x belum sesuai: prioritas: Maksimal 10 prioritas; prioritas ke-1, area: maksimal 40 karakter. Perbaiki isiannya lalu coba lagi.');
    expect(toolErrorText('Pegawai itu tidak ditemukan.')).toBe('Pegawai itu tidak ditemukan.');
    expect(toolErrorText('Input validation error: Invalid arguments for tool x: Unrecognized key(s) in object')).toContain('x belum sesuai: tidak sesuai');
  });
});

describe('akun yang tersambung (website dan Claude bisa memegang akun berbeda)', () => {
  it('akun_tersambung menyebut nama, peran, dan akses dari TOKEN', async () => {
    as(HRD);
    const r = JSON.parse((await runTool('akun_tersambung')).content[0].text);
    expect(r.nama).toBe('Dewi Anggraini');
    expect(r.peran).toBe('HRD + izin HRD Admin');
    expect(r.bisa_dibaca[0]).toBe('data diri sendiri');
    expect(r.izin_tulis).toBe('aktif (hanya usulan)');
    expect(r.catatan).toContain('Putuskan akses');
    as({ role: 'employee' });
    tables.mcp_access = [{ employee_id: 'u1', can_write: false }];
    const p = JSON.parse((await runTool('akun_tersambung')).content[0].text);
    expect(p).toMatchObject({ peran: 'Pegawai', bisa_dibaca: ['data diri sendiri'], izin_tulis: 'mati' });
  });
  it('Akun Saya: "terakhir dipakai" hanya bila dipakai SESUDAH tersambung', async () => {
    const { usedSince } = await import('@/lib/mcp/used-since');
    expect(usedSince('2026-12-22T05:00:00Z', '2026-12-22T04:00:00Z')).toBe('2026-12-22T05:00:00Z');
    expect(usedSince('2026-12-22T03:00:00Z', '2026-12-22T04:00:00Z')).toBeNull();
    expect(usedSince(null, '2026-12-22T04:00:00Z')).toBeNull();
    expect(usedSince('2026-12-22T05:00:00Z', undefined)).toBeNull();
  });
  it('Ganti akun: logout meneruskan next internal ke login, menolak alamat luar', async () => {
    const signOut = vi.fn().mockResolvedValue({});
    vi.doMock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { signOut } }) }));
    vi.resetModules();
    const { POST: signout } = await import('@/app/auth/signout/route');
    const go = (next?: string) => {
      const body = new FormData();
      if (next !== undefined) body.set('next', next);
      return signout(new Request('https://app.test/auth/signout', { method: 'POST', body }));
    };
    expect((await go('/oauth/consent?authorization_id=a b')).headers.get('location'))
      .toBe('https://app.test/login?next=%2Foauth%2Fconsent%3Fauthorization_id%3Da+b');
    expect((await go('//situs-lain.com')).headers.get('location')).toBe('https://app.test/login');
    expect((await go()).headers.get('location')).toBe('https://app.test/login');
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    vi.doUnmock('@/lib/supabase/server');
  });
});
