import { logMcpUsage } from './access';

/** Kesalahan yang boleh dibaca pengguna (selain ini Claude hanya menerima pesan umum). */
export class McpUserError extends Error {}

/** Jalankan satu alat untuk `actorId`: jawaban JSON, pemakaian dicatat tanpa isi, galat database disamarkan. */
export const answerFor = (actorId: string) => async (tool: string, fn: () => Promise<unknown>) => {
  try {
    const text = JSON.stringify(await fn());
    await logMcpUsage(actorId, tool, true);
    return { content: [{ type: 'text' as const, text }] };
  } catch (e) {
    await logMcpUsage(actorId, tool, false);
    const text = e instanceof McpUserError ? e.message : 'Gagal membaca data. Coba lagi nanti.';
    return { isError: true, content: [{ type: 'text' as const, text }] };
  }
};

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
