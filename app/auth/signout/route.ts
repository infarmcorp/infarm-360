import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

/** Logout: hapus sesi Supabase lalu kembali ke /login. */
export async function POST(request: Request) {
  const supabase = await createClient();
  // 'local': bawaan Supabase 'global' juga mematikan sesi perangkat lain DAN sambungan Claude (sesi OAuth) akun ini.
  await supabase.auth.signOut({ scope: 'local' });
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 });
}
