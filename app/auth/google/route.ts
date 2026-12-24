import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { afterLoginPath } from '@/lib/safe-next';
import { GOOGLE_NEXT_COOKIE, googleErrorOf, hasStaleGoogle, type GoogleLoginError } from '@/lib/auth/google-login';

/**
 * Balik dari login Google: tukar kode jadi sesi, lalu pastikan akunnya pegawai AKTIF dan email Google = email akun.
 * Tak lolos / gagal diperiksa → sesi langsung ditutup, kembali ke /login dengan pesan.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const store = await cookies();
  const next = afterLoginPath(readNext(store.get(GOOGLE_NEXT_COOKIE)?.value));
  store.delete(GOOGLE_NEXT_COOKIE);
  const fail = (code: GoogleLoginError) => {
    const to = new URL('/login', url.origin);
    to.searchParams.set('google', code);
    if (next !== '/') to.searchParams.set('next', next);
    return NextResponse.redirect(to);
  };

  const denied = googleErrorOf(url.searchParams);
  if (denied) return fail(denied);
  const code = url.searchParams.get('code');
  if (!code) return fail('gagal');

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return fail('gagal');

  const verdict = await checkEmployee(data.user);
  if (verdict) {
    await supabase.auth.signOut({ scope: 'local' });
    return fail(verdict);
  }
  // Sama dengan login sandi: tiap login mulai dari mode posisi asli.
  store.delete('hrd_mode');
  return NextResponse.redirect(new URL(next, url.origin));
}

async function checkEmployee(user: { id: string; email?: string; identities?: Parameters<typeof hasStaleGoogle>[0] }): Promise<GoogleLoginError | null> {
  if (hasStaleGoogle(user.identities, user.email)) return 'ditolak';
  try {
    const { data, error } = await createAdminClient().from('employees').select('is_active').eq('id', user.id).maybeSingle();
    if (error) return 'gagal';
    return data?.is_active ? null : 'ditolak';
  } catch {
    return 'gagal';
  }
}

/** Nilai cookie ditulis browser dengan encodeURIComponent; bentuk rusak → tanpa tujuan. */
function readNext(raw: string | undefined): string | undefined {
  try {
    return raw && decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}
