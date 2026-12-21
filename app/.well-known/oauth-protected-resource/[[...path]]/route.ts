import { mcpEnabled, MCP_PATHS, resourceMetadata } from '@/lib/mcp/config';

export const dynamic = 'force-dynamic';

/** Petunjuk login untuk Claude (RFC 9728). Publik: hanya alamat, tanpa data. */
export function GET(req: Request): Response {
  const url = new URL(req.url);
  const connector = url.pathname.endsWith(MCP_PATHS.hrd) ? 'hrd' : 'pegawai';
  if (!mcpEnabled(process.env, connector)) return new Response('Not found', { status: 404 });
  return Response.json(resourceMetadata(url.origin, connector), { headers: { 'Cache-Control': 'no-store' } });
}
