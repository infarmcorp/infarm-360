import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/safe-next';

/** Logout: hapus sesi Supabase lalu kembali ke /login. `next` (opsional, jalur internal) diteruskan ke login — dipakai "Ganti akun" di persetujuan Claude. */
export async function POST(request: Request) {
  const supabase = await createClient();
  // 'local': bawaan Supabase 'global' juga mematikan sesi perangkat lain DAN sambungan Claude (sesi OAuth) akun ini.
  await supabase.auth.signOut({ scope: 'local' });
  const form = await request.formData().catch(() => null);
  const raw = form?.get('next');
  const next = safeNext(typeof raw === 'string' ? raw : null);
  const to = new URL('/login', request.url);
  if (next !== '/') to.searchParams.set('next', next);
  return NextResponse.redirect(to, { status: 303 });
}
