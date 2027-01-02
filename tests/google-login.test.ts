import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeClient, type QResult } from './helpers/mock-supabase';

const jar = new Map<string, string>();
const store = { get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined), delete: vi.fn((n: string) => { jar.delete(n); }) };
vi.mock('next/headers', () => ({ cookies: async () => store }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(async () => {}) }));

import { createAdminClient, createClient } from '@/lib/supabase/server';
import { GET } from '@/app/auth/google/route';
import { updateEmployee } from '@/app/(app)/admin/pegawai/actions';
import { googleErrorMessage, googleErrorOf, googleLoginReady, hasStaleGoogle } from '@/lib/auth/google-login';

const EMP = '11111111-1111-1111-1111-111111111111';
const google = (email?: string) => ({ provider: 'google', identity_data: email ? { email } : {} });
const auth = { exchangeCodeForSession: vi.fn(), signOut: vi.fn(async () => ({ error: null })) };

beforeEach(() => { vi.clearAllMocks(); jar.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('aturan', () => {
  it('hasStaleGoogle: email Google harus sama dengan email akun', () => {
    expect(hasStaleGoogle([google('Sari@X.id')], 'sari@x.id')).toBe(false);
    expect(hasStaleGoogle([{ provider: 'email', identity_data: { email: 'lama@x.id' } }], 'sari@x.id')).toBe(false);
    expect(hasStaleGoogle(undefined, 'sari@x.id')).toBe(false);
    expect(hasStaleGoogle([google('lama@x.id')], 'sari@x.id')).toBe(true);
    expect(hasStaleGoogle([google()], 'sari@x.id')).toBe(true);
    expect(hasStaleGoogle([google('sari@x.id')], null)).toBe(true);
  });
  it('galat Supabase → pesan', () => {
    const of = (q: string) => googleErrorOf(new URLSearchParams(q));
    expect(of('code=x')).toBeNull();
    expect(of('error=access_denied&error_code=signup_disabled')).toBe('ditolak');
    expect(of('error=access_denied&error_code=user_banned')).toBe('ditolak');
    expect(of('error=access_denied')).toBe('batal');
    expect(of('error=server_error&error_code=unexpected_failure')).toBe('gagal');
    expect(googleErrorMessage('ditolak')).toContain('minta HRD');
    for (const c of [undefined, 'toString', '<b>']) expect(googleErrorMessage(c)).toBeNull();
  });
  it('tombol hanya bila Google aktif DAN pendaftaran akun baru dimatikan', async () => {
    const settings = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })));
    settings({ external: { google: true }, disable_signup: true });
    expect(await googleLoginReady()).toBe(true);
    for (const b of [{ external: { google: true }, disable_signup: false }, { external: { google: false }, disable_signup: true }, {}]) {
      settings(b);
      expect(await googleLoginReady(), JSON.stringify(b)).toBe(false);
    }
    settings({ external: { google: true }, disable_signup: true }, false);
    expect(await googleLoginReady()).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('mati'); }));
    expect(await googleLoginReady()).toBe(false);
  });
});

describe('/auth/google', () => {
  function setup(user: object | null, employee: QResult = { data: { is_active: true } }) {
    auth.exchangeCodeForSession.mockResolvedValue(user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'x' } });
    vi.mocked(createClient).mockResolvedValue({ auth } as never);
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ tables: { employees: [employee] } }) as never);
  }
  const go = async (q = 'code=abc') => (await GET(new Request(`https://app.test/auth/google?${q}`))).headers.get('location');
  const USER = { id: EMP, email: 'sari@x.id', identities: [google('sari@x.id')] };

  it('pegawai aktif → tujuan semula, mode kembali ke posisi asli', async () => {
    setup(USER);
    jar.set('google_next', encodeURIComponent('/penilaian?tab=a')); jar.set('hrd_mode', 'admin');
    expect(await go()).toBe('https://app.test/penilaian?tab=a');
    expect(jar.size).toBe(0);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it('tujuan admin / alamat luar / cookie rusak → gerbang', async () => {
    for (const n of ['/admin/dashboard', '//evil.com', '%E0%A4%A']) {
      setup(USER);
      jar.set('google_next', n);
      expect(await go(), n).toBe('https://app.test/');
    }
  });
  it('bukan pegawai, nonaktif, Gmail lama, gagal baca → sesi ditutup', async () => {
    for (const [user, emp, code] of [
      [USER, { data: null }, 'ditolak'],
      [USER, { data: { is_active: false } }, 'ditolak'],
      [{ ...USER, identities: [google('lama@x.id')] }, undefined, 'ditolak'],
      [USER, { error: { message: 'db' } }, 'gagal'],
    ] as [object, QResult | undefined, string][]) {
      setup(user, emp);
      auth.signOut.mockClear();
      expect(await go()).toBe(`https://app.test/login?google=${code}`);
      expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    }
  });
  it('ditolak Google / tanpa kode / kode salah → tak ada sesi, tujuan tetap dibawa', async () => {
    setup(null);
    jar.set('google_next', encodeURIComponent('/penilaian'));
    expect(await go('error=access_denied&error_code=signup_disabled')).toBe('https://app.test/login?google=ditolak&next=%2Fpenilaian');
    expect(await go('')).toBe('https://app.test/login?google=gagal');
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(await go()).toBe('https://app.test/login?google=gagal');
  });
});

describe('HRD mengganti email pegawai', () => {
  const rpc = vi.fn();
  const updateUserById = vi.fn(async () => ({ error: null }));
  function setup(email: string, identities: object[]) {
    vi.mocked(createClient).mockResolvedValue(Object.assign(makeClient({ user: { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }, tables: {
      employees: [{ data: { role: 'hrd', is_hrd_admin: false, hrd_sections: null } }, { data: { is_hrd_admin: false, dept: 'Sales' } }, { error: null }],
    } }), { rpc: async () => ({ data: null, error: null }) }) as never);
    vi.mocked(createAdminClient).mockReturnValue({ rpc, auth: { admin: { getUserById: async () => ({ data: { user: { email, identities } } }), updateUserById } } } as never);
  }
  const save = () => updateEmployee({ id: EMP, name: 'Sari', empCode: 'EMP010', dept: 'Sales', role: 'employee', email: 'baru@x.id', spvId: null });

  it('Gmail lama dilepas sesudah email diganti', async () => {
    rpc.mockResolvedValue({ error: null });
    setup('lama@x.id', [google('lama@x.id')]);
    expect((await save()).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('unlink_google_login', { p_user: EMP });
    expect(updateUserById.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
  });
  it('gagal melepas → HRD diberi tahu, dan menyimpan lagi mencoba ulang', async () => {
    rpc.mockResolvedValue({ error: { code: 'PGRST202' } });
    setup('baru@x.id', [google('lama@x.id')]);
    const r = await save();
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('belum terlepas');
    expect(updateUserById).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('tanpa akun Google, atau Google sudah cocok → fungsi database tak dipanggil', async () => {
    for (const ids of [[], [google('baru@x.id')]]) { setup('baru@x.id', ids); expect((await save()).ok).toBe(true); }
    expect(rpc).not.toHaveBeenCalled();
  });
  it('fungsi 0073 hanya untuk service_role', () => {
    const sql = readFileSync('supabase/migrations/0073_unlink_google_login.sql', 'utf8');
    expect(sql).toMatch(/revoke all on function public\.unlink_google_login\(uuid\) from public, anon, authenticated;/);
    expect(sql).toMatch(/set search_path = ''/);
  });
});
