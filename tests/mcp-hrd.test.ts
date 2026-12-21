import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** Konektor Claude HRD (0070): siapa yang boleh, apa yang keluar, dan usulan yang tak menyentuh laporan. */
const auth = { getClaims: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));

type Query = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
let tables: Record<string, unknown[]>;
const queries: Query[] = [];
/** Service role tiruan: eq benar-benar menyaring kolom yang ada di baris. */
function from(table: string) {
  const q: Query = { table, op: 'select', filters: [] };
  queries.push(q);
  const rows = () => (tables[table] ?? []).filter((r) => q.filters.every(([c, v]) => !(c in (r as object)) || (r as Record<string, unknown>)[c] === v));
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'order', 'limit', 'lt', 'range', 'in']) b[m] = () => b;
  b.eq = (c: string, v: unknown) => { q.filters.push([c, v]); return b; };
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
const loadReport = vi.fn();
vi.mock('@/lib/report', async (orig) => ({ ...(await orig<object>()), loadReport: (...a: unknown[]) => loadReport(...a) }));
const logHrdAction = vi.fn(), logAuditAsService = vi.fn();
vi.mock('@/lib/audit/log', () => ({ logHrdAction: (...a: unknown[]) => logHrdAction(...a), logAuditAsService: (...a: unknown[]) => logAuditAsService(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { POST } from '@/app/api/mcp/hrd/route';
import { POST as POST_PEGAWAI } from '@/app/api/mcp/route';
import { GET as metadata } from '@/app/.well-known/oauth-protected-resource/[[...path]]/route';
import { connectorOf, mcpEnabled } from '@/lib/mcp/config';
import { maskName } from '@/lib/ai/summary-prompt';
import { isPublicPath } from '@/lib/supabase/middleware';
import { dropProposalKeys } from '@/lib/summary-proposals';
import { setClaudeHrdAccess } from '@/app/(app)/admin/akses/claude-actions';

const ENV = { MCP_ENABLED: 'true', MCP_CLIENT_IDS: 'claude-1', MCP_HRD_CLIENT_IDS: 'claude-hrd', NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', VERCEL_ENV: 'preview' };
const HRD = { id: 'u1', emp_code: 'H-1', name: 'Nama HRD', nickname: null, dept: 'HRD-GA', role: 'hrd', is_active: true, is_external: false, is_hrd_admin: true, hrd_sections: null as string[] | null };
const BUDI = { ...HRD, id: 'e2', emp_code: 'P-2', name: 'Budi Santoso', nickname: 'Bud', dept: 'Produksi', role: 'employee', is_hrd_admin: false };
const REPORT = {
  emp: { id: 'e2', name: BUDI.name, dept: BUDI.dept }, status: 'draft', finalScore: 80, kpiAvg: 80, s360: 80, latePenalty360: 0,
  aspects: [{ name: 'Integritas', score: 80, self: 90 }], aspectSummaries: {}, qualSummaries: {}, pdfNotes: {}, qualQuestions: ['Kekuatan?'],
  byAspect: [{ name: 'Integritas', indicators: [{ num: 1, text: 'Jujur', ratings: [4], entries: [{ rating: 4, comment: 'Budi menjadi contoh, bud sangat jujur' }] }] }],
  essays: [{ question: 'Kekuatan?', answers: ['Teliti'] }], assessors: [{ assessorName: 'NAMA-PENILAI' }],
};

function call(method: string, params: object = {}, post = POST) {
  return post(new Request('https://app.test/api/mcp/hrd', {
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
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-hrd' } } });
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  sessionUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  queries.length = 0;
  tables = {
    employees: [HRD, BUDI],
    mcp_access: [{ employee_id: 'u1', can_write: false, hrd_access: true, hrd_can_write: true }],
    periods: [{ id: 'p4', label: 'Q4 2026', has_360: true, status: 'active', assessment_deadline: null }],
    assessments: [{ assessor_id: 'u1', target_id: 'e2', status: 'submitted' }, { assessor_id: 'e2', target_id: 'e2', status: 'submitted' }, { assessor_id: 'e2', target_id: 'u1', status: 'invalidated' }],
    mappings: [{ assessor_id: 'u1', target_id: 'e2' }, { assessor_id: 'e2', target_id: 'e2' }, { assessor_id: 'e2', target_id: 'u1' }],
    culture_aspects: [{ name: 'Integritas' }], qualitative_questions: [{ text: 'Kekuatan?' }], final_reports: [], summary_proposals: [],
  };
  loadReport.mockResolvedValue(REPORT);
});
afterEach(() => vi.unstubAllEnvs());

describe('gerbang', () => {
  it('mati bila client HRD kosong atau sama dengan client pegawai; konektor pegawai tetap jalan', () => {
    expect(mcpEnabled(ENV, 'hrd')).toBe(true);
    for (const id of ['', 'claude-1']) {
      expect(mcpEnabled({ ...ENV, MCP_HRD_CLIENT_IDS: id }, 'hrd'), id).toBe(false);
      expect(mcpEnabled({ ...ENV, MCP_HRD_CLIENT_IDS: id })).toBe(true);
    }
    expect(mcpEnabled({ ...ENV, VERCEL_ENV: 'production' }, 'hrd')).toBe(false);
    expect([connectorOf('claude-1', ENV), connectorOf('claude-hrd', ENV), connectorOf('lain', ENV)]).toEqual(['pegawai', 'hrd', null]);
  });
  it('token tidak bisa dipakai silang antar konektor', async () => {
    expect((await call('tools/list', {}, POST_PEGAWAI)).status).toBe(401);
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-1' } } });
    const res = await call('tools/list');
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource/api/mcp/hrd');
    const meta = await metadata(new Request('https://app.test/.well-known/oauth-protected-resource/api/mcp/hrd')).json();
    expect(meta.resource).toBe('https://app.test/api/mcp/hrd');
    expect(isPublicPath('/api/mcp/hrd')).toBe(true);
    expect(isPublicPath('/api/mcp/lain')).toBe(false);
  });
  it('ditolak: akses HRD belum diberi, izin HRD dicabut, bagian Laporan tidak termasuk, atau nonaktif', async () => {
    tables.mcp_access = [{ employee_id: 'u1', can_write: true, hrd_access: false }];
    expect((await call('tools/list')).status).toBe(403);
    tables.mcp_access = [{ employee_id: 'u1', hrd_access: true, hrd_can_write: true }];
    for (const o of [{ role: 'employee', is_hrd_admin: false }, { hrd_sections: ['pegawai'] }, { is_active: false }]) {
      tables.employees = [{ ...HRD, ...o }];
      expect((await call('tools/list')).status, JSON.stringify(o)).toBe(403);
    }
    expect(loadReport).not.toHaveBeenCalled();
  });
  it('alat mengikuti izin: Tulis dan bagian Progress', async () => {
    expect(await toolNames()).toEqual(['progress_360', 'daftar_belum_diringkas', 'bahan_ringkasan', 'simpan_usulan_ringkasan']);
    tables.mcp_access = [{ employee_id: 'u1', can_write: true, hrd_access: true, hrd_can_write: false }];
    tables.employees = [{ ...HRD, hrd_sections: ['laporan'] }];
    expect(await toolNames()).toEqual(['daftar_belum_diringkas', 'bahan_ringkasan']);
    await runTool('simpan_usulan_ringkasan', { kode: 'P-2', jenis: 'aspek', usulan: [{ kunci: 'Integritas', ringkasan: 'x' }] });
    expect(writes('summary_proposals')).toEqual([]);
  });
});

describe('alat baca', () => {
  it('progress per divisi tanpa nama; penilaian yang dibatalkan tidak dihitung', async () => {
    const r = await answer('progress_360');
    expect(r.total).toEqual({ penilaian_wajib: 2, selesai: 2 });
    expect(r.per_divisi).toHaveLength(2);
    expect(JSON.stringify(r)).not.toMatch(/Budi|Nama HRD/);
  });
  it('daftar: hanya yang ada penilaian orang lain, belum Final, dan belum lengkap', async () => {
    const r = await answer('daftar_belum_diringkas');
    expect(r.laporan).toEqual([expect.objectContaining({ kode: 'P-2', penilaian_masuk: 1, belum_diisi: { aspek: 1, pertanyaan: 1, kesimpulan: 1 }, link: 'https://app.test/laporan/e2' })]);
    expect(JSON.stringify(r)).not.toContain('Budi');
    tables.final_reports = [{ employee_id: 'e2', status: 'finalized', content: {} }];
    expect((await answer('daftar_belum_diringkas')).jumlah).toBe(0);
    tables.final_reports = [{ employee_id: 'e2', status: 'draft', content: { aspectSummaries: { Integritas: 'x' }, qualSummaries: { 'Kekuatan?': 'x' }, pdfNotes: { Kesimpulan: 'x' } } }];
    expect((await answer('daftar_belum_diringkas')).jumlah).toBe(0);
  });
  it('bahan: anonim, nama pegawai disamarkan, tanpa nama penilai', async () => {
    for (const jenis of ['aspek', 'pertanyaan', 'kesimpulan']) {
      const text = (await runTool('bahan_ringkasan', { kode: 'P-2', jenis })).content[0].text;
      expect(text, jenis).toContain('[pegawai] menjadi contoh, [pegawai] sangat jujur');
      expect(text, jenis).not.toMatch(/Budi|NAMA-PENILAI/);
    }
    expect(await answer('bahan_ringkasan', { kode: 'P-2', jenis: 'aspek' })).toMatchObject({ kunci: ['Integritas'], aturan_penulisan: expect.stringContaining('ANONIMITAS') });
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
  const save = (o: object = {}) => runTool('simpan_usulan_ringkasan', { kode: 'P-2', jenis: 'aspek', usulan: [{ kunci: 'Integritas', ringkasan: 'Bagus' }], ...o });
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
  it('kunci yang sudah ditinjau dibuang, sisanya tetap', async () => {
    tables.summary_proposals = [{ employee_id: 'e2', period_id: 'p4', kind: 'aspect', items: { A: '1', B: '2' }, created_by: null, updated_at: 'x' }];
    const key = { employeeId: 'e2', periodId: 'p4', kind: 'aspect' as const };
    await dropProposalKeys({ from } as never, key, ['A']);
    await dropProposalKeys({ from } as never, key, ['A', 'B']);
    expect(writes('summary_proposals')).toMatchObject([{ op: 'update', payload: { items: { B: '2' } } }, { op: 'delete' }]);
  });
});

it('akses konektor HRD: hanya HRD penuh, hanya untuk pemegang izin HRD', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const target = (o: object) => { tables.employees = [HRD, { ...BUDI, id, ...o }]; };
  tables.mcp_access = [{ employee_id: id }];
  target({});
  expect((await setClaudeHrdAccess({ employeeId: id, allow: true })).ok).toBe(false);
  expect(await setClaudeHrdAccess({ employeeId: id, allow: false })).toEqual({ ok: true });
  target({ is_hrd_admin: true });
  expect(await setClaudeHrdAccess({ employeeId: id, allow: true })).toEqual({ ok: true });
  expect(writes('mcp_access').map((w) => w.payload)).toEqual([{ hrd_access: false, hrd_can_write: false }, { hrd_access: true, hrd_can_write: false }]);
  tables.employees = [{ ...HRD, hrd_sections: ['laporan'] }, { ...BUDI, id, is_hrd_admin: true }];
  expect((await setClaudeHrdAccess({ employeeId: id, allow: true })).ok).toBe(false);
});

it('samaran nama hanya untuk kata utuh', () => {
  expect(maskName('Adi menjadi teladan. ADI, adi!', 'Adi Putra')).toBe('[pegawai] menjadi teladan. [pegawai], [pegawai]!');
});
