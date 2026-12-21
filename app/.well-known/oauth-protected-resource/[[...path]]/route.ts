import { mcpEnabled, resourceMetadata } from '@/lib/mcp/config';

export const dynamic = 'force-dynamic';

/** Petunjuk login untuk Claude (RFC 9728). Publik: hanya alamat, tanpa data. */
export function GET(req: Request): Response {
  if (!mcpEnabled()) return new Response('Not found', { status: 404 });
  return Response.json(resourceMetadata(new URL(req.url).origin), { headers: { 'Cache-Control': 'no-store' } });
}
