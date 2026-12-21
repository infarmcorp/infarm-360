import { createAdminClient } from '@/lib/supabase/server';
import { columnMissing } from '@/lib/ai/settings';
import { canSection } from '@/lib/auth/roles';
import type { Connector } from './config';

export type McpEligibility =
  | { ok: true; name: string; role: string; canWrite: boolean; hrd: { canWrite: boolean; canProgress: boolean } | null }
  | { ok: false; reason: 'inactive' | 'no_access' | 'error' };

/**
 * Boleh memakai koneksi Claude = pegawai aktif, bukan penilai eksternal, DAN diberi akses HRD (0068). Gagal baca = ditolak.
 * `hrd` terisi hanya bila akses konektor HRD diberikan (0070) DAN izin HRD bagian Review & Finalisasi masih dipegang.
 */
export async function mcpEligibility(userId: string): Promise<McpEligibility> {
  const admin = createAdminClient();
  const [emp, access] = await Promise.all([
    admin.from('employees').select('name, role, is_active, is_external, is_hrd_admin, hrd_sections').eq('id', userId).maybeSingle(),
    admin.from('mcp_access').select('*').eq('employee_id', userId).maybeSingle(),
  ]);
  if (emp.error || access.error) return { ok: false, reason: 'error' };
  if (emp.data?.is_active !== true || emp.data.is_external === true) return { ok: false, reason: 'inactive' };
  if (!access.data) return { ok: false, reason: 'no_access' };
  const hrd = access.data.hrd_access === true && canSection(emp.data, 'laporan')
    ? { canWrite: access.data.hrd_can_write === true, canProgress: canSection(emp.data, 'progress') } : null;
  return { ok: true, name: emp.data.name, role: emp.data.role, canWrite: access.data.can_write === true, hrd };
}

/** Simpan pilihan izin Tulis untuk satu konektor (0069, 0070). Tanpa kolom: hanya baca tetap berhasil, izin Tulis ditolak. */
export async function setMcpWrite(userId: string, canWrite: boolean, connector: Connector = 'pegawai'): Promise<boolean> {
  const { data, error } = await createAdminClient().from('mcp_access')
    .update(connector === 'hrd' ? { hrd_can_write: canWrite } : { can_write: canWrite }).eq('employee_id', userId).select('employee_id');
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
