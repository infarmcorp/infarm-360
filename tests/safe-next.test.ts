import { describe, it, expect } from 'vitest';
import { afterLoginPath, safeNext } from '@/lib/safe-next';

describe('afterLoginPath — tujuan setelah login', () => {
  it('rute admin → gerbang (mode posisi asli); lainnya tetap; alamat luar ditolak', () => {
    expect(afterLoginPath('/admin/dashboard')).toBe('/');
    expect(afterLoginPath('/penilaian?x=1')).toBe('/penilaian?x=1');
    expect(afterLoginPath('//evil.com')).toBe('/');
    expect(afterLoginPath(undefined)).toBe('/');
  });
});

describe('safeNext — cegah open redirect', () => {
  it('terima jalur internal', () => {
    expect(safeNext('/penilaian')).toBe('/penilaian');
    expect(safeNext('/auth/perbarui-sandi')).toBe('/auth/perbarui-sandi');
    expect(safeNext('/laporan?tab=a')).toBe('/laporan?tab=a');
  });
  it('tolak alamat eksternal & bentuk samaran', () => {
    for (const v of ['//evil.com', '/\\evil.com', 'https://evil.com', 'evil.com', '/\tevil', '/a\\b', '', null, undefined]) {
      expect(safeNext(v)).toBe('/');
    }
  });
});
