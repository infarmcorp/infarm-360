/**
 * Koneksi Claude (MCP), HANYA dev/staging.
 *
 * GERBANG (gagal tertutup, pola sama dengan `aiSummaryEnabled`): MCP_ENABLED harus 'true', client terisi,
 * bukan VERCEL_ENV production, dan bukan database production. Mati = semua route MCP menjawab 404.
 *
 * DUA KONEKTOR dengan client OAuth berbeda: 'pegawai' (data diri sendiri) dan 'hrd' (bahan & usulan ringkasan, akun
 * Claude kantor). Token satu konektor tak berlaku di konektor lain, jadi konektor pegawai tak pernah memuat alat HRD.
 */
const PROD_SUPABASE_REF = 'beajoczjpywozavatzmf';
type Env = Record<string, string | undefined>;
export type Connector = 'pegawai' | 'hrd';

const list = (raw: string | undefined) => (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** Client OAuth yang dikenal (dipisah koma). Client yang terdaftar di keduanya dianggap milik konektor pegawai. */
export function mcpClientIds(env: Env = process.env, connector: Connector = 'pegawai'): string[] {
  const own = list(env.MCP_CLIENT_IDS);
  return connector === 'pegawai' ? own : list(env.MCP_HRD_CLIENT_IDS).filter((id) => !own.includes(id));
}

export function connectorOf(clientId: string, env: Env = process.env): Connector | null {
  return (['pegawai', 'hrd'] as const).find((c) => mcpClientIds(env, c).includes(clientId)) ?? null;
}

export function mcpEnabled(env: Env = process.env, connector: Connector = 'pegawai'): boolean {
  if (env.MCP_ENABLED !== 'true' || mcpClientIds(env, connector).length === 0) return false;
  if (env.VERCEL_ENV === 'production') return false;
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return !!url && !url.includes(PROD_SUPABASE_REF);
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

export const MCP_PATHS: Record<Connector, string> = { pegawai: '/api/mcp', hrd: '/api/mcp/hrd' };
export const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource';

/** Metadata RFC 9728: memberi tahu Claude tempat login (OAuth Server Supabase). */
export function resourceMetadata(origin: string, connector: Connector, env: Env = process.env) {
  return {
    resource: `${origin}${MCP_PATHS[connector]}`,
    authorization_servers: [`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`],
    bearer_methods_supported: ['header'],
    scopes_supported: ['email'],
  };
}
