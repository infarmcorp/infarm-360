import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const auth = { getClaims: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }));

let employee: { data: unknown; error: unknown };
const employeeEq = vi.fn();
const oauth = { getAuthorizationDetails: vi.fn(), approveAuthorization: vi.fn(), denyAuthorization: vi.fn() };
const sessionUser = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: (c: string, v: string) => { employeeEq(c, v); return { maybeSingle: async () => employee }; } }) }),
  }),
  createClient: async () => ({ auth: { getUser: sessionUser, oauth } }),
}));
const finalizedPeriods = vi.fn();
vi.mock('@/lib/dev-plan-server', () => ({ finalizedPeriods: (...a: unknown[]) => finalizedPeriods(...a) }));

import { POST, GET } from '@/app/api/mcp/route';
import { GET as metadata } from '@/app/.well-known/oauth-protected-resource/[[...path]]/route';
import { decideConsent } from '@/app/oauth/consent/actions';
import { isClaudeCallback, mcpEnabled } from '@/lib/mcp/config';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const ENV = { MCP_ENABLED: 'true', MCP_CLIENT_IDS: 'claude-1', NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k', VERCEL_ENV: 'preview' };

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
  employee = { data: { name: 'A', is_active: true, is_external: false }, error: null };
  finalizedPeriods.mockResolvedValue([{ id: 'p3', label: 'Q3 2026' }, { id: 'p2', label: 'Q2 2026' }]);
});
afterEach(() => vi.unstubAllEnvs());

describe('gerbang mcpEnabled (gagal tertutup)', () => {
  it('hanya aktif di dev/staging dengan saklar & client terisi', () => {
    expect(mcpEnabled(ENV)).toBe(true);
    for (const o of [{ MCP_ENABLED: undefined }, { MCP_ENABLED: '1' }, { MCP_CLIENT_IDS: ' , ' }, { VERCEL_ENV: 'production' },
      { NEXT_PUBLIC_SUPABASE_URL: 'https://beajoczjpywozavatzmf.supabase.co' }, { NEXT_PUBLIC_SUPABASE_URL: undefined }]) {
      expect(mcpEnabled({ ...ENV, ...o }), JSON.stringify(o)).toBe(false);
    }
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
    expect(finalizedPeriods).not.toHaveBeenCalled();
  });
});

describe('alat', () => {
  it('semua alat hanya baca dan tidak menerima argumen identitas', async () => {
    const { result } = await (await call('tools/list')).json();
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(['daftar_kuartal']);
    for (const t of result.tools) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(Object.keys(t.inputSchema.properties ?? {})).toEqual([]);
    }
  });
  it('id pegawai selalu dari token walau argumen menyebut orang lain', async () => {
    const res = await call('tools/call', { name: 'daftar_kuartal', arguments: { employee_id: 'u2' } });
    const { result } = await res.json();
    expect(JSON.parse(result.content[0].text)).toEqual({ kuartal: ['Q3 2026', 'Q2 2026'] });
    expect(finalizedPeriods).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('galat database tak bocor ke Claude', async () => {
    finalizedPeriods.mockRejectedValue(new Error('rahasia tabel'));
    const text = await (await call('tools/call', { name: 'daftar_kuartal', arguments: {} })).text();
    expect(text).toContain('Gagal membaca data');
    expect(text).not.toContain('rahasia');
  });
});

describe('persetujuan', () => {
  const details = (o: object = {}) => ({ data: { authorization_id: 'a1', redirect_uri: CALLBACK, client: { id: 'claude-1', name: 'Claude' }, user: { id: 'u1' }, scope: 'email', ...o }, error: null });
  it('alamat balik harus persis milik Claude', () => {
    expect(isClaudeCallback(`${CALLBACK}?code=x`)).toBe(true);
    for (const u of ['https://claude.ai.jahat.com/api/mcp/auth_callback', 'http://claude.ai/api/mcp/auth_callback', 'https://claude.ai@jahat.com/api/mcp/auth_callback', 'https://claude.ai/lain', 'x']) expect(isClaudeCallback(u), u).toBe(false);
  });
  it('setuju / tolak memanggil jalur yang benar', async () => {
    oauth.getAuthorizationDetails.mockResolvedValue(details());
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?code=1` }, error: null });
    oauth.denyAuthorization.mockResolvedValue({ data: { redirect_url: `${CALLBACK}?error=access_denied` }, error: null });
    expect(await decideConsent({ authorizationId: 'a1', approve: true })).toEqual({ ok: true, url: `${CALLBACK}?code=1` });
    expect(oauth.denyAuthorization).not.toHaveBeenCalled();
    expect(await decideConsent({ authorizationId: 'a1', approve: false })).toEqual({ ok: true, url: `${CALLBACK}?error=access_denied` });
    expect(oauth.approveAuthorization).toHaveBeenCalledTimes(1);
  });
  it('client lain, alamat lain, akun lain, tanpa sesi, atau nonaktif → tidak pernah disetujui', async () => {
    for (const o of [{ client: { id: 'lain', name: 'X' } }, { redirect_uri: 'https://jahat.com/cb' }, { user: { id: 'u2' } }]) {
      oauth.getAuthorizationDetails.mockResolvedValue(details(o));
      expect((await decideConsent({ authorizationId: 'a1', approve: true })).ok).toBe(false);
    }
    oauth.getAuthorizationDetails.mockResolvedValue(details());
    employee = { data: { name: 'A', is_active: false, is_external: false }, error: null };
    expect((await decideConsent({ authorizationId: 'a1', approve: true })).ok).toBe(false);
    sessionUser.mockResolvedValue({ data: { user: null } });
    expect((await decideConsent({ authorizationId: 'a1', approve: true })).ok).toBe(false);
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
  });
});

it('tabel baru sesudah 0067 wajib memasang pagar token OAuth', () => {
  const dir = 'supabase/migrations/';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql') && n > '0067_z')) {
    const sql = readFileSync(dir + f, 'utf8');
    if (/create table/i.test(sql)) expect(sql, f).toContain('no_oauth_token');
  }
});
