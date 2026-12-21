import { mcpRoute } from '@/lib/mcp/http';
import { createMcpServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Konektor pegawai: data milik pengguna sendiri. */
const { POST, notAllowed } = mcpRoute('pegawai', createMcpServer);
export { POST, notAllowed as GET, notAllowed as DELETE };
