/**
 * Login Google (masa transisi, pemilik 2026-12-24): pintu KEDUA ke akun yang sama, login sandi tetap ada. Tanpa saklar
 * aplikasi: tombol muncul sendiri bila Google aktif di Supabase (`googleLoginReady`). Aktivasi: TEKNIS.md §3.6.
 * Supabase menyambungkan akun Google ke akun pegawai yang emailnya sama; Gmail tak terdaftar ditolak (pendaftaran dimatikan).
 */

/**
 * Google aktif di Supabase DAN pendaftaran akun baru dimatikan (tanpa itu Gmail siapa pun membuat akun)? Dibaca dari
 * pengaturan publik Supabase Auth, disimpan 5 menit. Gagal dibaca = tombol tidak tampil; login sandi tak terpengaruh.
 */
export async function googleLoginReady(): Promise<boolean> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const s = (await res.json()) as { external?: { google?: unknown }; disable_signup?: unknown };
    return s.external?.google === true && s.disable_signup === true;
  } catch {
    return false;
  }
}

/** Alamat balik dari Google (daftarkan PERSIS di Supabase → Redirect URLs). Tujuan sesudah login dititip di cookie. */
export const GOOGLE_CALLBACK_PATH = '/auth/google';
export const GOOGLE_NEXT_COOKIE = 'google_next';

export type GoogleLoginError = 'ditolak' | 'batal' | 'gagal';

/** SATU pesan untuk email tak terdaftar, pegawai nonaktif, dan email tak cocok — tak membocorkan yang mana. */
const MESSAGES: Record<GoogleLoginError, string> = {
  ditolak: 'Akun Google ini tidak bisa dipakai. Pilih akun lain, atau minta HRD memeriksa email Anda.',
  batal: 'Login Google dibatalkan.',
  gagal: 'Login Google gagal. Coba lagi, atau masuk dengan sandi.',
};

export function googleErrorMessage(code: string | undefined): string | null {
  return code && Object.hasOwn(MESSAGES, code) ? MESSAGES[code as GoogleLoginError] : null;
}

/** Terjemahkan parameter galat dari Supabase Auth; null = tak ada galat. */
export function googleErrorOf(params: URLSearchParams): GoogleLoginError | null {
  const error = params.get('error');
  const code = params.get('error_code');
  if (!error && !code) return null;
  if (code === 'signup_disabled' || code === 'user_banned') return 'ditolak';
  if (error === 'access_denied' && !code) return 'batal';
  return 'gagal';
}

type Identity = { provider: string; identity_data?: Record<string, unknown> | null };

/**
 * Ada akun Google tersambung yang emailnya BUKAN email akun pegawai (HRD mengganti email, Gmail lama masih tersambung)?
 * Email tak terbaca = dianggap tak cocok (gagal tertutup).
 */
export function hasStaleGoogle(identities: Identity[] | null | undefined, accountEmail: string | null | undefined): boolean {
  const want = accountEmail?.trim().toLowerCase();
  return (identities ?? []).some((i) => {
    if (i.provider !== 'google') return false;
    const got = i.identity_data?.email;
    return !want || typeof got !== 'string' || got.trim().toLowerCase() !== want;
  });
}
