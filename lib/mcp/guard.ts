/**
 * Pengaman pintu MCP setelah identitas dipastikan (identitas tetap hanya di auth.ts / authenticateMcp):
 *   1. Saklar darurat di database (0071) — Administrator Sistem mematikan semua panggilan Claude tanpa deploy.
 *   2. Batas permintaan per orang per menit (audit MCP temuan 8), dihitung dari catatan pemakaian.
 *   3. Satu permintaan per kiriman dan ukuran kiriman dibatasi (dibaca di route).
 * Gagal membaca = ditolak (gagal tertutup).
 */
import { createAdminClient } from '@/lib/supabase/server';
import { tableMissing } from '@/lib/report-folder';

/** Panggilan alat per orang per menit. Pemakaian wajar (beberapa alat per pertanyaan) jauh di bawahnya. */
export const MCP_CALLS_PER_MINUTE = 30;
/** Ukuran satu kiriman. Isian alat terbesar (usulan rencana/ringkasan) jauh di bawahnya. */
export const MCP_MAX_BODY = 256 * 1024;
/** Batas waktu satu alat; route diberi sedikit lebih (maxDuration). */
export const MCP_TOOL_TIMEOUT_MS = 25_000;

export const SWITCH_OFF = 'Koneksi Claude sedang dimatikan. Coba lagi nanti atau hubungi HRD.';

/** Saklar darurat. Baris tidak ada / tabel belum dibuat = tidak pernah dimatikan; galat lain = mati. */
export async function mcpSwitchOn(): Promise<boolean> {
  const { data, error } = await createAdminClient().from('mcp_settings').select('enabled').eq('id', 1).maybeSingle();
  if (error) return tableMissing(error);
  return data?.enabled !== false;
}

/** Simpan saklar darurat (Administrator Sistem, app/(app)/admin/akses/claude-actions.ts). */
export async function setMcpSwitch(enabled: boolean, by: string): Promise<boolean> {
  const { error } = await createAdminClient().from('mcp_settings')
    .upsert({ id: 1, enabled, updated_by: by, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  return !error;
}

/** true = sudah melewati batas menit ini. Gagal menghitung = melempar (route menjawab 503). */
export async function overRateLimit(employeeId: string, now = Date.now()): Promise<boolean> {
  const since = new Date(now - 60_000).toISOString();
  const { count, error } = await createAdminClient().from('mcp_usage')
    .select('id', { count: 'exact', head: true }).eq('employee_id', employeeId).gte('created_at', since);
  if (error) throw new Error(`hitung pemakaian: ${error.code ?? 'galat'}`);
  return (count ?? 0) >= MCP_CALLS_PER_MINUTE;
}

/** Batas waktu satu alat: lewat batas = galat yang boleh dibaca pengguna. */
export function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(onTimeout()), ms); });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}
