import { createAdminClient } from '@/lib/supabase/server';
import { columnMissing } from '@/lib/ai/settings';

export type McpEligibility =
  | { ok: true; name: string; role: string; canWrite: boolean }
  | { ok: false; reason: 'inactive' | 'no_access' | 'error' };

/** Boleh memakai koneksi Claude = pegawai aktif, bukan penilai eksternal, DAN diberi akses HRD (0068). Gagal baca = ditolak. */
export async function mcpEligibility(userId: string): Promise<McpEligibility> {
  const admin = createAdminClient();
  const [emp, access] = await Promise.all([
    admin.from('employees').select('name, role, is_active, is_external').eq('id', userId).maybeSingle(),
    admin.from('mcp_access').select('*').eq('employee_id', userId).maybeSingle(),
  ]);
  if (emp.error || access.error) return { ok: false, reason: 'error' };
  if (emp.data?.is_active !== true || emp.data.is_external === true) return { ok: false, reason: 'inactive' };
  if (!access.data) return { ok: false, reason: 'no_access' };
  return { ok: true, name: emp.data.name, role: emp.data.role, canWrite: access.data.can_write === true };
}

/** Simpan pilihan izin Tulis pegawai (0069). Tanpa kolom: hanya baca tetap berhasil, izin Tulis ditolak. */
export async function setMcpWrite(userId: string, canWrite: boolean): Promise<boolean> {
  const { data, error } = await createAdminClient().from('mcp_access').update({ can_write: canWrite }).eq('employee_id', userId).select('employee_id');
  if (error) return !canWrite && columnMissing(error);
  return !!data?.length;
}

export const USAGE_KEEP_DAYS = 90;

/** Catat pemakaian alat — tanpa pertanyaan & isi jawaban. Best-effort: gagal mencatat tak menggagalkan jawaban. */
export async function logMcpUsage(employeeId: string, tool: string, ok: boolean): Promise<void> {
  try {
    const admin = createAdminClient();
    const cutoff = new Date(Date.now() - USAGE_KEEP_DAYS * 24 * 3600 * 1000).toISOString();
    await Promise.all([
      admin.from('mcp_usage').insert({ employee_id: employeeId, tool, ok }),
      admin.from('mcp_usage').delete().lt('created_at', cutoff),
    ]);
  } catch {
    // Abaikan diam-diam.
  }
}
