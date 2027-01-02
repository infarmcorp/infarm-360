/**
 * Satu-satunya penulis narasi HRD di final_reports.content (ringkasan aspek, ringkasan pertanyaan, isian PDF).
 * Otorisasi & pemilihan klien tetap di pemanggil (admin/laporan/actions.ts).
 */
import type { createClient } from '@/lib/supabase/server';
import { rpcMissing } from '@/lib/supabase/rpc';
import { mergeChanges, type SummaryChanges, type SummaryConflicts } from '@/lib/summary-merge';

type SB = Awaited<ReturnType<typeof createClient>>;
export type ContentField = 'aspectSummaries' | 'qualSummaries' | 'pdfNotes';
export type ContentChanges = Partial<Record<ContentField, SummaryChanges>>;
export type ContentConflicts = Partial<Record<ContentField, SummaryConflicts>>;

export const FINAL_LOCKED = 'Laporan sudah final — Buka Kembali (ke Draf) terlebih dahulu untuk mengedit ringkasan.';
const DENIED = 'Gagal menyimpan ringkasan (akses ditolak / laporan tak ditemukan)';

export type MergeResult = { ok: true; saved: number; conflicts: ContentConflicts } | { ok: false; error: string };

/** `create` = laporan belum ada: buat draf dengan Skor Akhir ini. */
export async function mergeReportContent(
  db: SB, key: { employeeId: string; periodId: string }, changes: ContentChanges, create?: { finalScore: number | null },
): Promise<MergeResult> {
  const { data, error } = await db.rpc('final_report_merge_content', {
    p_employee: key.employeeId, p_period: key.periodId, p_changes: changes, p_create: !!create, p_final_score: create?.finalScore ?? null,
  });
  if (rpcMissing(error)) return mergeWithoutRpc(db, key, changes, create);
  if (error) return { ok: false, error: error.code === '42501' ? DENIED : 'Gagal menyimpan: ' + error.message };
  if (data.locked) return { ok: false, error: FINAL_LOCKED };
  return { ok: true, saved: data.saved, conflicts: data.conflicts };
}

/** Cadangan sebelum 0080 terpasang: aturan sama, tetapi baca lalu tulis (tidak sekuat satu transaksi). */
async function mergeWithoutRpc(
  db: SB, key: { employeeId: string; periodId: string }, changes: ContentChanges, create?: { finalScore: number | null },
): Promise<MergeResult> {
  const { data: cur, error } = await db.from('final_reports')
    .select('id, content, status').eq('employee_id', key.employeeId).eq('period_id', key.periodId).maybeSingle();
  if (error) return { ok: false, error: 'Gagal membaca laporan. Coba lagi.' };
  if (cur?.status === 'finalized') return { ok: false, error: FINAL_LOCKED };
  if (!cur && !create) return { ok: false, error: DENIED };

  const content: Record<string, unknown> = { ...cur?.content };
  const conflicts: ContentConflicts = {};
  let saved = 0;
  for (const [field, items] of Object.entries(changes) as [ContentField, SummaryChanges][]) {
    const m = mergeChanges(content[field] as Record<string, string> | undefined, items);
    content[field] = m.next;
    saved += m.saved;
    if (Object.keys(m.conflicts).length) conflicts[field] = m.conflicts;
  }
  if (!cur) {
    const { error: insErr } = await db.from('final_reports').insert({
      employee_id: key.employeeId, period_id: key.periodId, final_score: create!.finalScore, status: 'draft', content,
    });
    // Orang lain membuat laporannya lebih dulu → gabungkan ke sana.
    if (insErr?.code === '23505') return mergeWithoutRpc(db, key, changes);
    if (insErr) return { ok: false, error: 'Gagal menyimpan: ' + insErr.message };
  } else if (saved) {
    const { data: upd, error: updErr } = await db.from('final_reports').update({ content }).eq('id', cur.id).select('id');
    if (updErr) return { ok: false, error: 'Gagal menyimpan: ' + updErr.message };
    if (!upd?.length) return { ok: false, error: DENIED };
  }
  return { ok: true, saved, conflicts };
}
