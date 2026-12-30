import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const auth = { getClaims: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));

type Res = { data: unknown; error: unknown };
let employee: Res, access: Res, tables: Record<string, Res>;
const queries: { table: string; op: string; payload?: unknown; filters: [string, unknown][] }[] = [];
/** Service role tiruan: jawaban per tabel, semua query direkam. */
function from(table: string) {
  const q: (typeof queries)[number] = { table, op: 'select', filters: [] };
  queries.push(q);
  const res = () => (table === 'employees' ? employee : table === 'mcp_access' ? access : tables[table] ?? { data: [], error: null });
  const list = (r: Res) => (r.data && !Array.isArray(r.data) ? { ...r, data: [r.data] } : r);
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'order', 'limit', 'lt', 'gte', 'not', 'range', 'or', 'neq']) b[m] = () => b;
  for (const m of ['eq', 'in']) b[m] = (c: string, v: unknown) => { q.filters.push([c, v]); return b; };
  for (const m of ['insert', 'upsert', 'update', 'delete']) b[m] = (payload?: unknown) => { q.op = m; q.payload = payload; return b; };
  b.maybeSingle = async () => { const r = res(); return Array.isArray(r.data) ? { ...r, data: r.data[0] ?? null } : r; };
  b.then = (f: (r: Res) => unknown, g: (e: unknown) => unknown) => Promise.resolve(q.op === 'select' ? list(res()) : q.op === 'update' || q.op === 'upsert' ? updateRes : { data: null, error: null }).then(f, g);
  return b;
}
let updateRes: Res;
const rpc = vi.fn();
const oauth = { getAuthorizationDetails: vi.fn(), approveAuthorization: vi.fn(), denyAuthorization: vi.fn(), listGrants: vi.fn(), revokeGrant: vi.fn() };
const sessionUser = vi.fn();
/** Waktu login terakhir (detik) di klaim `amr` sesi website; bawaan = baru saja. */
let loginAgo = 0;
const sessionClaims = async () => ({ data: { claims: { amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) - loginAgo }] } } });
let me: unknown;
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({ from, rpc }),
  createClient: async () => ({
    auth: { getUser: sessionUser, getClaims: sessionClaims, oauth },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: me, error: null }) }) }) }),
  }),
}));
const loadReport = vi.fn();
vi.mock('@/lib/report', async (orig) => ({ ...(await orig<object>()), loadReport: (...a: unknown[]) => loadReport(...a) }));
const loadPlan = vi.fn(), planWindow = vi.fn();
vi.mock('@/lib/dev-plan-server', () => ({ planWindow: (...a: unknown[]) => planWindow(...a), loadPlan: (...a: unknown[]) => loadPlan(...a), loadSessions: async () => ({ sessions: [] }) }));
const getTodos = vi.fn();
vi.mock('@/lib/todos/compute', () => ({ getTodos: (...a: unknown[]) => getTodos(...a) }));
const logHrdAction = vi.fn(), logAuditAsService = vi.fn();
vi.mock('@/lib/audit/log', () => ({
  logHrdAction: (...a: unknown[]) => logHrdAction(...a), logAuditAsService: (...a: unknown[]) => logAuditAsService(...a),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { POST, GET } from '@/app/api/mcp/route';
import { GET as metadata } from '@/app/.well-known/oauth-protected-resource/[[...path]]/route';
import { decideConsent } from '@/app/oauth/consent/actions';
import { FRESH_LOGIN_SEC, isFreshLogin } from '@/lib/mcp/fresh-login';
import { inPilot, isClaudeCallback, mcpEnabled, mcpPilot } from '@/lib/mcp/config';
import { draftQuestions, pickQuarter } from '@/lib/mcp/data';
import { dueIsPast } from '@/lib/mcp/due';
import { setClaudeBlock } from '@/app/(app)/admin/akses/claude-actions';
import { disconnectClaude, setClaudeWrite } from '@/app/(app)/akun/claude-actions';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const ENV = { MCP_ENABLED: 'true', MCP_CLIENT_IDS: 'claude-1', NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', VERCEL_ENV: 'preview' };

const EMP = { id: '11111111-1111-4111-8111-111111111111', name: 'A', role: 'employee', is_active: true, is_external: false };
const Q = [
  { id: 'p3', label: 'Q3 2026', has_360: true, start_date: '2026-07-01' },
  { id: 'p2', label: 'Q2 2026', has_360: true, start_date: '2026-04-01' },
];
const report = (o: object = {}) => ({
  status: 'finalized', finalScore: 85.5, kpiAvg: 90, s360: 82.5, latePenalty360: 0,
  aspects: [{ name: 'Integritas', score: 82.5, self: 90 }], aspectSummaries: { Integritas: 'Ringkasan HRD' }, qualSummaries: [], pdfNotes: [],
  byAspect: [{ name: 'Integritas', comments: ['KOMENTAR-MENTAH'] }], essays: [{ text: 'ESAI-MENTAH' }], assessors: [{ name: 'NAMA-PENILAI' }],
  ...o,
});
const runTool = async (name: string, args: object = {}) => (await (await call('tools/call', { name, arguments: args })).json()).result;
const answer = async (name: string, args: object = {}) => JSON.parse((await runTool(name, args)).content[0].text);

function call(method: string, params: object = {}, token: string | null = 'tok') {
  return POST(new Request('https://app.test/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-1' } } });
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  sessionUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  queries.length = 0;
  updateRes = { data: [{ employee_id: 'u1' }], error: null };
  rpc.mockResolvedValue({ error: null });
  planWindow.mockResolvedValue({ ok: true, period: Q[0] });
  employee = { data: EMP, error: null };
  access = { data: { employee_id: 'u1' }, error: null };
  me = { role: 'hrd', is_hrd_admin: true, hrd_sections: null };
  tables = {
    final_reports: { data: [{ period_id: 'p3' }, { period_id: 'p2' }], error: null }, periods: { data: Q, error: null },
    period_months: { data: [{ ym: '2026-07' }], error: null }, kpi_scores: { data: [{ ym: '2026-07', score: 90 }], error: null },
  };
  loadReport.mockImplementation(async (_db, _id, q: { id: string }) => report(q.id === 'p2' ? { finalScore: 80, aspects: [{ name: 'Integritas', score: 80, self: 80 }] } : {}));
  loadPlan.mockResolvedValue({ missing: false, plan: null, items: [] });
  getTodos.mockResolvedValue([{ key: 'x', label: 'Nilai 3 rekan', href: '/penilaian' }]);
});
afterEach(() => vi.unstubAllEnvs());

describe('gerbang mcpEnabled (gagal tertutup)', () => {
  it('aktif dengan saklar & client terisi; di production juga wajib daftar peserta uji coba', () => {
    expect(mcpEnabled(ENV)).toBe(true);
    for (const o of [{ MCP_ENABLED: undefined }, { MCP_ENABLED: '1' }, { MCP_CLIENT_IDS: ' , ' }, { VERCEL_ENV: 'production' },
      { NEXT_PUBLIC_SUPABASE_URL: 'https://beajoczjpywozavatzmf.supabase.co' }, { NEXT_PUBLIC_SUPABASE_URL: undefined },
      { VERCEL_ENV: 'production', MCP_PILOT: ' , ' }, { VERCEL_ENV: 'production', MCP_PILOT: 'P-1', MCP_ENABLED: 'false' }]) {
      expect(mcpEnabled({ ...ENV, ...o }), JSON.stringify(o)).toBe(false);
    }
    const PROD = { ...ENV, VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://beajoczjpywozavatzmf.supabase.co' };
    expect(mcpEnabled({ ...PROD, MCP_PILOT: 'P-1' })).toBe(true);
    expect(mcpEnabled({ ...PROD, MCP_PILOT: 'Semua' })).toBe(true);
  });
  it('daftar peserta: hanya berlaku di production; "semua" harus ditulis sendiri; kode tak peka huruf besar', () => {
    expect(mcpPilot({ ...ENV, MCP_PILOT: 'P-1' })).toBe('all');
    const PROD = { ...ENV, VERCEL_ENV: 'production' };
    expect(mcpPilot(PROD)).toEqual([]);
    expect(mcpPilot({ ...PROD, MCP_PILOT: ' semua ' })).toBe('all');
    expect(mcpPilot({ ...PROD, MCP_PILOT: 'semua, P-1' })).toEqual(['SEMUA', 'P-1']);
    expect(inPilot('ft2026-041', { ...PROD, MCP_PILOT: 'FT2026-041, P-2' })).toBe(true);
    expect(inPilot('P-3', { ...PROD, MCP_PILOT: 'FT2026-041, P-2' })).toBe(false);
    expect(inPilot(null, { ...PROD, MCP_PILOT: 'P-2' })).toBe(false);
    expect(inPilot(null, ENV)).toBe(true);
  });
  it('mati → semua route 404 tanpa menyentuh login', async () => {
    vi.stubEnv('MCP_ENABLED', 'false');
    expect((await call('tools/list')).status).toBe(404);
    expect(GET().status).toBe(404);
    expect(metadata(new Request('https://app.test/.well-known/oauth-protected-resource')).status).toBe(404);
    expect(auth.getClaims).not.toHaveBeenCalled();
  });
});

describe('/api/mcp — siapa yang boleh masuk', () => {
  it('tanpa token → 401 + petunjuk login', async () => {
    const res = await call('tools/list', {}, null);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://app.test/.well-known/oauth-protected-resource/api/mcp"');
    const meta = await metadata(new Request('https://app.test/.well-known/oauth-protected-resource/api/mcp')).json();
    expect(meta).toMatchObject({ resource: 'https://app.test/api/mcp', authorization_servers: ['https://staging.supabase.co/auth/v1'] });
  });
  it('token palsu, sesi login biasa, atau client lain → 401', async () => {
    for (const claims of [null, { sub: 'u1' }, { sub: 'u1', client_id: 'lain' }, { client_id: 'claude-1' }]) {
      auth.getClaims.mockResolvedValue({ data: claims && { claims } });
      expect((await call('tools/list')).status, JSON.stringify(claims)).toBe(401);
    }
    expect(auth.getUser).not.toHaveBeenCalled();
  });
  it('token rusak (bukan JWT) → 401, bukan 500', async () => {
    auth.getClaims.mockRejectedValue(new Error('Invalid JWT structure'));
    expect((await call('tools/list')).status).toBe(401);
  });
  it('akses sudah diputus → 401', async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } });
    expect((await call('tools/list')).status).toBe(401);
  });
  it('nonaktif, eksternal, atau tak terdaftar → 403; gagal baca → 503', async () => {
    for (const data of [{ name: 'A', is_active: false, is_external: false }, { name: 'A', is_active: true, is_external: true }, null]) {
      employee = { data, error: null };
      expect((await call('tools/list')).status).toBe(403);
    }
    employee = { data: null, error: { message: 'x' } };
    expect((await call('tools/list')).status).toBe(503);
    expect(queries.some((q) => q.table === 'final_reports')).toBe(false);
  });
  it('tanpa baris akses = boleh (otomatis); diblokir HRD → 403; gagal membaca akses → 503', async () => {
    access = { data: null, error: null };
    expect((await call('tools/list')).status).toBe(200);
    access = { data: { employee_id: 'u1', blocked_at: '2026-12-29T00:00:00Z' }, error: null };
    const blocked = await call('tools/list');
    expect(blocked.status).toBe(403);
    expect(await blocked.text()).toContain('dimatikan HRD');
    access = { data: null, error: { message: 'relation does not exist' } };
    expect((await call('tools/list')).status).toBe(503);
  });
  it('production: hanya peserta uji coba; selain itu 403 dengan pesan uji coba', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('MCP_PILOT', 'P-9');
    employee = { data: { ...EMP, emp_code: 'P-1' }, error: null };
    const out = await call('tools/list');
    expect(out.status).toBe(403);
    expect(await out.text()).toContain('uji coba terbatas');
    vi.stubEnv('MCP_PILOT', 'p-1');
    expect((await call('tools/list')).status).toBe(200);
    vi.stubEnv('MCP_PILOT', '');
    expect((await call('tools/list')).status).toBe(404);
  });
});

describe('alat', () => {
  const TOOLS = ['akun_tersambung', 'daftar_kuartal', 'hasil_kuartal', 'bandingkan_kuartal', 'rencana_pengembangan', 'link_pdf', 'tugas_saya'];

  it('semua alat hanya baca; satu-satunya argumen = kuartal', async () => {
    const { result } = await (await call('tools/list')).json();
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(TOOLS);
    for (const t of result.tools) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(Object.keys(t.inputSchema.properties ?? {}).filter((k) => k !== 'kuartal'), t.name).toEqual([]);
    }
  });
  it('id pegawai selalu dari token walau argumen menyebut orang lain', async () => {
    for (const t of TOOLS) await runTool(t, { employee_id: 'u2', employeeId: 'u2' });
    const ids = queries.flatMap((q) => q.filters.filter(([c]) => c === 'employee_id').map(([, v]) => v));
    expect(new Set(ids)).toEqual(new Set(['u1']));
    for (const f of [loadReport, loadPlan, getTodos]) {
      expect(f).toHaveBeenCalled();
      for (const c of f.mock.calls) expect(c[1]).toBe('u1');
    }
  });
  it('komentar mentah & nama penilai tak pernah ikut', async () => {
    for (const t of TOOLS) {
      const r = await runTool(t);
      expect(r.isError, t).toBeUndefined();
      expect(r.content[0].text, t).not.toMatch(/MENTAH|PENILAI/);
    }
  });
  it('hasil kuartal & perbandingan', async () => {
    const h = await answer('hasil_kuartal', { kuartal: 'kuartal 3 2026' });
    expect(h).toMatchObject({
      kuartal: 'Q3 2026', skor_akhir: { skor: 85.5 }, kpi: { rerata: 90, per_bulan: [{ bulan: '2026-07', skor: 90 }] },
      umpan_balik_360: { skor: 82.5, aspek: [{ nama: 'Integritas', skor: 82.5, penilaian_diri: 90, ringkasan_hrd: 'Ringkasan HRD' }] },
    });
    const b = await answer('bandingkan_kuartal');
    expect(b.kuartal.map((k: { nama: string }) => k.nama)).toEqual(['Q2 2026', 'Q3 2026']);
    expect(b.perubahan).toMatchObject([{ dari: 'Q2 2026', ke: 'Q3 2026', skor_akhir: 5.5, aspek: { Integritas: 2.5 } }]);
  });
  it('laporan yang dibuka kembali ke draf tidak dijawab', async () => {
    loadReport.mockResolvedValue(report({ status: 'draft' }));
    const r = await runTool('hasil_kuartal');
    expect(r).toMatchObject({ isError: true, content: [{ text: 'Laporan Q3 2026 belum Final.' }] });
  });
  it('rencana: memberi tahu bila pengisian sudah ditutup HRD', async () => {
    expect(await answer('rencana_pengembangan')).toMatchObject({ dari_laporan: 'Q3 2026', dijalankan_di: 'Q4 2026', pengisian_ditutup_hrd: false, format_draf: expect.stringContaining('Tenggat | Pendamping') });
    tables.periods = { data: Q.map((q) => ({ ...q, dev_plan_closed_at: '2026-12-01' })), error: null };
    expect((await answer('rencana_pengembangan')).pengisian_ditutup_hrd).toBe(true);
  });
  it('rencana: menyuruh Claude bertanya kuartal & tenggat, bukan menebak', async () => {
    const quarter = /kuartal mana/, late = /sudah berakhir/;
    expect((await answer('rencana_pengembangan')).tanyakan_sebelum_membuat_draf[0]).toContain('Q3 2026, Q2 2026');
    // Kuartal yang ditutup HRD bukan pilihan; tinggal satu → tak perlu ditanya.
    tables.periods = { data: [Q[0], { ...Q[1], dev_plan_closed_at: '2026-12-01' }], error: null };
    expect((await answer('rencana_pengembangan')).tanyakan_sebelum_membuat_draf.join()).not.toMatch(quarter);
    expect(draftQuestions(Q[1], Q, '2026-12-21').join()).toMatch(/Q3 2026\) sudah berakhir 2026-09-30/);
    expect(draftQuestions(Q[1], Q, '2026-09-30').join()).not.toMatch(late);
    expect(draftQuestions({ ...Q[0], label: 'Q4 2026' }, [Q[0]], '2026-12-21').join()).not.toMatch(late);
  });
  it('hanya membaca laporan Final', async () => {
    await runTool('daftar_kuartal');
    expect(queries.find((q) => q.table === 'final_reports')?.filters).toEqual([['employee_id', 'u1'], ['status', 'finalized']]);
  });
  it('link PDF menunjuk laporan sendiri di alamat yang sama', async () => {
    expect((await answer('link_pdf', { kuartal: 'Q2' })).link).toBe('https://app.test/laporan/u1/pdf-pegawai/unduh?period=p2');
  });
  it('tugas HRD: Mode SPV dan Mode Admin dipisah', async () => {
    employee = { data: { ...EMP, role: 'hrd' }, error: null };
    expect((await answer('tugas_saya')).tugas).toEqual(['Nilai 3 rekan']);
    // strict: tugas yang gagal dibaca menggagalkan jawaban, bukan menjadi "tidak ada tugas".
    expect(getTodos.mock.calls.map((c) => c.slice(1))).toEqual([['u1', 'hrd', 'spv', { strict: true }], ['u1', 'hrd', 'admin', { strict: true }]]);
  });
  it('galat database tak bocor ke Claude; pemakaian dicatat tanpa isi', async () => {
    await runTool('hasil_kuartal', { kuartal: 'Q3 2026' });
    loadReport.mockRejectedValue(new Error('rahasia tabel'));
    const text = JSON.stringify(await runTool('hasil_kuartal'));
    expect(text).toContain('Gagal membaca data');
    expect(text).not.toContain('rahasia');
    expect(queries.filter((q) => q.op === 'insert').map((q) => [q.table, q.payload])).toEqual([
      ['mcp_usage', { employee_id: 'u1', tool: 'hasil_kuartal', ok: true }],
      ['mcp_usage', { employee_id: 'u1', tool: 'hasil_kuartal', ok: false }],
    ]);
  });
  describe('simpan usulan rencana (izin Tulis) — rencananya sendiri tidak berubah', () => {
    const ITEM = { area: 'Ketelitian', target: '100%', actions: 'Daftar cek', due_text: 'Maret', companion: 'Atasan', success_indicator: 'Tanpa ralat' };
    const save = (o: object = {}) => runTool('simpan_usulan_rencana', { kuartal: 'Q3 2026', prioritas: [ITEM], ...o });
    const plan = (status: string, items: object[] = [ITEM]) => ({ missing: false, plan: { id: 'plan1', status }, items });
    const proposals = () => queries.filter((q) => q.table === 'plan_proposals' && q.op !== 'select');
    beforeEach(() => { access = { data: { employee_id: 'u1', can_write: true }, error: null }; loadPlan.mockResolvedValue(plan('draft', [])); });

    it('alat hanya ada bila izin Tulis menyala, ditandai mengubah data, dan tidak untuk Direksi', async () => {
      const { result } = await (await call('tools/list')).json();
      const w = result.tools.filter((t: { annotations: { readOnlyHint: boolean } }) => !t.annotations.readOnlyHint);
      expect(w.map((t: { name: string }) => t.name)).toEqual(['simpan_usulan_rencana']);
      expect(Object.keys(w[0].inputSchema.properties)).toEqual(['kuartal', 'prioritas']);
      employee = { data: { ...EMP, role: 'direksi' }, error: null };
      expect(JSON.stringify(await (await call('tools/list')).json())).not.toContain('simpan_usulan_rencana');
      employee = { data: EMP, error: null };
      access = { data: { employee_id: 'u1', can_write: false }, error: null };
      expect(JSON.stringify(await (await call('tools/list')).json())).not.toContain('simpan_usulan_rencana');
      await save();
      expect(proposals()).toEqual([]);
    });
    it('menyimpan USULAN milik sendiri; rencana, item, dan status tidak tersentuh; tercatat di log', async () => {
      const r = JSON.parse((await save({ employee_id: 'u2' })).content[0].text);
      expect(r).toMatchObject({ status: 'Usulan, belum masuk rencana', jumlah_prioritas: 1, link: 'https://app.test/pengembangan?tab=saya&period=p3' });
      expect(proposals()).toMatchObject([{ op: 'upsert', payload: { employee_id: 'u1', period_id: 'p3', items: [ITEM] } }]);
      expect(rpc).not.toHaveBeenCalled();
      expect(queries.filter((q) => q.table.startsWith('development_plan') && q.op !== 'select')).toEqual([]);
      expect(planWindow).toHaveBeenCalledWith(expect.anything(), 'u1', 'p3');
      expect(logAuditAsService.mock.calls[0][0]).toMatchObject({ action: 'devplan.claude_proposal', targetId: 'u1' });
      expect(JSON.stringify(logAuditAsService.mock.calls)).not.toContain('Ketelitian');
    });
    it('tenggat yang sudah lewat ditolak; isi usulan dikembalikan untuk dicocokkan', async () => {
      const r = await save({ prioritas: [{ ...ITEM, due_text: '30 September 2020' }] });
      expect(r).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('tenggat sudah lewat') }] });
      expect(proposals()).toEqual([]);
      expect(JSON.parse((await save()).content[0].text).isi_usulan).toEqual([expect.objectContaining({ Tenggat: 'Maret' })]);
      const T = '2026-12-21';
      for (const s of ['30 September 2026', '20 Des 2026', 'Nov 2026', 'akhir Q3 2026', '2026-09-30', '30/9/2026']) expect(dueIsPast(s, T), s).toBe(true);
      for (const s of ['21 Desember 2026', 'Desember 2026', '31 Maret 2027', '1 Sep 2026 sampai 31 Jan 2027', 'Q4 2026', 'tiap minggu', '', 'target 2026']) expect(dueIsPast(s, T), s).toBe(false);
    });
    it('draf yang sudah berisi tetap utuh; pengguna diberi tahu isinya baru diganti saat menekan Pakai Usulan', async () => {
      loadPlan.mockResolvedValue(plan('draft'));
      const r = JSON.parse((await save()).content[0].text);
      expect(r.catatan).toContain('draf saat ini berisi 1 prioritas dan akan diganti');
      expect(rpc).not.toHaveBeenCalled();
    });
    it('ditolak: sudah dikirim/disepakati, ditutup HRD, laporan belum Final, isi terlalu banyak', async () => {
      for (const s of ['waiting_supervisor', 'waiting_hrd', 'agreed']) {
        loadPlan.mockResolvedValue(plan(s));
        expect((await save()).isError, s).toBe(true);
      }
      loadPlan.mockResolvedValue(plan('draft', []));
      expect((await save({ kuartal: 'Q4 2026' })).isError).toBe(true);
      expect((await save({ prioritas: Array(11).fill(ITEM) })).isError).toBe(true);
      expect((await save({ prioritas: [] })).isError).toBe(true);
      planWindow.mockResolvedValue({ ok: false, error: 'Rencana Pengembangan periode ini sudah ditutup HRD' });
      expect((await save()).content[0].text).toContain('ditutup HRD');
      expect(proposals()).toEqual([]);
    });
  });
  it('mencocokkan nama kuartal', () => {
    for (const [s, id] of [[undefined, 'p3'], ['', 'p3'], ['q2 2026', 'p2'], ['Kuartal 2', 'p2'], ['triwulan 3 tahun 2026', 'p3']] as const) expect(pickQuarter(Q, s).id, s).toBe(id);
    for (const s of ['Q1 2026', 'Q3 2025', 'tahun lalu']) expect(() => pickQuarter(Q, s), s).toThrow('Yang tersedia');
    expect(() => pickQuarter([])).toThrow('Belum ada laporan');
  });
});

describe('pemberian & pemutusan akses', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const writes = () => queries.filter((q) => q.op !== 'select');
  it('HRD penuh memblokir & membuka blokir, tercatat di log', async () => {
    expect(await setClaudeBlock({ employeeIds: [ID], block: true })).toEqual({ ok: true, count: 1 });
    expect(await setClaudeBlock({ employeeIds: [ID], block: false })).toEqual({ ok: true, count: 1 });
    expect(writes()).toMatchObject([
      { table: 'mcp_access', op: 'upsert', payload: [{ employee_id: ID, blocked_by: 'u1', can_write: false }] },
      { table: 'mcp_access', op: 'update', payload: { blocked_at: null, blocked_by: null }, filters: [['employee_id', [ID]]] },
    ]);
    expect((writes()[0].payload as { blocked_at: string }[])[0].blocked_at).toBeTruthy();
    expect(logHrdAction.mock.calls.map((c) => c[0].action)).toEqual(['access.block_claude', 'access.unblock_claude']);
  });
  it('ditolak: bukan HRD, HRD terbatas, tanpa sesi, target eksternal, diri sendiri, input rusak, atau fitur mati', async () => {
    for (const m of [{ role: 'employee' }, { role: 'spv' }, { role: 'direksi' }, { role: 'hrd', is_hrd_admin: true, hrd_sections: ['laporan'] }, null]) {
      me = m;
      expect((await setClaudeBlock({ employeeIds: [ID], block: true })).ok, JSON.stringify(m)).toBe(false);
    }
    me = { role: 'hrd', is_hrd_admin: true, hrd_sections: null };
    employee = { data: { ...EMP, is_external: true }, error: null };
    expect((await setClaudeBlock({ employeeIds: [ID], block: true })).ok).toBe(false);
    employee = { data: { ...EMP, id: 'u1' }, error: null };
    expect(await setClaudeBlock({ employeeIds: [ID], block: true })).toEqual({ ok: false, error: 'Anda tidak dapat memblokir diri sendiri.' });
    employee = { data: EMP, error: null };
    expect((await setClaudeBlock({ employeeIds: ['x'], block: true })).ok).toBe(false);
    vi.stubEnv('MCP_ENABLED', 'false');
    expect((await setClaudeBlock({ employeeIds: [ID], block: true })).ok).toBe(false);
    vi.stubEnv('MCP_ENABLED', 'true');
    sessionUser.mockResolvedValue({ data: { user: null } });
    expect((await setClaudeBlock({ employeeIds: [ID], block: true })).ok).toBe(false);
    expect(writes()).toEqual([]);
  });
  it('blokir banyak: eksternal dilewati, tercatat satu log', async () => {
    const ids = ['1', '2', '3'].map((n) => ID.slice(0, -1) + n);
    employee = { data: ids.map((id, i) => ({ ...EMP, id, name: `P${i}`, is_external: i === 2 })), error: null };
    expect(await setClaudeBlock({ employeeIds: ids, block: true })).toEqual({ ok: true, count: 2 });
    expect(writes().map((w) => (w.payload as { employee_id: string }[]).map((p) => p.employee_id))).toEqual([ids.slice(0, 2)]);
    expect(logHrdAction).toHaveBeenCalledTimes(1);
    expect(logHrdAction.mock.calls[0][0]).toMatchObject({ summary: 'Memblokir koneksi Claude untuk 2 pegawai', meta: { names: ['P0', 'P1'] } });
  });
  it('izin Tulis hanya diubah pemiliknya yang punya akses, bukan Direksi; tercatat di Log Aktivitas', async () => {
    expect(await setClaudeWrite(true)).toEqual({ ok: true });
    expect(writes()).toMatchObject([{ table: 'mcp_access', op: 'upsert', payload: { employee_id: 'u1', can_write: true } }]);
    expect(logAuditAsService.mock.calls.map((c) => [c[0].action, c[1].id])).toEqual([['access.claude_write_on', 'u1']]);
    employee = { data: { ...EMP, role: 'direksi' }, error: null };
    expect(await setClaudeWrite(true)).toEqual({ ok: false, error: 'Izin Tulis belum tersedia untuk Direksi.' });
    expect(await setClaudeWrite(false)).toEqual({ ok: true });
    employee = { data: EMP, error: null };
    access = { data: { employee_id: 'u1', blocked_at: '2026-12-29T00:00:00Z' }, error: null };
    expect(await setClaudeWrite(true)).toMatchObject({ ok: false });
    expect((await setClaudeWrite('ya')).ok).toBe(false);
    expect(writes()).toHaveLength(2); // nyala + mati; yang ditolak tidak menulis
  });
  it('pegawai memutus hanya sambungan Claude; gagal = dilaporkan', async () => {
    oauth.listGrants.mockResolvedValue({ data: [{ client: { id: 'claude-1' } }, { client: { id: 'lain' } }], error: null });
    oauth.revokeGrant.mockResolvedValue({ error: null });
    expect(await disconnectClaude()).toEqual({ ok: true });
    expect(writes()).toMatchObject([{ table: 'mcp_access', payload: { can_write: false } }]);
    expect(oauth.revokeGrant.mock.calls).toEqual([[{ clientId: 'claude-1' }]]);
    expect(logAuditAsService.mock.calls.map((c) => c[0].action)).toEqual(['access.claude_disconnect']);
    oauth.revokeGrant.mockResolvedValue({ error: { message: 'x' } });
    expect((await disconnectClaude()).ok).toBe(false);
  });
});

describe('persetujuan', () => {
  afterEach(() => { loginAgo = 0; });
  it('menyambungkan wajib login ulang: login lama ditolak, menolak tetap boleh', async () => {
    oauth.getAuthorizationDetails.mockResolvedValue(details());
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?code=1` }, error: null });
    oauth.denyAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?error=access_denied` }, error: null });
    loginAgo = FRESH_LOGIN_SEC + 5;
    expect(await decideConsent({ authorizationId: 'a1', approve: true, write: false })).toEqual({ ok: false, error: 'Login ulang dulu (sandi atau Google), lalu ulangi dari Claude.' });
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
    expect((await decideConsent({ authorizationId: 'a1', approve: false, write: false })).ok).toBe(true);
    loginAgo = 0;
    oauth.getAuthorizationDetails.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?code=lama` }, error: null });
    expect(await decideConsent({ authorizationId: 'a1', approve: true, write: false })).toEqual({ ok: true, url: `${CALLBACK}?code=lama` });
    oauth.getAuthorizationDetails.mockResolvedValue({ data: { redirect_url: 'https://jahat.com/cb' }, error: null });
    expect((await decideConsent({ authorizationId: 'a1', approve: true, write: false })).ok).toBe(false);
    const now = 1_000_000;
    expect(isFreshLogin([{ method: 'password', timestamp: now - 60 }], now)).toBe(true);
    expect(isFreshLogin([{ method: 'password', timestamp: now - 3600 }, { method: 'password', timestamp: now - 30 }], now)).toBe(true);
    // Login Google (oauth) yang baru juga cukup (pemilik 2026-12-29); tautan email / pemulihan TIDAK.
    expect(isFreshLogin([{ method: 'password', timestamp: now - 3600 }, { method: 'oauth', timestamp: now - 30 }], now)).toBe(true);
    for (const method of ['otp', 'recovery', 'magiclink']) expect(isFreshLogin([{ method: 'password', timestamp: now - 3600 }, { method, timestamp: now - 30 }], now), method).toBe(false);
    for (const amr of [[{ method: 'password', timestamp: now - FRESH_LOGIN_SEC - 1 }], [], ['password'], undefined, null, [{ timestamp: now + 3600 }]]) {
      expect(isFreshLogin(amr, now), JSON.stringify(amr)).toBe(false);
    }
    // Halaman tidak membaca permintaan (Supabase menguncinya ke pembaca pertama → Ganti akun merusaknya); tombol membaca SESUDAH cek login.
    expect(readFileSync('app/oauth/consent/page.tsx', 'utf8')).toContain('isFreshLogin(');
    expect(readFileSync('app/oauth/consent/page.tsx', 'utf8')).not.toContain('readConsent(');
    const act = readFileSync('app/oauth/consent/actions.ts', 'utf8');
    expect(act.indexOf('isFreshLogin(')).toBeLessThan(act.indexOf('readConsent(supabase'));
  });
  const details = (o: object = {}) => ({ data: { authorization_id: 'a1', redirect_uri: CALLBACK, client: { id: 'claude-1', name: 'Claude' }, user: { id: 'u1' }, scope: 'email', ...o }, error: null });
  it('alamat balik harus persis milik Claude', () => {
    expect(isClaudeCallback(`${CALLBACK}?code=x`)).toBe(true);
    for (const u of ['https://claude.ai.jahat.com/api/mcp/auth_callback', 'http://claude.ai/api/mcp/auth_callback', 'https://claude.ai@jahat.com/api/mcp/auth_callback', 'https://claude.ai/lain', 'x']) expect(isClaudeCallback(u), u).toBe(false);
  });
  it('setuju / tolak memanggil jalur yang benar', async () => {
    oauth.getAuthorizationDetails.mockResolvedValue(details());
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?code=1` }, error: null });
    oauth.denyAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?error=access_denied` }, error: null });
    expect(await decideConsent({ authorizationId: 'a1', approve: true, write: true })).toEqual({ ok: true, url: `${CALLBACK}?code=1` });
    expect(queries.filter((q) => q.op === 'upsert')).toMatchObject([{ table: 'mcp_access', payload: { employee_id: 'u1', can_write: true } }]);
    expect(oauth.denyAuthorization).not.toHaveBeenCalled();
    expect(await decideConsent({ authorizationId: 'a1', approve: false, write: false })).toEqual({ ok: true, url: `${CALLBACK}?error=access_denied` });
    expect(oauth.approveAuthorization).toHaveBeenCalledTimes(1);
    expect(logAuditAsService.mock.calls.map((c) => c[0].action)).toEqual(['access.claude_connect', 'access.claude_write_on']);
    employee = { data: { ...EMP, role: 'direksi' }, error: null };
    expect((await decideConsent({ authorizationId: 'a1', approve: true, write: true })).ok).toBe(false);
    expect(oauth.approveAuthorization).toHaveBeenCalledTimes(1);
  });
  it('izin gagal disimpan → tidak disetujui; kolom 0069 belum ada → hanya baca tetap bisa', async () => {
    oauth.getAuthorizationDetails.mockResolvedValue(details());
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?code=1` }, error: null });
    updateRes = { data: null, error: { code: 'PGRST204', message: "Could not find the 'can_write' column" } };
    expect((await decideConsent({ authorizationId: 'a1', approve: true, write: true })).ok).toBe(false);
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
    expect((await decideConsent({ authorizationId: 'a1', approve: true, write: false })).ok).toBe(true);
  });
  it('client lain, alamat lain, akun lain, tanpa sesi, atau nonaktif → tidak pernah disetujui', async () => {
    for (const o of [{ client: { id: 'lain', name: 'X' } }, { redirect_uri: 'https://jahat.com/cb' }, { user: { id: 'u2' } }]) {
      oauth.getAuthorizationDetails.mockResolvedValue(details(o));
      expect((await decideConsent({ authorizationId: 'a1', approve: true, write: false })).ok).toBe(false);
    }
    oauth.getAuthorizationDetails.mockResolvedValue(details());
    employee = { data: { name: 'A', is_active: false, is_external: false }, error: null };
    expect((await decideConsent({ authorizationId: 'a1', approve: true, write: false })).ok).toBe(false);
    sessionUser.mockResolvedValue({ data: { user: null } });
    expect((await decideConsent({ authorizationId: 'a1', approve: true, write: false })).ok).toBe(false);
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
  });
});

it('Keluar dari website tidak memutus sambungan Claude', () => {
  expect(readFileSync('app/auth/signout/route.ts', 'utf8')).toContain("signOut({ scope: 'local' })");
});

it('tabel baru sesudah 0067 wajib memasang pagar token OAuth', () => {
  const dir = 'supabase/migrations/';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql') && n > '0067_z')) {
    const sql = readFileSync(dir + f, 'utf8');
    if (/create table/i.test(sql)) expect(sql, f).toContain('no_oauth_token');
  }
});
