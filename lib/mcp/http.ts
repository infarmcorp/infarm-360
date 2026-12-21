import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticateMcp, type McpActor } from './auth';
import { mcpEnabled, MCP_PATHS, RESOURCE_METADATA_PATH, type Connector } from './config';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Pintu satu konektor. Tanpa sesi pengguna di proxy → memeriksa token sendiri (lib/mcp/auth.ts). */
export function mcpRoute(connector: Connector, createServer: (actor: McpActor, origin: string) => McpServer) {
  async function POST(req: Request): Promise<Response> {
    if (!mcpEnabled(process.env, connector)) return new Response('Not found', { status: 404 });
    const origin = new URL(req.url).origin;
    const auth = await authenticateMcp(req, connector);
    if (!auth.ok) {
      const headers: Record<string, string> = { ...NO_STORE };
      if (auth.status === 401) headers['WWW-Authenticate'] = `Bearer resource_metadata="${origin}${RESOURCE_METADATA_PATH}${MCP_PATHS[connector]}"`;
      return Response.json({ error: auth.error }, { status: auth.status, headers });
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await createServer(auth.actor, origin).connect(transport);
    const res = await transport.handleRequest(req);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
  /** Tanpa sesi: tak ada aliran GET maupun penutupan sesi. */
  function notAllowed(): Response {
    return new Response(null, { status: mcpEnabled(process.env, connector) ? 405 : 404, headers: { Allow: 'POST' } });
  }
  return { POST, notAllowed };
}
