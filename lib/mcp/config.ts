/**
 * Koneksi Claude (MCP).
 *
 * GERBANG (gagal tertutup): MCP_ENABLED harus 'true' dan client terisi. Mati = semua route MCP menjawab 404. Production boleh
 * (pemilik 2026-12-30, uji coba di website live); pembatas uji coba = BLOKIR per pegawai (0076): sebelum MCP_ENABLED dinyalakan
 * di production, semua pegawai selain peserta diblokir lewat scripts/mcp-production-cek.sql bagian C.
 *
 * SATU KONEKTOR untuk semua peran (pemilik 2026-12-21): alat yang tersedia mengikuti hak akses orangnya di website.
 */
const PROD_SUPABASE_REF = 'beajoczjpywozavatzmf';
type Env = Record<string, string | undefined>;

/** Peran yang boleh memakai izin Tulis lewat Claude. Direksi belum (audit MCP temuan 17). Di sini (bukan access.ts) agar komponen layar bisa memakainya. */
export const canWriteRole = (role: string | null | undefined) => role !== 'direksi';

/** Client OAuth yang dikenal (dipisah koma). */
export function mcpClientIds(env: Env = process.env): string[] {
  return (env.MCP_CLIENT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

/** Berjalan di production: Vercel production ATAU database production (dipakai skrip pemeriksaan). */
export function mcpIsProduction(env: Env = process.env): boolean {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return env.VERCEL_ENV === 'production' || !url || url.includes(PROD_SUPABASE_REF);
}

export function mcpEnabled(env: Env = process.env): boolean {
  return env.MCP_ENABLED === 'true' && mcpClientIds(env).length > 0 && !!env.NEXT_PUBLIC_SUPABASE_URL;
}

/** Alamat balik Claude. Kode login tak pernah dikirim ke alamat lain. */
export const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];

export function isClaudeCallback(raw: string): boolean {
  try {
    const u = new URL(raw);
    return !u.username && !u.password && CLAUDE_CALLBACKS.includes(`${u.origin}${u.pathname}`);
  } catch {
    return false;
  }
}

export const MCP_PATH = '/api/mcp';
export const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource';

/** Metadata RFC 9728: memberi tahu Claude tempat login (OAuth Server Supabase). */
export function resourceMetadata(origin: string, env: Env = process.env) {
  return {
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`],
    bearer_methods_supported: ['header'],
    scopes_supported: ['email'],
  };
}
