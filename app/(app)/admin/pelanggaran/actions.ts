'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logAuditAsService } from '@/lib/audit/log';
import {
  loadViolationTarget, saveViolationFollowUp, VIOLATION_STATUSES, VIOLATION_STATUS_LABEL, VIOLATION_RESPONSE_MAX,
} from '@/lib/outside-notes';
import { violationAccessFor, violationPageAllowed, type ViolationAccess } from '@/lib/violation-access';

/**
 * Tindak lanjut Laporan Pelanggaran (0062; penanggung jawab diubah pemilik 2026-12-24, 0074): status (Diterima → Sedang
 * ditindaklanjuti → Selesai) + tanggapan satu arah yang dibaca pelapor di "Laporan Saya".
 *
 * Penulis = penanggung jawab laporan (koordinator / SPV / Direksi, lib/violation-access.ts), dihitung ulang di sini; SPV
 * dari pegawai berkoordinator & Direksi atas laporan yang ditangani atasan hanya membaca. HRD Mode Admin ditolak. Log
 * Aktivitas dibaca HRD: hanya pelaku + status, tanpa isi tanggapan, tanpa nama terlapor, tanpa pelapor.
 */
type Result = { ok: true } | { ok: false; error: string };

const Input = z.object({
  id: z.string().uuid('Laporan tidak valid'),
  status: z.enum(VIOLATION_STATUSES, { message: 'Status tidak valid' }),
  response: z.string().trim().max(VIOLATION_RESPONSE_MAX, `Tanggapan maksimal ${VIOLATION_RESPONSE_MAX} karakter`),
});

export async function setViolationFollowUp(rawId: string, rawStatus: string, rawResponse: string): Promise<Result> {
  const parsed = Input.safeParse({ id: rawId, status: rawStatus, response: rawResponse ?? '' });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { id, status, response } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('name, role, is_hrd_admin, is_coordinator').eq('id', user.id).maybeSingle();
  const hrdMode = (await cookies()).get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  if (!me || !violationPageAllowed(me, hrdMode)) return { ok: false, error: 'Anda tidak berwenang menindaklanjuti laporan' };

  const admin = createAdminClient();
  const db = admin as unknown as Parameters<typeof loadViolationTarget>[0];
  let access: ViolationAccess;
  try {
    const report = await loadViolationTarget(db, id);
    access = report ? await violationAccessFor(db, { ...me, id: user.id }, report) : null;
  } catch {
    return { ok: false, error: 'Gagal membaca laporan, coba lagi' };
  }
  // Di luar lingkup = jawaban yang sama dengan "tidak ada", agar keberadaan laporan tak terbaca.
  if (!access) return { ok: false, error: 'Laporan tidak ditemukan' };
  if (access !== 'handle') return { ok: false, error: 'Laporan ini ditindaklanjuti atasan langsung pegawai tersebut' };

  const res = await saveViolationFollowUp(db, id, status, response || null);
  if (!res.ok) {
    return { ok: false, error: res.missing ? 'Fitur tindak lanjut belum aktif. Hubungi admin aplikasi.' : 'Gagal menyimpan tindak lanjut, coba lagi' };
  }
  await logAuditAsService({
    action: 'violation.followUp', category: 'laporan',
    summary: `Memperbarui tindak lanjut sebuah laporan pelanggaran (status: ${VIOLATION_STATUS_LABEL[status]})`,
    targetType: 'violation_report', targetId: id, targetLabel: null, meta: { status },
  }, { id: user.id, name: me.name });
  revalidatePath('/admin/pelanggaran');
  return { ok: true };
}
