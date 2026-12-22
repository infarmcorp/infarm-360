/**
 * Kartu Koneksi Claude: waktu dipakai terakhir SEJAK tersambung. null = belum dipakai, tanda Claude mungkin
 * memakai koneksi akun lain (website dan Claude bisa memegang akun berbeda). Diuji di tests/mcp-guards.test.ts.
 */
export function usedSince(lastUsed: string | null | undefined, grantedAt: string | null | undefined): string | null {
  if (!lastUsed || !grantedAt) return null;
  return Date.parse(lastUsed) >= Date.parse(grantedAt) ? lastUsed : null;
}
