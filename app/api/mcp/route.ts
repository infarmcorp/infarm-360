import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticateMcp } from '@/lib/mcp/auth';
import { mcpEnabled, MCP_PATH, RESOURCE_METADATA_PATH } from '@/lib/mcp/config';
import { MCP_MAX_BODY, mcpSwitchOn, overRateLimit, SWITCH_OFF } from '@/lib/mcp/guard';
import { createMcpServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Batas waktu satu permintaan (alat sendiri dibatasi 25 detik, lib/mcp/guard.ts). */
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

/**
 * Pintu MCP. Tanpa sesi pengguna di proxy → memeriksa token sendiri (lib/mcp/auth.ts), lalu pengaman lib/mcp/guard.ts:
 * saklar darurat, batas permintaan per menit, satu permintaan per kiriman, dan ukuran kiriman.
 */
export async function POST(req: Request): Promise<Response> {
  if (!mcpEnabled()) return new Response('Not found', { status: 404 });
  const origin = new URL(req.url).origin;
  const auth = await authenticateMcp(req);
  if (!auth.ok) {
    const headers: Record<string, string> = {};
    if (auth.status === 401) headers['WWW-Authenticate'] = `Bearer resource_metadata="${origin}${RESOURCE_METADATA_PATH}${MCP_PATH}"`;
    return fail(auth.status, auth.error, headers);
  }

  let limited: boolean;
  try {
    if (!(await mcpSwitchOn())) return fail(503, SWITCH_OFF);
    limited = await overRateLimit(auth.actor.id);
  } catch {
    return fail(503, 'Gagal memeriksa akun');
  }
  if (limited) return fail(429, 'Terlalu banyak permintaan. Tunggu satu menit lalu coba lagi.', { 'Retry-After': '60' });

  const raw = await req.text();
  if (raw.length > MCP_MAX_BODY) return fail(413, 'Permintaan terlalu besar');
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return fail(400, 'Permintaan tidak valid'); }
  // Kiriman bertumpuk (banyak permintaan sekaligus) ditolak: satu permintaan = satu hitungan batas.
  if (Array.isArray(body)) return fail(400, 'Kirim satu permintaan per kiriman');

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createMcpServer(auth.actor, origin).connect(transport);
  const res = await transport.handleRequest(req, { parsedBody: body });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/** Tanpa sesi: tak ada aliran GET maupun penutupan sesi. */
function notAllowed(): Response {
  return new Response(null, { status: mcpEnabled() ? 405 : 404, headers: { Allow: 'POST' } });
}
export { notAllowed as GET, notAllowed as DELETE };
