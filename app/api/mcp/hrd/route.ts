import { mcpRoute } from '@/lib/mcp/http';
import { createHrdMcpServer } from '@/lib/mcp/hrd-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Konektor HRD: progress, bahan ringkasan anonim, dan usulan ringkasan. */
const { POST, notAllowed } = mcpRoute('hrd', createHrdMcpServer);
export { POST, notAllowed as GET, notAllowed as DELETE };
