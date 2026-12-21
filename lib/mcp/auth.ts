import { createClient as createSupabase } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/server';
import { mcpClientIds } from './config';

export type McpActor = { id: string };
export type McpAuth = { ok: true; actor: McpActor } | { ok: false; status: 401 | 403 | 503; error: string };

/**
 * Siapa pemanggil alat MCP. Identitas HANYA dari token (`sub`), tak pernah dari argumen alat.
 * Urutan: tanda tangan JWT → client OAuth dikenal → sesi masih hidup di server Auth (menangkap akses yang
 * sudah diputus) → pegawai aktif & internal. Gagal membaca = ditolak.
 */
export async function authenticateMcp(req: Request): Promise<McpAuth> {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return { ok: false, status: 401, error: 'Belum login' };

  const auth = createSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth;
  // getClaims MELEMPAR error untuk token yang bukan JWT → perlakukan sebagai tidak berlaku, bukan galat 500.
  const claims = await auth.getClaims(token).then((r) => r.data?.claims, () => undefined);
  // Token sesi login biasa (tanpa client_id) juga ditolak: hanya token milik client yang terdaftar.
  if (!claims?.sub || typeof claims.client_id !== 'string' || !mcpClientIds().includes(claims.client_id)) {
    return { ok: false, status: 401, error: 'Token tidak berlaku' };
  }
  const { data: { user } } = await auth.getUser(token);
  if (!user || user.id !== claims.sub) return { ok: false, status: 401, error: 'Akses sudah berakhir atau diputus' };

  const emp = await activeEmployee(user.id);
  if (emp === 'error') return { ok: false, status: 503, error: 'Gagal memeriksa akun' };
  if (!emp) return { ok: false, status: 403, error: 'Akun tidak aktif atau tidak berhak memakai koneksi ini' };
  return { ok: true, actor: { id: user.id } };
}

/** Pegawai aktif & bukan penilai eksternal (eksternal tak punya laporan). */
export async function activeEmployee(userId: string): Promise<{ name: string } | null | 'error'> {
  const { data, error } = await createAdminClient().from('employees')
    .select('name, is_active, is_external').eq('id', userId).maybeSingle();
  if (error) return 'error';
  return data?.is_active === true && data.is_external !== true ? { name: data.name } : null;
}
