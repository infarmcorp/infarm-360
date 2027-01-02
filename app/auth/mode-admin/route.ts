import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { isAppAdmin } from '@/lib/auth/roles';
import { createClient } from '@/lib/supabase/server';

/**
 * Administrator Sistem (0078) tak punya posisi pegawai, jadi selalu Mode Admin. Cookie `hrd_mode` hilang tiap login atau saat
 * browser ditutup; layout & `/` mengarahkan ke sini untuk memasangnya lagi. Orang lain: tak ada yang berubah.
 */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', origin));
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (isAppAdmin(me)) (await cookies()).set('hrd_mode', 'admin', { path: '/', sameSite: 'lax', httpOnly: false });
  return NextResponse.redirect(new URL('/', origin));
}
