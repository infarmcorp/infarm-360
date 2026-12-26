'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { canSection, grantedAccess, employeeInScopes } from '@/lib/auth/roles';
import { logHrdAction, logAuditAsService, type AuditEntry } from '@/lib/audit/log';
import { finalScoreOf, kpiAvgOf, hasScoreDrift, fmt2 } from '@/lib/scoring';
import { refreshLatePenalties } from '@/lib/late-server';
import { finalLockError } from '@/lib/final-lock';
import { mergeSummaryOverwrite, SUMMARY_MAX_LEN } from '@/lib/import/summaries';
import { loadReport, withoutNamedFeedback } from '@/lib/report';
import { PDF_NOTE_KEYS, PaPdfSettingsSchema } from '@/lib/pa-pdf';
import { aiSummaryEnabled, costOf, type AiUsage, type AiCost } from '@/lib/ai/gemini';
import { summarize } from '@/lib/ai/provider';
import { dropProposalKeys } from '@/lib/summary-proposals';
import { buildAspectMaterial, buildNotesMaterial, buildQualMaterial } from '@/lib/ai/summary-prompt';
import { composePrompt, loadAiSettings, effectivePrices } from '@/lib/ai/settings';

/**
 * Review Hasil Akhir: hitung Skor Akhir kalibrasi & tulis final_reports.
 *
 * DUA jalur penulis (Tahap 2 — Manajemen Akses):
 *   1. HRD PENUH (Mode Admin): tulis via klien user-scoped, RLS fr_hrd mengizinkan.
 *   2. PEMEGANG GRANT "Review & Finalisasi" boleh-edit + target dalam lingkup: tulis via
 *      service_role (pemegang non-HRD ditolak RLS fr_hrd → INI gembok NYATA-nya). Lingkup &
 *      can_edit dicek di `resolveReportWriteActor` sebelum menulis.
 * SADAR-MODE: HRD di Mode-SPV TIDAK dianggap HRD penuh (paritas) — ia harus punya grant untuk menulis.
 * Finalisasi mengubah status → 'finalized' sehingga pegawai bisa melihat (fr_read).
 */

/**
 * Otorisasi + pilih klien untuk aksi TULIS satu laporan pegawai. Mengembalikan `db` yang tepat
 * (user-scoped untuk HRD penuh; service_role untuk pemegang grant berlingkup) atau error.
 */
type ReportWriteActor =
  | { ok: true; userId: string; userName: string | null; db: Awaited<ReturnType<typeof createClient>>; viaGrant: boolean; canFinalize: boolean }
  | { ok: false; error: string };

async function resolveReportWriteActor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  employeeId: string,
): Promise<ReportWriteActor> {
  const writer = await resolveReportWriter(supabase);
  if (!writer.ok) return writer;
  const err = await writer.checkTarget(employeeId);
  if (err) return { ok: false, error: err };
  const { checkTarget: _unused, ...actor } = writer; void _unused;
  return actor;
}

/**
 * Bagian otorisasi yang TAK bergantung pada target (dipakai sekali untuk aksi massal, mis. impor
 * ringkasan) + `checkTarget` untuk cek per pegawai (null = boleh; string = alasan ditolak).
 * `known.dept` = dept target yang sudah dimuat pemanggil (hemat query di aksi massal).
 */
type ReportWriter =
  | (Extract<ReportWriteActor, { ok: true }> & {
      checkTarget: (employeeId: string, known?: { dept: string | null }) => Promise<string | null>;
    })
  | { ok: false; error: string };

async function resolveReportWriter(supabase: Awaited<ReturnType<typeof createClient>>): Promise<ReportWriter> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase
    .from('employees').select('role, is_hrd_admin, hrd_sections, dept, name').eq('id', user.id).maybeSingle();

  // SADAR-MODE: HRD "penuh" HANYA di Mode Admin (paritas dgn gate halaman Review Hasil Akhir).
  const jar = await cookies();
  const hrdMode = jar.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  if (canSection(me, 'laporan') && hrdMode === 'admin') {
    return { ok: true, userId: user.id, userName: me?.name ?? null, db: supabase, viaGrant: false, canFinalize: true, checkTarget: async () => null };
  }

  // Jalur GRANT: pemegang akses "Review & Finalisasi" boleh-edit dgn target di dalam SALAH SATU lingkup.
  // Tiga tingkat: Lihat (tolak tulis) · Meringkas (canEdit, tulis ringkasan) · Finalisasi (canFinalize).
  const { data: grantRows } = await supabase.from('page_grants').select('section, scope, scopes, can_edit, can_finalize').eq('employee_id', user.id);
  const access = grantedAccess(grantRows, 'review');
  if (!access) return { ok: false, error: 'Hanya HRD atau pemegang akses Review & Finalisasi yang dapat mengubah laporan.' };
  if (!access.canEdit) return { ok: false, error: 'Akses Anda ke Review & Finalisasi bersifat hanya-lihat.' };

  // dept target dibaca via service_role (pemegang grant bukan is_hrd() → RLS memblokir baca lintas-pegawai).
  const admin = createAdminClient();
  let teamIds: Set<string> | undefined | null = null; // null = belum dimuat (lazy, sekali)
  const checkTarget = async (employeeId: string, known?: { dept: string | null }): Promise<string | null> => {
    // Konflik kepentingan (audit 2026-09-30): pemegang akses tak boleh meringkas/merilis/memfinalisasi
    // laporannya SENDIRI, walau lingkupnya mencakup dirinya (mis. lingkup 'divisinya' / 'self').
    if (employeeId === user.id) return 'Anda tidak dapat mengubah atau memfinalisasi laporan Anda sendiri.';
    let dept: string | null;
    if (known) dept = known.dept;
    else {
      const { data: target } = await admin.from('employees').select('dept').eq('id', employeeId).maybeSingle();
      if (!target) return 'Pegawai tidak ditemukan.';
      dept = target.dept ?? null;
    }
    // Tim naungan (hanya bila lingkup 'coordinator_team'): id anggota tim pemegang grant.
    if (teamIds === null) {
      teamIds = access.scopes.includes('coordinator_team')
        ? new Set(((await admin.from('coordinator_team_members').select('employee_id').eq('coordinator_id', user.id)).data ?? []).map((r) => r.employee_id))
        : undefined;
    }
    // Target harus masuk SALAH SATU lingkup grant (employeeInScopes; 'self'/'coordinator_team' = per-ID).
    if (!employeeInScopes(access.scopes, me?.dept ?? '', user.id, { id: employeeId, dept }, teamIds)) {
      return 'Pegawai ini di luar lingkup akses yang diberikan kepada Anda.';
    }
    return null;
  };
  // Tulis via service_role: pemegang grant non-HRD ditolak RLS fr_hrd, jadi HANYA jalur ini (yang
  // sudah mengecek can_edit + lingkup) yang bisa menulis = gembok nyata untuk penulis non-HRD.
  // canFinalize dari grant → aksi finalisasi/rilis/kembalikan-draf digerbang terpisah di pemanggil.
  return { ok: true, userId: user.id, userName: me?.name ?? null, db: admin as typeof supabase, viaGrant: true, canFinalize: access.canFinalize, checkTarget };
}

/** Catat aksi laporan: HRD penuh → logHrdAction (RLS is_hrd); pemegang grant → service_role. */
async function logReportAction(actor: { userId: string; userName: string | null; viaGrant: boolean }, entry: AuditEntry): Promise<void> {
  if (actor.viaGrant) await logAuditAsService(entry, { id: actor.userId, name: actor.userName });
  else await logHrdAction(entry);
}

async function computeFinal(
  supabase: Awaited<ReturnType<typeof createClient>>,
  periodId: string, has360: boolean, employeeId: string,
  opts: { skipLateRefresh?: boolean } = {},
) {
  // Potongan keterlambatan menilai diterapkan OTOMATIS ke Skor 360° pegawai ini sebelum Skor Akhir
  // dihitung (keputusan HRD 2026-09-29; pengganti cron nonaktif) — hasil final tak pernah memakai
  // potongan yang basi. Aksi massal menerapkannya sekali untuk semua (skipLateRefresh).
  if (has360 && !opts.skipLateRefresh) await refreshLatePenalties(periodId, [employeeId]);
  // Kegagalan baca WAJIB menghentikan proses (audit 2026-09-29): dulu error ditelan → KPI terbaca
  // "kosong" → Skor Akhir diam-diam = 360° saja & bisa terfinalisasi. Pemanggil menangkap & melapor.
  const must = <T,>(res: { data: T; error: { message: string } | null | undefined }, what: string): T => {
    if (res.error) throw new Error(`Gagal membaca ${what}: ${res.error.message}`);
    return res.data;
  };
  const months = must(await supabase.from('period_months').select('ym').eq('period_id', periodId), 'bulan periode');
  const yms = (months ?? []).map((m) => m.ym);
  const kpi = yms.length
    ? must(await supabase.from('kpi_scores').select('score').eq('employee_id', employeeId).in('ym', yms), 'KPI')
    : [];
  const kpiAvg = kpiAvgOf((kpi ?? []).map((k) => Number(k.score)));
  const r = must(await supabase.from('result_360').select('score')
    .eq('employee_id', employeeId).eq('period_id', periodId).maybeSingle(), 'Skor 360°');
  const s360 = r?.score ?? null;
  // Rumus resmi tunggal (lib/scoring): tanpa KPI → 360° saja (mis. Direksi); dibulatkan 2 desimal.
  return { kpiAvg, s360, final: finalScoreOf(kpiAvg, s360, has360) };
}

/** computeFinal yang tak melempar: kegagalan baca → { ok: false, error } untuk ditampilkan ke HRD. */
async function computeFinalSafe(...args: Parameters<typeof computeFinal>): Promise<
  { ok: true; final: number | null } | { ok: false; error: string }
> {
  try {
    const { final } = await computeFinal(...args);
    return { ok: true, final };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type FinalizeResult ={ ok: true; finalScore: number; finalized: boolean } | { ok: false; error: string };

export async function saveOrFinalizeReport(employeeId: string, finalize: boolean): Promise<FinalizeResult> {
  const supabase = await createClient();
  const actor = await resolveReportWriteActor(supabase, employeeId);
  if (!actor.ok) return { ok: false, error: actor.error };
  // Menyimpan/mengubah status & Skor Akhir = tingkat FINALISASI (bukan "Meringkas"). Pemegang grant
  // tingkat Meringkas hanya boleh menulis Ringkasan Aspek/Kualitatif, tak menyentuh status/skor.
  if (!actor.canFinalize) return { ok: false, error: 'Akses Anda hanya mencakup meringkas (menulis Ringkasan Aspek), bukan finalisasi/kalibrasi skor.' };
  const db = actor.db;

  const { data: ap } = await db
    .from('periods').select('id, has_360, status').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };
  // KUNCI LAPORAN FINAL: memfinalisasi ULANG laporan yang sudah Final (mis. memperbarui Skor Akhir
  // diam-diam) ditolak — HRD harus "Buka Kembali (ke Draf)" dulu. Dicek SEBELUM computeFinal karena
  // computeFinal juga menerapkan potongan telat ke Skor 360° pegawai. finalize=false pada laporan
  // Final = jalur Buka Kembali itu sendiri → tetap boleh. Gagal baca → ditolak (gagal tertutup).
  if (finalize) {
    const lock = await finalLockError(createAdminClient(), ap.id, [employeeId]);
    if (lock) return { ok: false, error: lock };
  }

  const cf = await computeFinalSafe(db, ap.id, ap.has_360, employeeId);
  if (!cf.ok) return { ok: false, error: cf.error };
  const { final } = cf;
  if (final == null) {
    // Tolak hanya bila KPI DAN 360° dua-duanya kosong (tak ada dasar skor). Subjek ber-360°-
    // tanpa-KPI (mis. Direksi) TETAP boleh: Skor Akhir dari 360° (rumus resmi tunggal lib/scoring).
    return { ok: false, error: 'Skor Akhir belum bisa dihitung (KPI & Skor 360° pegawai keduanya masih kosong)' };
  }

  const status = finalize ? 'finalized' : 'draft';
  const { data: existing } = await db
    .from('final_reports').select('id')
    .eq('employee_id', employeeId).eq('period_id', ap.id).maybeSingle();

  if (existing) {
    // Kembali ke DRAF → ACC SPV/Koordinator/Direksi gugur (ACC hanya sah atas laporan yang dirilis;
    // audit 2026-09-29). Finalisasi tak menyentuh ACC (HRD boleh finalisasi tanpa menunggu ACC).
    const { error } = await db.from('final_reports')
      .update({ final_score: final, status, finalized_by: finalize ? actor.userId : null, ...(finalize ? {} : { spv_acc: false }) })
      .eq('id', existing.id);
    if (error) return { ok: false, error: 'Gagal menyimpan: ' + error.message };
  } else {
    const { error } = await db.from('final_reports')
      .insert({ employee_id: employeeId, period_id: ap.id, final_score: final, status, finalized_by: finalize ? actor.userId : null });
    if (error) return { ok: false, error: 'Gagal menyimpan: ' + error.message };
  }

  const { data: emp } = await db.from('employees').select('name').eq('id', employeeId).maybeSingle();
  await logReportAction(actor, {
    action: finalize ? 'report.finalize' : 'report.save_draft', category: 'laporan',
    summary: finalize
      ? `Memfinalisasi Hasil Akhir ${emp?.name ?? employeeId} (Skor Akhir ${final}) — laporan dirilis ke pegawai`
      : `Menyimpan draf Hasil Akhir ${emp?.name ?? employeeId} (Skor Akhir ${final})`,
    targetType: 'employee', targetId: employeeId, targetLabel: emp?.name ?? null,
    meta: { final_score: final, period_id: ap.id, via_grant: actor.viaGrant },
  });
  revalidatePath('/admin/laporan');
  revalidatePath('/laporan');
  return { ok: true, finalScore: final, finalized: finalize };
}

/**
 * Rilis hasil ke SPV (HRD): status 'draft' → 'in_review'. Setelah ini SPV anggota
 * tim boleh melihat DETAIL AGREGAT (radar/aspek + ringkasan aspek HRD, tanpa raw).
 * Tidak mengubah skor; menghitung & menyimpan final_score bila baris belum ada.
 * NON-BLOK terhadap finalisasi — HRD tetap bisa finalisasi tanpa menunggu ACC SPV.
 */
export async function releaseToSpv(employeeId: string): Promise<FinalizeResult> {
  const supabase = await createClient();
  const actor = await resolveReportWriteActor(supabase, employeeId);
  if (!actor.ok) return { ok: false, error: actor.error };
  // Rilis ke SPV mengubah status = tingkat FINALISASI (bukan "Meringkas").
  if (!actor.canFinalize) return { ok: false, error: 'Akses Anda hanya mencakup meringkas, bukan merilis laporan ke supervisor.' };
  const db = actor.db;

  const { data: ap } = await db
    .from('periods').select('id, has_360, status').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };

  const cf = await computeFinalSafe(db, ap.id, ap.has_360, employeeId);
  if (!cf.ok) return { ok: false, error: cf.error };
  const { final } = cf;
  if (final == null) {
    // Tolak hanya bila KPI & 360° dua-duanya kosong (selaras saveOrFinalizeReport).
    return { ok: false, error: 'Skor Akhir belum bisa dihitung (KPI & Skor 360° pegawai keduanya masih kosong)' };
  }

  const { data: existing } = await db
    .from('final_reports').select('id, status, final_score')
    .eq('employee_id', employeeId).eq('period_id', ap.id).maybeSingle();

  if (existing?.status === 'finalized') {
    return { ok: false, error: 'Laporan sudah difinalisasi — tidak bisa dikembalikan ke tahap tinjauan supervisor' };
  }

  if (existing) {
    // Rilis ulang dengan Skor Akhir BERBEDA → ACC lama gugur (diberikan atas angka lama).
    const scoreChanged = existing.final_score == null || hasScoreDrift(final, existing.final_score);
    const { error } = await db.from('final_reports')
      .update({ final_score: final, status: 'in_review', finalized_by: null, ...(scoreChanged ? { spv_acc: false } : {}) })
      .eq('id', existing.id);
    if (error) return { ok: false, error: 'Gagal merilis: ' + error.message };
  } else {
    const { error } = await db.from('final_reports')
      .insert({ employee_id: employeeId, period_id: ap.id, final_score: final, status: 'in_review' });
    if (error) return { ok: false, error: 'Gagal merilis: ' + error.message };
  }

  const { data: emp } = await db.from('employees').select('name').eq('id', employeeId).maybeSingle();
  await logReportAction(actor, {
    action: 'report.release_spv', category: 'laporan',
    summary: `Merilis Hasil Akhir ${emp?.name ?? employeeId} ke supervisor untuk ditinjau (Skor Akhir ${final})`,
    targetType: 'employee', targetId: employeeId, targetLabel: emp?.name ?? null,
    meta: { final_score: final, period_id: ap.id, via_grant: actor.viaGrant },
  });
  revalidatePath('/admin/laporan');
  revalidatePath('/laporan-tim');
  revalidatePath(`/laporan/${employeeId}`);
  return { ok: true, finalScore: final, finalized: false };
}

export type BulkFinalizeResult =
  // skipped = sengaja dilewati (skor berubah sejak ACC, belum bisa dihitung); failed = GAGAL disimpan.
  | { ok: true; finalized: number; skipped: { name: string; reason: string }[]; failed: { name: string; reason: string }[] }
  | { ok: false; error: string };

/**
 * Finalisasi MASSAL laporan yang SUDAH di-ACC (SPV/Koordinator/Direksi) & masih `in_review`.
 * Konvensi kolom: ACC = `spv_acc=true`; hanya status `in_review` yang difinalisasi (draf belum
 * boleh di-ACC; `finalized` sudah selesai). Tiap laporan Skor Akhir-nya dihitung ulang (computeFinal,
 * memakai result_360 tersimpan — HRD diharapkan sudah "Hitung Ulang Skor 360°"). Yang skornya belum
 * bisa dihitung (KPI & 360° kosong) DILEWATI dengan alasan. HRD-only; tercatat di Log Aktivitas HRD.
 *
 * SADAR-MODE + HRD-penuh SAJA: finalisasi massal sengaja TIDAK dibuka untuk pemegang grant
 * (permukaan luas, lintas-lingkup) — pemegang grant boleh-edit memfinalisasi PER-ORANG lewat detail.
 */
export async function bulkFinalizeAccepted(): Promise<BulkFinalizeResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  const jar = await cookies();
  const hrdMode = jar.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  if (!(canSection(me, 'laporan') && hrdMode === 'admin')) return { ok: false, error: 'Hanya HRD (Mode Admin) yang dapat memfinalisasi massal' };

  const { data: ap } = await supabase
    .from('periods').select('id, has_360, status').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };

  const { data: candidates, error: cErr } = await supabase.from('final_reports')
    .select('id, employee_id, final_score').eq('period_id', ap.id).eq('spv_acc', true).eq('status', 'in_review');
  if (cErr) return { ok: false, error: 'Gagal membaca daftar laporan: ' + cErr.message };
  const list = candidates ?? [];
  if (ap.has_360 && list.length) {
    try { await refreshLatePenalties(ap.id); } catch (e) {
      return { ok: false, error: 'Gagal menerapkan potongan keterlambatan: ' + (e instanceof Error ? e.message : String(e)) };
    }
  }
  if (!list.length) return { ok: true, finalized: 0, skipped: [], failed: [] };

  const { data: emps } = await supabase.from('employees').select('id, name').in('id', list.map((r) => r.employee_id));
  const nameById = new Map((emps ?? []).map((e) => [e.id, e.name]));

  let finalized = 0;
  const finalizedNames: string[] = [];
  const skipped: { name: string; reason: string }[] = [];
  const failed: { name: string; reason: string }[] = [];
  for (const r of list) {
    const label = nameById.get(r.employee_id) ?? r.employee_id;
    const cf = await computeFinalSafe(supabase, ap.id, ap.has_360, r.employee_id, { skipLateRefresh: true });
    if (!cf.ok) { skipped.push({ name: label, reason: cf.error }); continue; }
    const { final } = cf;
    if (final == null) { skipped.push({ name: label, reason: 'Skor Akhir belum bisa dihitung (KPI & 360° kosong)' }); continue; }
    // ACC diberikan atas angka yang dirilis; bila Skor Akhir kini berbeda, jangan finalisasi otomatis.
    if (r.final_score != null && hasScoreDrift(final, r.final_score)) {
      skipped.push({ name: label, reason: `Skor Akhir berubah sejak disetujui (${Number(r.final_score).toFixed(2)} → ${fmt2(final)}). Rilis ulang ke supervisor untuk persetujuan baru` });
      continue;
    }
    // Baca balik baris yang benar-benar berubah: update yang ditolak RLS/trigger secara diam-diam
    // (0 baris, tanpa error) atau laporan yang statusnya sudah berubah TIDAK dihitung berhasil.
    const { data: saved, error } = await supabase.from('final_reports')
      .update({ final_score: final, status: 'finalized', finalized_by: user.id }).eq('id', r.id).eq('status', 'in_review')
      .select('id');
    if (error) { failed.push({ name: label, reason: 'Gagal disimpan: ' + error.message }); continue; }
    if (!saved?.length) {
      failed.push({ name: label, reason: 'Gagal menyimpan karena laporan sudah berubah. Muat ulang halaman lalu coba lagi.' });
      continue;
    }
    finalized++;
    finalizedNames.push(label);
  }

  // Nama yang difinalisasi & yang dilewati (+ alasannya) ikut dicatat — dulu hanya jumlah, sehingga
  // "1 dilewati" tak bisa dilacak siapa (kasus 2026-10-16).
  await logHrdAction({
    action: 'report.bulk_finalize', category: 'laporan',
    summary: `Finalisasi massal ${finalized} laporan yang sudah disetujui${[
      skipped.length ? `${skipped.length} dilewati: ${skipped.map((x) => x.name).join(', ')}` : '',
      failed.length ? `${failed.length} gagal disimpan: ${failed.map((x) => x.name).join(', ')}` : '',
    ].filter(Boolean).map((x, i, a) => (i === 0 ? ' (' : '') + x + (i === a.length - 1 ? ')' : '')).join('; ')}`,
    meta: { finalized, skipped: skipped.length, failed: failed.length, period_id: ap.id, finalized_names: finalizedNames, skipped_list: skipped, failed_list: failed },
  });
  revalidatePath('/admin/laporan');
  revalidatePath('/laporan');
  return { ok: true, finalized, skipped, failed };
}

export type ResyncResult =
  | { ok: true; resynced: number; skipped: number }
  | { ok: false; error: string };

/**
 * "Finalisasi Ulang Laporan Berubah" — sinkronkan `final_score` TERSIMPAN pada laporan yang sudah
 * `finalized` tetapi skornya ketinggalan (badge "berubah → N": KPI/360° berubah setelah
 * finalisasi). Laporan TETAP `finalized` (tak disembunyikan dari pegawai) — hanya angkanya diperbarui
 * ke Skor Akhir terkini. Ini menyederhanakan alur lama "Kembalikan ke Draf → Finalisasi ulang" jadi
 * satu klik; ringkasan naratif TIDAK tersentuh (drift murni perubahan angka, bukan narasi).
 *
 * Deteksi drift = hasScoreDrift (beda ≥ 0.01, selaras badge "berubah" di tabel). HRD-penuh (Mode Admin) SAJA — sama seperti
 * finalisasi massal. Idealnya dijalankan SETELAH "Hitung Ulang Skor 360°" agar result_360 mutakhir.
 */
export async function resyncDriftedFinals(): Promise<ResyncResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  const jar = await cookies();
  const hrdMode = jar.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  if (!(canSection(me, 'laporan') && hrdMode === 'admin')) return { ok: false, error: 'Hanya HRD (Mode Admin) yang dapat finalisasi ulang massal' };

  const { data: ap } = await supabase
    .from('periods').select('id, has_360, status').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };

  const { data: finals } = await supabase.from('final_reports')
    .select('id, employee_id, final_score').eq('period_id', ap.id).eq('status', 'finalized');
  const list = finals ?? [];
  if (ap.has_360 && list.length) {
    try { await refreshLatePenalties(ap.id); } catch (e) {
      return { ok: false, error: 'Gagal menerapkan potongan keterlambatan: ' + (e instanceof Error ? e.message : String(e)) };
    }
  }

  let resynced = 0, skipped = 0;
  for (const r of list) {
    const cf = await computeFinalSafe(supabase, ap.id, ap.has_360, r.employee_id, { skipLateRefresh: true });
    if (!cf.ok) { skipped++; continue; }                               // gagal baca → jangan timpa
    const { final } = cf;
    if (final == null) { skipped++; continue; }                       // tak bisa dihitung → lewati
    const stored = r.final_score;
    if (stored != null && !hasScoreDrift(final, stored)) continue;     // tak berubah → lewati diam
    const { error } = await supabase.from('final_reports')
      .update({ final_score: final, finalized_by: user.id }).eq('id', r.id); // tetap 'finalized'
    if (error) { skipped++; continue; }
    resynced++;
  }

  if (resynced > 0) {
    await logHrdAction({
      action: 'report.resync_drift', category: 'laporan',
      summary: `Finalisasi ulang ${resynced} laporan yang skornya berubah${skipped ? ` (${skipped} dilewati)` : ''}`,
      meta: { resynced, skipped, period_id: ap.id },
    });
  }
  revalidatePath('/admin/laporan');
  revalidatePath('/laporan');
  return { ok: true, resynced, skipped };
}

/**
 * Simpan satu kelompok narasi HRD ke final_reports.content[field] (ringkasan aspek, ringkasan pertanyaan
 * kualitatif, isian PDF Pegawai). Tidak mengubah status/skor — hanya menulis narasi. Membuat baris draf
 * bila belum ada. Terkunci bila laporan sudah 'finalized' (Buka Kembali dulu) — sumber kebenaran yang
 * dilihat pegawai tak berubah diam-diam. Entri kosong dibuang.
 */
const SummariesInput = z.record(z.string(), z.string().trim().max(2000));
type ContentField = 'aspectSummaries' | 'qualSummaries' | 'pdfNotes';
async function saveContentRecord(
  employeeId: string, values: Record<string, string>, field: ContentField,
  log: { action: string; what: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const summaries: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) { if (v.trim()) summaries[k] = v.trim(); }

  const supabase = await createClient();
  const actor = await resolveReportWriteActor(supabase, employeeId);
  if (!actor.ok) return { ok: false, error: actor.error };
  const db = actor.db;

  const { data: ap } = await db.from('periods').select('id, has_360').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };

  const { data: existing } = await db.from('final_reports')
    .select('id, content, status').eq('employee_id', employeeId).eq('period_id', ap.id).maybeSingle();

  if (existing?.status === 'finalized') {
    return { ok: false, error: 'Laporan sudah final — Buka Kembali (ke Draf) terlebih dahulu untuk mengedit ringkasan.' };
  }

  if (existing) {
    const content = { ...(existing.content as Record<string, unknown> ?? {}), [field]: summaries };
    // .select() agar tahu jumlah baris terupdate — RLS yang menolak diam-diam (0 baris,
    // tanpa error) tak lagi lolos sebagai "tersimpan".
    const { data: upd, error } = await db.from('final_reports')
      .update({ content }).eq('id', existing.id).select('id');
    if (error) return { ok: false, error: 'Gagal menyimpan: ' + error.message };
    if (!upd || upd.length === 0) return { ok: false, error: 'Gagal menyimpan ringkasan (akses ditolak / laporan tak ditemukan)' };
  } else {
    const cf = await computeFinalSafe(db, ap.id, ap.has_360, employeeId);
    if (!cf.ok) return { ok: false, error: cf.error };
    const { error } = await db.from('final_reports').insert({
      employee_id: employeeId, period_id: ap.id, final_score: cf.final, status: 'draft',
      content: { [field]: summaries },
    });
    if (error) return { ok: false, error: 'Gagal menyimpan: ' + error.message };
  }

  const { data: emp } = await db.from('employees').select('name').eq('id', employeeId).maybeSingle();
  await logReportAction(actor, {
    action: log.action, category: 'laporan',
    summary: `Menyimpan ${log.what} untuk ${emp?.name ?? employeeId}`,
    targetType: 'employee', targetId: employeeId, targetLabel: emp?.name ?? null,
    meta: { via_grant: actor.viaGrant },
  });
  revalidatePath(`/laporan/${employeeId}`);
  return { ok: true };
}

/** Ringkasan HRD per aspek (kalibrasi naratif) → content.aspectSummaries. */
export async function saveAspectSummaries(employeeId: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = SummariesInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Ringkasan tidak valid' };
  return saveContentRecord(employeeId, parsed.data, 'aspectSummaries', { action: 'report.save_summary', what: 'ringkasan aspek 360°' });
}

/** Ringkasan HRD per PERTANYAAN KUALITATIF (esai) → content.qualSummaries. */
export async function saveQualSummaries(employeeId: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = SummariesInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Ringkasan tidak valid' };
  return saveContentRecord(employeeId, parsed.data, 'qualSummaries', { action: 'report.save_qual_summary', what: 'ringkasan pertanyaan kualitatif 360°' });
}

/**
 * Isian tambahan PDF Pegawai (Kesimpulan, Masukan Lain dari Penilai) → content.pdfNotes.
 * Hanya kunci yang dikenal (PDF_NOTE_KEYS) yang disimpan.
 */
export async function savePdfNotes(employeeId: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = SummariesInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Isian tidak valid' };
  const known = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => (PDF_NOTE_KEYS as readonly string[]).includes(k)));
  return saveContentRecord(employeeId, known, 'pdfNotes', { action: 'report.save_pdf_notes', what: 'isian PDF Pegawai (kesimpulan / masukan lain)' });
}

/**
 * Pengaturan PDF Pegawai per periode (migrasi 0063, periods.pa_pdf): tanggal laporan + tenggat
 * 4 langkah tindak lanjut. Hanya HRD (bagian Laporan) di Mode Admin; ditulis via service_role.
 * Tidak menyentuh skor/laporan — boleh untuk periode mana pun. `null` = kembali ke bawaan.
 */
export async function savePaPdfSettings(rawPeriodId: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const pid = z.string().uuid().safeParse(rawPeriodId);
  if (!pid.success) return { ok: false, error: 'Periode tidak valid' };
  const parsed = raw === null ? { success: true as const, data: null } : PaPdfSettingsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Isian tidak valid' };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  const mode = (await cookies()).get('hrd_mode')?.value;
  if (!canSection(me, 'laporan') || mode !== 'admin') {
    return { ok: false, error: 'Hanya dapat dilakukan HRD (bagian Laporan) di Mode Admin' };
  }

  const admin = createAdminClient();
  const { data: cur, error: readErr } = await admin.from('periods').select('label').eq('id', pid.data).maybeSingle();
  if (readErr) return { ok: false, error: 'Gagal membaca periode' };
  if (!cur) return { ok: false, error: 'Periode tidak ditemukan' };
  const { error } = await admin.from('periods').update({ pa_pdf: parsed.data }).eq('id', pid.data);
  if (error) {
    return { ok: false, error: /pa_pdf/.test(error.message) ? 'Pengaturan PDF Pegawai belum aktif. Hubungi admin aplikasi.' : 'Gagal menyimpan: ' + error.message };
  }
  await logHrdAction({
    action: 'report.pdf_settings', category: 'laporan',
    summary: parsed.data
      ? `Mengatur PDF Pegawai ${cur.label}: tanggal laporan ${parsed.data.reportDate}`
      : `Mengembalikan pengaturan PDF Pegawai ${cur.label} ke bawaan`,
    targetType: 'period', targetId: pid.data, targetLabel: cur.label,
  });
  revalidatePath('/laporan');
  return { ok: true };
}

/**
 * IMPOR RINGKASAN dari Excel (format = lembar "Ringkasan Naratif" hasil Ekspor) — HRD penuh atau
 * pemegang grant Review tingkat Meringkas/Finalisasi, berlingkup. Parsing & pratinjau di klien
 * (lib/import/summaries.ts); di sini SEMUA aturan ditegakkan ulang: otorisasi + lingkup per pegawai
 * (resolveReportWriter), kunci laporan Final, kunci item = aspek/pertanyaan periode aktif, panjang.
 * TIMPA per (pegawai × jenis) dgn sel kosong = pertahankan isi lama (mergeSummaryOverwrite).
 * Hanya menulis teks naratif — status & skor tak tersentuh (baris baru = draf dgn Skor Akhir live,
 * sama seperti saveAspectSummaries).
 */
const ImportItems = z.record(z.string(), z.string().max(SUMMARY_MAX_LEN).nullable());
const ImportInput = z.array(z.object({
  employeeId: z.string().uuid(),
  aspect: ImportItems.optional(),
  qual: ImportItems.optional(),
  // Isian PDF Pegawai (Kesimpulan, Masukan Lain dari Penilai) → content.pdfNotes.
  notes: ImportItems.optional(),
})).min(1).max(2000);

export type ImportSummariesResult =
  | { ok: true; saved: number; skipped: { name: string; reason: string }[]; failed: { name: string; reason: string }[] }
  | { ok: false; error: string };

export async function importSummaries(raw: unknown): Promise<ImportSummariesResult> {
  const parsed = ImportInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Data impor tidak valid' };
  const items = parsed.data;
  if (new Set(items.map((i) => i.employeeId)).size !== items.length) return { ok: false, error: 'Data impor tidak valid (pegawai ganda)' };

  const supabase = await createClient();
  const writer = await resolveReportWriter(supabase);
  if (!writer.ok) return { ok: false, error: writer.error };
  const db = writer.db;

  const { data: ap } = await db.from('periods').select('id, has_360').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };
  if (!ap.has_360) return { ok: false, error: 'Periode aktif tanpa penilaian 360° — tidak ada ringkasan yang dapat diimpor.' };

  const [{ data: aspRows, error: aspErr }, { data: qualRows, error: qualErr }] = await Promise.all([
    db.from('culture_aspects').select('name').eq('period_id', ap.id),
    db.from('qualitative_questions').select('text').eq('period_id', ap.id),
  ]);
  if (aspErr || qualErr) return { ok: false, error: 'Gagal membaca aspek/pertanyaan periode aktif' };
  const aspectNames = new Set((aspRows ?? []).map((a) => a.name));
  const questionTexts = new Set((qualRows ?? []).map((q) => q.text));

  // Nama + dept + laporan periode aktif, per potongan id (cegah URL .in() kepanjangan; ≤150 baris/potongan).
  const ids = items.map((i) => i.employeeId);
  const empBy = new Map<string, { name: string; dept: string | null }>();
  const repBy = new Map<string, { id: string; status: string; content: unknown }>();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const [{ data: emps, error: e1 }, { data: reps, error: e2 }] = await Promise.all([
      db.from('employees').select('id, name, dept').in('id', chunk),
      db.from('final_reports').select('id, employee_id, status, content').eq('period_id', ap.id).in('employee_id', chunk),
    ]);
    // Gagal baca status = tolak (kunci Final gagal tertutup).
    if (e1 || e2) return { ok: false, error: 'Gagal membaca data pegawai/laporan' };
    (emps ?? []).forEach((e) => empBy.set(e.id, { name: e.name, dept: e.dept ?? null }));
    (reps ?? []).forEach((r) => repBy.set(r.employee_id, r));
  }

  const skipped: { name: string; reason: string }[] = [];
  const failed: { name: string; reason: string }[] = [];
  const todo: typeof items = [];
  for (const it of items) {
    const emp = empBy.get(it.employeeId);
    const name = emp?.name ?? it.employeeId;
    if (!emp) { skipped.push({ name, reason: 'Pegawai tidak ditemukan' }); continue; }
    const denied = await writer.checkTarget(it.employeeId, { dept: emp.dept });
    if (denied) { skipped.push({ name, reason: denied }); continue; }
    if (repBy.get(it.employeeId)?.status === 'finalized') { skipped.push({ name, reason: 'Laporan sudah Final' }); continue; }
    const badKey = [...Object.keys(it.aspect ?? {}).filter((k) => !aspectNames.has(k)),
      ...Object.keys(it.qual ?? {}).filter((k) => !questionTexts.has(k)),
      ...Object.keys(it.notes ?? {}).filter((k) => !(PDF_NOTE_KEYS as readonly string[]).includes(k))][0];
    if (badKey != null) { skipped.push({ name, reason: `"${badKey}" bukan aspek/pertanyaan/isian PDF periode aktif` }); continue; }
    todo.push(it);
  }

  // Laporan baru (belum ada baris) butuh Skor Akhir live → potongan telat diterapkan SEKALI untuk
  // semuanya (computeFinal per pegawai lalu melewatinya).
  const newIds = todo.filter((it) => !repBy.has(it.employeeId)).map((it) => it.employeeId);
  let lateErr: string | null = null;
  if (newIds.length) {
    try { await refreshLatePenalties(ap.id, newIds); } catch (e) { lateErr = e instanceof Error ? e.message : String(e); }
  }

  let saved = 0;
  const one = async (it: (typeof items)[number]) => {
    const name = empBy.get(it.employeeId)!.name;
    const existing = repBy.get(it.employeeId);
    const prev = ((existing?.content ?? {}) as Record<string, unknown>);
    const next: Record<string, unknown> = { ...prev };
    if (it.aspect) next.aspectSummaries = mergeSummaryOverwrite(prev.aspectSummaries as Record<string, string> | undefined, it.aspect);
    if (it.qual) next.qualSummaries = mergeSummaryOverwrite(prev.qualSummaries as Record<string, string> | undefined, it.qual);
    if (it.notes) next.pdfNotes = mergeSummaryOverwrite(prev.pdfNotes as Record<string, string> | undefined, it.notes);

    if (existing) {
      const { data: upd, error } = await db.from('final_reports').update({ content: next }).eq('id', existing.id).select('id');
      if (error) { failed.push({ name, reason: error.message }); return; }
      if (!upd || upd.length === 0) { failed.push({ name, reason: 'akses ditolak / laporan tak ditemukan' }); return; }
    } else {
      if (lateErr) { failed.push({ name, reason: lateErr }); return; }
      const cf = await computeFinalSafe(db, ap.id, ap.has_360, it.employeeId, { skipLateRefresh: true });
      if (!cf.ok) { failed.push({ name, reason: cf.error }); return; }
      const { error } = await db.from('final_reports').insert({
        employee_id: it.employeeId, period_id: ap.id, final_score: cf.final, status: 'draft', content: next,
      });
      if (error) { failed.push({ name, reason: error.message }); return; }
    }
    saved += 1;
    const kinds = [it.aspect && 'ringkasan aspek', it.qual && 'ringkasan pertanyaan kualitatif', it.notes && 'isian PDF Pegawai'].filter(Boolean).join(' & ');
    await logReportAction(writer, {
      action: 'report.import_summary', category: 'laporan',
      summary: `Mengimpor ${kinds} dari Excel untuk ${name}`,
      targetType: 'employee', targetId: it.employeeId, targetLabel: name,
      meta: { via_grant: writer.viaGrant, aspect_items: Object.keys(it.aspect ?? {}).length, qual_items: Object.keys(it.qual ?? {}).length, notes_items: Object.keys(it.notes ?? {}).length },
    });
  };
  // Paralel terbatas (8) — ratusan pegawai tetap selesai dalam batas waktu Server Action.
  for (let i = 0; i < todo.length; i += 8) await Promise.all(todo.slice(i, i + 8).map(one));

  revalidatePath('/admin/laporan');
  revalidatePath('/laporan/[employeeId]', 'page');
  return { ok: true, saved, skipped, failed };
}

/** Buang usulan Claude yang sudah dipakai atau ditolak HRD (0070). Tidak menyentuh laporan. HRD Mode Admin saja. */
const DropProposalInput = z.object({
  employeeId: z.string().uuid(), kind: z.enum(['aspect', 'qual', 'notes']), keys: z.array(z.string().min(1).max(1000)).min(1).max(30),
});
export async function dropSummaryProposal(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = DropProposalInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Permintaan tidak valid' };
  const { employeeId, kind, keys } = parsed.data;
  const actor = await resolveReportWriteActor(await createClient(), employeeId);
  if (!actor.ok) return { ok: false, error: actor.error };
  if (actor.viaGrant) return { ok: false, error: 'Hanya HRD Admin yang dapat meninjau usulan ini.' };
  const admin = createAdminClient() as unknown as Awaited<ReturnType<typeof createClient>>;
  const { data: ap } = await admin.from('periods').select('id').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };
  try {
    await dropProposalKeys(admin, { employeeId, periodId: ap.id, kind }, keys);
  } catch {
    return { ok: false, error: 'Usulan gagal dihapus. Coba lagi.' };
  }
  revalidatePath(`/laporan/${employeeId}`);
  return { ok: true };
}

/**
 * RINGKAS OTOMATIS (Gemini / Claude) — EKSPERIMEN, hanya dev/staging (gerbang `aiSummaryEnabled`, gagal tertutup).
 * HRD menekan tombol sendiri (hemat token). Otorisasi = penulis ringkasan (resolveReportWriteActor:
 * HRD Mode Admin / grant Review Meringkas+ berlingkup, bukan laporan sendiri untuk grant).
 * Bahan = komentar mentah ANONIM (byAspect/essays) yang dimuat di server — L3 (nama penilai) tak ikut,
 * nama & divisi pegawai juga tak dikirim. Hasil = SARAN; tidak disimpan — HRD memilih memakainya.
 * Model, harga, kurs & prompt = Pengaturan AI (satu untuk semua, lib/ai/settings.ts); versinya dicatat.
 */
const AiSummaryInput = z.object({
  employeeId: z.string().uuid(),
  // aspect = per aspek · qual = per pertanyaan esai · notes = Kesimpulan + Masukan Lain (isian PDF Pegawai)
  kind: z.enum(['aspect', 'qual', 'notes']),
});
export type AiSummaryResult =
  | { ok: true; summaries: Record<string, string>; skipped: string[]; model: string; version: number; usage: AiUsage; cost: AiCost }
  | { ok: false; error: string; model?: string; version?: number; usage?: AiUsage; cost?: AiCost };

export async function suggestSummariesAI(raw: unknown): Promise<AiSummaryResult> {
  if (!aiSummaryEnabled()) return { ok: false, error: 'Ringkas otomatis tidak aktif di lingkungan ini.' };
  const parsed = AiSummaryInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Permintaan tidak valid' };
  const { employeeId, kind } = parsed.data;

  const supabase = await createClient();
  const actor = await resolveReportWriteActor(supabase, employeeId);
  if (!actor.ok) return { ok: false, error: actor.error };

  const admin = createAdminClient();
  const { data: ap } = await admin.from('periods').select('id, label, has_360').eq('status', 'active').limit(1).maybeSingle();
  if (!ap) return { ok: false, error: 'Tidak ada periode aktif' };
  if (!ap.has_360) return { ok: false, error: 'Periode aktif tanpa 360°.' };
  const { data: fr } = await admin.from('final_reports').select('status').eq('employee_id', employeeId).eq('period_id', ap.id).maybeSingle();
  if (fr?.status === 'finalized') return { ok: false, error: 'Laporan sudah final — Buka Kembali (ke Draf) dulu.' };

  const loaded = await loadReport(admin, employeeId, ap);
  if (!loaded) return { ok: false, error: 'Data tidak ditemukan.' };
  const data = withoutNamedFeedback(loaded); // L3 dibuang sebelum apa pun disusun

  // Bahan per jenis (Prompt PA v2.0): skor aspek & sebaran nilai ikut dikirim; tanpa nama/divisi/jenis penilai.
  const scores = data.aspects.map((a) => ({ name: a.name, score: a.score }));
  const allKeys = kind === 'aspect' ? data.aspects.map((a) => a.name) : kind === 'qual' ? data.qualQuestions : [...PDF_NOTE_KEYS];
  const mat = kind === 'aspect' ? buildAspectMaterial(data.byAspect, allKeys, scores)
    : kind === 'qual' ? buildQualMaterial(data.essays, allKeys, data.byAspect, scores)
    : (() => { const text = buildNotesMaterial(data); return { text, keys: text ? allKeys : [] }; })();
  if (!mat.keys.length) return { ok: false, error: 'Belum ada komentar penilai yang dapat diringkas.' };

  const cfg = await loadAiSettings(admin);
  if (!cfg.model) return { ok: false, error: 'Model AI belum dipilih — atur dulu di halaman Pengaturan AI (menu Administrasi).' };
  const task = kind === 'aspect' ? cfg.aspectPrompt : kind === 'qual' ? cfg.qualPrompt : cfg.notesPrompt;
  // Penyedia (Claude/Gemini) dipilih dari nama model — lib/ai/provider.ts.
  const res = await summarize(composePrompt(cfg.rulesPrompt, task), mat.text, mat.keys, SUMMARY_MAX_LEN, cfg.model);
  // Harga kosong di Pengaturan AI → harga resmi yang diketahui (effectivePrices). Bila fallback server
  // Claude melayani dengan model lain, biaya tetap dihitung dengan harga model yang dipilih (perkiraan).
  const cost = res.usage ? costOf(res.usage, effectivePrices(cfg)) : undefined;
  const label = cfg.model;

  // Catat pemakaian (tanpa isi komentar/ringkasan) agar total token bisa ditelusuri.
  await logReportAction(actor, {
    action: 'report.ai_summary', category: 'laporan',
    summary: `Ringkas otomatis (${kind === 'aspect' ? 'aspek' : kind === 'qual' ? 'kualitatif' : 'kesimpulan & masukan lain'}) — ${res.ok ? 'berhasil' : 'gagal'}`,
    targetType: 'employee', targetId: employeeId, targetLabel: data.emp.name,
    meta: { via_grant: actor.viaGrant, model: res.model ?? null, prompt_version: cfg.version, ...(res.usage ?? {}), cost_idr: cost ? Math.round(cost.idr * 100) / 100 : null },
  });

  if (!res.ok) return { ok: false, error: res.error, model: label, version: cfg.version, usage: res.usage, cost };
  return {
    ok: true, summaries: res.summaries, model: label, version: cfg.version, usage: res.usage, cost: cost!,
    skipped: allKeys.filter((k) => !res.summaries[k]),
  };
}
