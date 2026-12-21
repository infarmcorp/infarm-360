import { createClient as createSupabase } from '@supabase/supabase-js';
import { mcpEligibility } from './access';
import { mcpClientIds, type Connector } from './config';

export type McpActor = { id: string; name: string; role: string; canWrite: boolean; canProgress: boolean; hasHrd: boolean };
export type McpAuth = { ok: true; actor: McpActor } | { ok: false; status: 401 | 403 | 503; error: string };

/**
 * Siapa pemanggil alat MCP. Identitas HANYA dari token (`sub`), tak pernah dari argumen alat.
 * Urutan: tanda tangan JWT → client OAuth milik konektor INI → sesi masih hidup di server Auth (menangkap akses yang
 * sudah diputus) → pegawai aktif, internal, dan diberi akses HRD. Gagal membaca = ditolak.
 */
export async function authenticateMcp(req: Request, connector: Connector): Promise<McpAuth> {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return { ok: false, status: 401, error: 'Belum login' };

  const auth = createSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth;
  // getClaims MELEMPAR error untuk token yang bukan JWT → perlakukan sebagai tidak berlaku, bukan galat 500.
  const claims = await auth.getClaims(token).then((r) => r.data?.claims, () => undefined);
  // Token sesi login biasa (tanpa client_id) juga ditolak: hanya token milik client yang terdaftar.
  if (!claims?.sub || typeof claims.client_id !== 'string' || !mcpClientIds(process.env, connector).includes(claims.client_id)) {
    return { ok: false, status: 401, error: 'Token tidak berlaku' };
  }
  const { data: { user } } = await auth.getUser(token);
  if (!user || user.id !== claims.sub) return { ok: false, status: 401, error: 'Akses sudah berakhir atau diputus' };

  const who = await mcpEligibility(user.id);
  if (!who.ok) {
    return who.reason === 'error'
      ? { ok: false, status: 503, error: 'Gagal memeriksa akun' }
      : { ok: false, status: 403, error: who.reason === 'no_access' ? 'Akses koneksi Claude belum diberikan HRD' : 'Akun tidak aktif' };
  }
  const base = { id: user.id, name: who.name, role: who.role, hasHrd: !!who.hrd };
  if (connector === 'pegawai') return { ok: true, actor: { ...base, canWrite: who.canWrite, canProgress: false } };
  if (!who.hrd) return { ok: false, status: 403, error: 'Akses konektor HRD belum diberikan' };
  return { ok: true, actor: { ...base, ...who.hrd } };
}
