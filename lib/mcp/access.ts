import { createAdminClient } from '@/lib/supabase/server';
import { columnMissing } from '@/lib/ai/settings';
import { canCoordinate, canSection, type ActorRow } from '@/lib/auth/roles';
import { canWriteRole, inPilot } from './config';

/** Bagian HRD yang punya alat di koneksi Claude. */
const HRD_PARTS = ['laporan', 'progress', 'dashboard', 'pengembangan', 'kepatuhan', 'pegawai', 'struktur', 'pemetaan'] as const;
export type HrdPart = (typeof HRD_PARTS)[number];
/** Lingkup tim, sama dengan menu Supervisor: SPV = timnya, HRD posisi = divisinya (paritas), koordinator = naungannya,
 *  manager = SPV & tim di bawahnya, direksi = yang ia tangani menurut urutan atasan (lib/team-reach.ts) seperti Laporan
 *  Kinerja Tim Direksi, ditambah laporan semua pegawai seperti Tinjauan Hasil Akhir (tanpa komentar asli). */
export type TeamKind = 'spv' | 'hrd' | 'manager' | 'coordinator' | 'direksi';

export type McpActor = {
  id: string; name: string; dept: string; role: string; row: ActorRow; canWrite: boolean; team: TeamKind | null; hrd: HrdPart[];
};
export type McpEligibility = { ok: true; actor: McpActor } | { ok: false; reason: 'inactive' | 'blocked' | 'pilot' | 'error' };

const teamKind = (m: ActorRow): TeamKind | null =>
  (m.role === 'spv' || m.role === 'hrd' || m.role === 'manager' || m.role === 'direksi'
    ? m.role : m.role === 'employee' && canCoordinate(m) ? 'coordinator' : null);

/** Jangkauan seseorang di koneksi Claude, diturunkan dari hak aksesnya di website. */
export const reachOf = (m: ActorRow): Pick<McpActor, 'team' | 'hrd'> => ({ team: teamKind(m), hrd: HRD_PARTS.filter((p) => canSection(m, p)) });

/**
 * Boleh memakai koneksi Claude = pegawai aktif, bukan penilai eksternal, dan TIDAK diblokir HRD (0076; keputusan pemilik
 * 2026-12-29: akses otomatis, tanpa diberi satu per satu). Gagal baca = ditolak.
 * Hak akses (tim, bagian HRD) dibaca ulang dari data pegawai pada SETIAP panggilan, jadi pencabutan langsung berlaku.
 * Mode Admin/SPV hanya ada di browser: di sini HRD mendapat keduanya sekaligus.
 */
export async function mcpEligibility(userId: string): Promise<McpEligibility> {
  const admin = createAdminClient();
  const [emp, access] = await Promise.all([
    admin.from('employees').select('name, emp_code, dept, role, is_active, is_external, is_hrd_admin, is_coordinator, hrd_sections').eq('id', userId).maybeSingle(),
    admin.from('mcp_access').select('*').eq('employee_id', userId).maybeSingle(),
  ]);
  if (emp.error || access.error) return { ok: false, reason: 'error' };
  const e = emp.data;
  if (e?.is_active !== true || e.is_external === true) return { ok: false, reason: 'inactive' };
  if (access.data?.blocked_at) return { ok: false, reason: 'blocked' };
  // Uji coba di production (MCP_PILOT): selain peserta ditolak di halaman persetujuan DAN di setiap panggilan alat.
  if (!inPilot(e.emp_code)) return { ok: false, reason: 'pilot' };
  const row: ActorRow = { role: e.role, is_hrd_admin: e.is_hrd_admin, is_coordinator: e.is_coordinator, hrd_sections: e.hrd_sections };
  return {
    ok: true,
    actor: {
      // Direksi: alat tulis dimatikan sampai rencana Direksi punya tahap persetujuan (audit MCP temuan 17).
      id: userId, name: e.name, dept: e.dept ?? '', role: e.role, row, canWrite: access.data?.can_write === true && canWriteRole(e.role), ...reachOf(row),
    },
  };
}

/** Simpan pilihan izin Tulis (0069). Baris dibuat bila belum ada (0076). Tanpa kolom: hanya baca tetap berhasil, izin Tulis ditolak. */
export async function setMcpWrite(userId: string, canWrite: boolean): Promise<boolean> {
  const { data, error } = await createAdminClient().from('mcp_access')
    .upsert({ employee_id: userId, can_write: canWrite }, { onConflict: 'employee_id' }).select('employee_id');
  if (error) return !canWrite && columnMissing(error);
  return !!data?.length;
}

/**
 * Blokir / buka blokir koneksi Claude (0076, HRD penuh). Blokir berlaku pada panggilan Claude berikutnya. Membuka blokir
 * tidak menyalakan izin Tulis. Kolom belum ada = gagal (pemanggil memberi pesan "hubungi admin aplikasi").
 */
export async function setMcpBlock(employeeIds: string[], block: boolean, by: string): Promise<boolean> {
  const admin = createAdminClient();
  for (let i = 0; i < employeeIds.length; i += 150) { // .in() terlalu panjang bila sekaligus
    const ids = employeeIds.slice(i, i + 150);
    const { error } = block
      ? await admin.from('mcp_access').upsert(
        ids.map((id) => ({ employee_id: id, blocked_at: new Date().toISOString(), blocked_by: by, can_write: false })), { onConflict: 'employee_id' })
      : await admin.from('mcp_access').update({ blocked_at: null, blocked_by: null }).in('employee_id', ids);
    if (error) return false;
  }
  return true;
}

export { canWriteRole };

export const USAGE_KEEP_DAYS = 90;

/**
 * Catat pemakaian alat — tanpa pertanyaan & isi jawaban. `subjectId` = pegawai lain yang datanya dibuka (0071, keputusan
 * pemilik 2026-12-22); kolom belum ada → dicatat tanpa itu. Best-effort: gagal mencatat tak menggagalkan jawaban.
 */
export async function logMcpUsage(employeeId: string, tool: string, ok: boolean, subjectId: string | null = null): Promise<void> {
  try {
    const admin = createAdminClient();
    const cutoff = new Date(Date.now() - USAGE_KEEP_DAYS * 24 * 3600 * 1000).toISOString();
    const row = { employee_id: employeeId, tool, ok };
    const full: typeof row & { subject_id?: string } = subjectId ? { ...row, subject_id: subjectId } : row;
    let [ins] = await Promise.all([
      admin.from('mcp_usage').insert(full),
      admin.from('mcp_usage').delete().lt('created_at', cutoff),
    ]);
    if (ins?.error && subjectId && columnMissing(ins.error)) ins = await admin.from('mcp_usage').insert(row);
    if (ins?.error) console.error('[mcp] gagal mencatat pemakaian', { tool, code: ins.error.code ?? null });
  } catch {
    // Jawaban tetap dikirim; kegagalan dicatat untuk developer, tanpa data pegawai.
    console.error('[mcp] gagal mencatat pemakaian', { tool });
  }
}
