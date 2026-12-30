/** Menjalankan route MCP ASLI (app/api/mcp) di atas data rekaan. Alamat per kasus: /<id kasus>/mcp, data tiap kasus terpisah. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { current, DB_URL, installFakeDb, type Store } from './db-tiruan';
import { buildSeed } from './seed';

export const CLIENT_ID = 'client-uji';
const DROP = new Set(['host', 'connection', 'content-length']);

export async function startMcp() {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: DB_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'kunci-uji', SUPABASE_SERVICE_ROLE_KEY: 'kunci-uji',
    MCP_ENABLED: 'true', MCP_CLIENT_IDS: CLIENT_ID, NEXT_PUBLIC_SITE_URL: 'https://uji.invalid',
  });
  installFakeDb();
  const route = await import('../app/api/mcp/route');
  const stores = new Map<string, Store>();
  const storeOf = (id: string) => {
    let s = stores.get(id);
    if (!s) stores.set(id, (s = { tables: buildSeed(), writes: [], problems: [] }));
    return s;
  };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const m = /^\/([\w-]+)\/mcp$/.exec(req.url ?? '');
    if (!m || req.method !== 'POST') { res.writeHead(m ? 405 : 404).end(); return; }
    const headers = Object.entries(req.headers).filter((h): h is [string, string] => typeof h[1] === 'string' && !DROP.has(h[0]));
    const out = await current.run(storeOf(m[1]), () =>
      route.POST(new Request('https://uji.invalid/api/mcp', { method: 'POST', headers, body: Buffer.concat(chunks) })));
    res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return { url: (id: string) => `http://127.0.0.1:${port}/${id}/mcp`, storeOf, close: () => server.close() };
}
