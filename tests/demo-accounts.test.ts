import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { demoPassword, envFrom, PRODUCTION_REF, refuseProduction, STAGING_REF, stagingOnly } from '../scripts/lib/demo-accounts';
import { DEMO_USERS } from '@/lib/auth/demo-users';

/** Akun contoh: tanpa sandi di kode (repo publik) dan tak pernah dibuat di production. */
describe('akun contoh', () => {
  it('daftarnya tidak memuat sandi', () => {
    for (const u of DEMO_USERS) expect(Object.keys(u).sort()).toEqual(['dept', 'email', 'emp_code', 'name', 'role']);
    expect(readFileSync('lib/auth/demo-users.ts', 'utf8')).not.toMatch(/password\s*[:=]/i);
  });
  it('sandi kosong, contoh, atau pendek → menolak jalan tanpa menampilkan nilainya', () => {
    for (const v of [undefined, '', '   ', '<sandi>', 'pendek-123']) expect(() => demoPassword({ SEED_DEMO_PASSWORD: v })).toThrow(/SEED_DEMO_PASSWORD/);
    expect(() => demoPassword({ SEED_DEMO_PASSWORD: 'pendek-123' })).not.toThrow(/pendek-123/);
    expect(demoPassword({ SEED_DEMO_PASSWORD: ' cukup-panjang-99 ' })).toBe('cukup-panjang-99');
  });
  it('production ditolak; ganti sandi hanya di staging', () => {
    expect(() => refuseProduction(`https://${PRODUCTION_REF}.supabase.co`)).toThrow(/production/);
    expect(() => refuseProduction(undefined)).toThrow();
    expect(refuseProduction('http://127.0.0.1:1')).toBeTruthy();
    for (const u of [`https://${PRODUCTION_REF}.supabase.co`, `https://${STAGING_REF}.supabase.co.contoh.id`, 'http://127.0.0.1:1', undefined]) expect(() => stagingOnly(u)).toThrow();
    expect(stagingOnly(`https://${STAGING_REF}.supabase.co`)).toBeTruthy();
  });
  it('.env.example memuat nama variabelnya tanpa nilai', () => {
    expect(readFileSync('.env.example', 'utf8')).toMatch(/^# SEED_DEMO_PASSWORD=""\s*$/m);
  });
  it('membaca berkas env dengan atau tanpa tanda kutip', () => {
    expect(envFrom('A_1="x y"\r\nB=z\n# C=1')).toEqual({ A_1: 'x y', B: 'z' });
  });
  it('seed memeriksa pagar sebelum menyambung ke database', () => {
    const src = readFileSync('scripts/seed.ts', 'utf8');
    for (const g of ['refuseProduction(', 'demoPassword(']) expect(src.indexOf(g)).toBeGreaterThan(-1);
    expect(Math.max(src.indexOf('refuseProduction('), src.indexOf('demoPassword('))).toBeLessThan(src.indexOf('createClient(URL'));
  });
});
