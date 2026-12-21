import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticateMcp } from '@/lib/mcp/auth';
import { mcpEnabled, MCP_PATH, RESOURCE_METADATA_PATH } from '@/lib/mcp/config';
import { createMcpServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Pintu MCP untuk Claude. Tanpa sesi pengguna di proxy → memeriksa token sendiri (lib/mcp/auth.ts). */
export async function POST(req: Request): Promise<Response> {
  if (!mcpEnabled()) return new Response('Not found', { status: 404 });
  const auth = await authenticateMcp(req);
  if (!auth.ok) {
    const headers: Record<string, string> = { ...NO_STORE };
    if (auth.status === 401) {
      headers['WWW-Authenticate'] = `Bearer resource_metadata="${new URL(req.url).origin}${RESOURCE_METADATA_PATH}${MCP_PATH}"`;
    }
    return Response.json({ error: auth.error }, { status: auth.status, headers });
  }
  const server = createMcpServer(auth.actor, new URL(req.url).origin);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/** Tanpa sesi: tak ada aliran GET maupun penutupan sesi. */
function notAllowed(): Response {
  return new Response(null, { status: mcpEnabled() ? 405 : 404, headers: { Allow: 'POST' } });
}
export { notAllowed as GET, notAllowed as DELETE };
