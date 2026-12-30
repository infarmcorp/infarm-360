/**
 * Koneksi Claude (MCP).
 *
 * GERBANG (gagal tertutup): MCP_ENABLED harus 'true' dan client terisi. Di PRODUCTION (VERCEL_ENV production atau database
 * production) juga wajib MCP_PILOT terisi (pemilik 2026-12-30, uji coba di website live): daftar kode pegawai yang boleh, atau
 * "semua" yang ditulis sengaja. MCP_PILOT kosong di production = mati, jadi lupa mengisi tidak membuka konektor untuk semua orang.
 * Di dev/staging MCP_PILOT diabaikan. Mati = semua route MCP menjawab 404.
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

/** Berjalan di production: Vercel production ATAU tersambung ke database production. Alamat database kosong = dianggap production. */
export function mcpIsProduction(env: Env = process.env): boolean {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return env.VERCEL_ENV === 'production' || !url || url.includes(PROD_SUPABASE_REF);
}

/** Kata untuk membuka ke semua pegawai aktif — harus ditulis persis, agar tak terbuka tanpa sengaja. */
export const PILOT_ALL = 'semua';

/**
 * Peserta uji coba: 'all' = tanpa pembatas (dev/staging, atau production dengan MCP_PILOT=semua); daftar kode pegawai (huruf besar);
 * daftar kosong = tak seorang pun (production tanpa MCP_PILOT). "semua" yang bercampur kode lain dianggap kode biasa (bukan semua).
 */
export function mcpPilot(env: Env = process.env): 'all' | string[] {
  if (!mcpIsProduction(env)) return 'all';
  const raw = (env.MCP_PILOT ?? '').trim();
  if (raw.toLowerCase() === PILOT_ALL) return 'all';
  return raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
}

/** Pesan untuk pegawai di luar daftar uji coba (tanpa titik; pemanggil menambah tanda baca). */
export const PILOT_MESSAGE = 'Koneksi Claude sedang uji coba terbatas dan belum dibuka untuk akun ini';

export const inPilot = (empCode: string | null | undefined, env: Env = process.env): boolean => {
  const p = mcpPilot(env);
  return p === 'all' || (!!empCode && p.includes(empCode.trim().toUpperCase()));
};

export function mcpEnabled(env: Env = process.env): boolean {
  if (env.MCP_ENABLED !== 'true' || mcpClientIds(env).length === 0) return false;
  const pilot = mcpPilot(env);
  return pilot === 'all' || pilot.length > 0;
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
