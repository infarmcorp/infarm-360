import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

type SetAll = (c: { name: string; value: string; options?: object }[], h: Record<string, string>) => void;
const auth = { getClaims: vi.fn(), getUser: vi.fn() };
let capturedSetAll: SetAll | null = null;
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_u: string, _k: string, opts: { cookies: { setAll: SetAll } }) => {
    capturedSetAll = opts.cookies.setAll;
    return { auth };
  },
}));

import { isPublicPath, updateSession } from '@/lib/supabase/middleware';

/**
 * Daftar route tanpa cek sesi di proxy. Menambah route publik = keputusan keamanan:
 * pastikan route itu tak mengembalikan data pegawai, atau memeriksa login/haknya sendiri.
 */
describe('isPublicPath', () => {
  it('route publik yang disengaja', () => {
    for (const p of ['/', '/login', '/auth/callback', '/auth/google', '/auth/signout',
      '/api/cron/release-email', '/api/version', '/privasi', '/api/mcp', '/.well-known/oauth-protected-resource/api/mcp']) {
      expect(isPublicPath(p), p).toBe(true);
    }
    // PDF panduan lama sudah dihapus (2026-11-06): awalannya tidak boleh publik lagi.
    expect(isPublicPath('/panduan/panduan-hrd.pdf')).toBe(false);
  });

  it('/api/version dicocokkan persis, bukan awalan', () => {
    for (const p of ['/api/version/x', '/api/versions', '/api/version-data', '/api/mcp/x', '/api/mcp-lain', '/oauth/consent', '/privasi/x', '/privasi-data']) expect(isPublicPath(p), p).toBe(false);
  });

  it('halaman & API lain tetap wajib sesi', () => {
    for (const p of ['/penilaian', '/penilaian/abc', '/admin/laporan', '/laporan/abc', '/kpi', '/akun',
      '/review-hasil', '/pengembangan', '/api', '/api/other', '/maintenance']) {
      expect(isPublicPath(p), p).toBe(false);
    }
  });
});

describe('updateSession (gerbang sesi proxy)', () => {
  beforeEach(() => { auth.getClaims.mockReset(); auth.getUser.mockReset(); capturedSetAll = null; });

  it('tanpa sesi valid → redirect /login?next=', async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: new Error('no session') });
    const res = await updateSession(new NextRequest('http://localhost/admin/laporan'));
    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get('location')!);
    expect(loc.pathname).toBe('/login');
    expect(loc.searchParams.get('next')).toBe('/admin/laporan');
  });

  it('parameter alamat ikut dibawa ke login (tautan PDF, persetujuan Claude)', async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: new Error('no session') });
    const res = await updateSession(new NextRequest('http://localhost/oauth/consent?authorization_id=a1&x=2'));
    const loc = new URL(res.headers.get('location')!);
    expect([...loc.searchParams.keys()]).toEqual(['next']);
    expect(loc.searchParams.get('next')).toBe('/oauth/consent?authorization_id=a1&x=2');
  });

  it('token OAuth (client_id) dipasang sebagai cookie → bukan sesi login', async () => {
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'claude-1' } }, error: null });
    const res = await updateSession(new NextRequest('http://localhost/laporan'));
    expect(res.status).toBe(307);
  });

  it('klaim tanpa sub (bukan sesi pengguna) → redirect', async () => {
    auth.getClaims.mockResolvedValue({ data: { claims: { role: 'anon' } }, error: null });
    const res = await updateSession(new NextRequest('http://localhost/penilaian'));
    expect(res.status).toBe(307);
  });

  it('sesi valid → lolos, tanpa panggilan getUser di proxy', async () => {
    auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', role: 'authenticated' } }, error: null });
    const res = await updateSession(new NextRequest('http://localhost/penilaian'));
    expect(res.status).toBe(200);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('refresh token → cookie baru + header anti-cache ikut di respons', async () => {
    auth.getClaims.mockImplementation(async () => {
      capturedSetAll!([{ name: 'sb-x-auth-token', value: 'baru', options: { path: '/' } }],
        { 'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0' });
      return { data: { claims: { sub: 'u1' } }, error: null };
    });
    const res = await updateSession(new NextRequest('http://localhost/kpi'));
    expect(res.status).toBe(200);
    expect(res.cookies.get('sb-x-auth-token')?.value).toBe('baru');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('route publik tak menyentuh Supabase', async () => {
    const res = await updateSession(new NextRequest('http://localhost/api/version'));
    expect(res.status).toBe(200);
    expect(auth.getClaims).not.toHaveBeenCalled();
  });
});
