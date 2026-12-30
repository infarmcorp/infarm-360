/**
 * Menyambungkan Claude WAJIB login ulang (pemilik 2026-12-22): website dan Claude bisa memegang akun berbeda, dan sesi
 * browser yang masih hidup membuat persetujuan berjalan tanpa login. Halaman persetujuan hanya dipakai bila login terakhir
 * (klaim `amr` di token sesi) belum lewat batas ini. Tanpa `amr` / bentuk tak dikenal = tidak baru (gagal tertutup).
 * Login yang dihitung: SANDI dan GOOGLE (`oauth`). Google diterima sejak 2026-12-29 (pemilik): menautkan dari website induk
 * memakai login Google, dan pengamannya diserahkan ke akun Google pegawai. Halaman persetujuan tetap tampil.
 */
export const FRESH_LOGIN_SEC = 10 * 60;
const FRESH_METHODS = ['password', 'oauth'];

export function isFreshLogin(amr: unknown, nowSec: number = Math.floor(Date.now() / 1000)): boolean {
  if (!Array.isArray(amr)) return false;
  const times = amr
    .map((e) => (e && typeof e === 'object' && FRESH_METHODS.includes(String((e as { method?: unknown }).method)) ? (e as { timestamp?: unknown }).timestamp : undefined))
    .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
  if (!times.length) return false;
  const last = Math.max(...times);
  return last <= nowSec + 60 && nowSec - last <= FRESH_LOGIN_SEC;
}
