import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createAdminClient } from '@/lib/supabase/server';
import { finalizedPeriods } from '@/lib/dev-plan-server';
import type { McpActor } from './auth';

/**
 * Alat MCP untuk satu pemanggil (server dibuat per permintaan, tanpa sesi). Dibaca via service_role, jadi tiap
 * alat WAJIB menyaring dengan `actor.id` dan TIDAK menerima id/nama pegawai sebagai argumen.
 */
export function createMcpServer(actor: McpActor): McpServer {
  const server = new McpServer(
    { name: 'infarm-performance-appraisal', version: '0.1.0' },
    { instructions: 'Data penilaian kinerja Infarm milik pengguna yang login. Hanya baca. Jawab dalam bahasa Indonesia, pakai angka apa adanya, dan jangan mengarang data yang tidak ada.' },
  );
  server.registerTool('daftar_kuartal', {
    title: 'Daftar kuartal saya',
    description: 'Daftar kuartal yang laporan kinerjanya sudah Final untuk pengguna yang login, terbaru lebih dulu.',
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, async () => {
    try {
      const periods = await finalizedPeriods(createAdminClient(), actor.id);
      return { content: [{ type: 'text', text: JSON.stringify({ kuartal: periods.map((p) => p.label) }) }] };
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Gagal membaca data. Coba lagi nanti.' }] };
    }
  });
  return server;
}
