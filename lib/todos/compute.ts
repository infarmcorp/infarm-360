import { createAdminClient, type createClient } from '@/lib/supabase/server';
import { finalScoreOf, kpiAvgOf, hasScoreDrift } from '@/lib/scoring';
import { fetchAllPaged, fetchAllByIds } from '@/lib/supabase/paginate';
import { canActAsSupervisor, canHrdSign, planTitle } from '@/lib/dev-plan';
import { loadManagedOrphans } from '@/lib/orphan-team';
import { direksiReach, kpiHandled, managerReach } from '@/lib/team-reach';
import { loadSupervisorResolver } from '@/lib/dev-plan-server';

/**
 * Tugas & Notifikasi in-app — DITURUNKAN dari data yang sudah ada (tanpa tabel baru).
 * Dihitung sekali di layout `(app)` lalu ditampilkan di sidebar. Setiap kueri di-scope
 * per peran + dibungkus best-effort: kegagalan satu bagian tak menjatuhkan yang lain,
 * dan tak pernah memblokir render halaman.
 */
export type TodoTone = 'amber' | 'emerald' | 'indigo' | 'rose' | 'blue';
export type TodoItem = { id: string; label: string; href: string; tone: TodoTone };

type SB = Awaited<ReturnType<typeof createClient>>;
type Role = 'employee' | 'spv' | 'manager' | 'hrd' | 'direksi';

/** Hasil query, atau lempar bila gagal — gagal baca tak boleh terhitung "0 tugas". */
function must<T extends { error: unknown }>(res: T): T {
  if (res.error) throw new Error('Gagal membaca tugas');
  return res;
}

/**
 * `strict` (koneksi Claude, audit MCP temuan 6): bagian yang gagal dibaca MELEMPAR, bukan dilewati — jawaban "tidak ada
 * tugas" saat database gagal akan menyesatkan. Tanpa `strict` (menu samping) tiap bagian tetap best-effort sendiri-sendiri.
 */
export async function getTodos(
  supabase: SB, userId: string, role: Role, hrdMode: 'admin' | 'spv', opts: { strict?: boolean } = {},
): Promise<TodoItem[]> {
  const strict = opts.strict === true;
  const part = <T,>(p: Promise<T>, fallback: T): Promise<T> => (strict ? p : p.catch(() => fallback));
  try {
    const { data: ap } = must(await supabase
      .from('periods').select('id, has_360, form_open, status').eq('status', 'active').limit(1).maybeSingle());
    if (!ap) return [];

    const assesses = role !== 'hrd' || hrdMode === 'spv';     // HRD murni tak punya "Penilaian Saya"
    const isSpvLike = role === 'spv' || (role === 'hrd' && hrdMode === 'spv');

    const [assessPending, requestNews, reportReady, kpiMissing, hrdTodos, direksiTodos] = await Promise.all([
      assesses && ap.has_360 && ap.form_open ? part(countAssessPending(supabase, ap.id, userId), 0) : Promise.resolve(0),
      assesses && ap.has_360 ? part(myRequestNews(supabase, ap.id, userId), { ajuanToDo: 0, decided: 0 }) : Promise.resolve({ ajuanToDo: 0, decided: 0 }),
      (role === 'employee' || role === 'spv' || role === 'manager') ? part(countReportReady(supabase, ap.id, userId), 0) : Promise.resolve(0),
      isSpvLike || role === 'manager' || role === 'direksi' ? part(countKpiMissing(supabase, ap.id, userId, role), null) : Promise.resolve(null),
      role === 'hrd' && hrdMode === 'admin' ? part(hrdAdminTodos(supabase, ap.id, ap.has_360, strict), []) : Promise.resolve([] as TodoItem[]),
      role === 'direksi' ? part(direksiSuksesi(supabase), []) : Promise.resolve([] as TodoItem[]),
    ]);

    const items: TodoItem[] = [];
    if (assessPending > 0) items.push({ id: 'assess', tone: 'amber', href: '/penilaian', label: `${assessPending} penilaian 360° menunggu diisi` });
    // Keputusan HRD atas permohonan pegawai — dulu hanya terlihat di tab Pengajuan (audit 2026-10-02).
    if (requestNews.ajuanToDo > 0) items.push({ id: 'ajuan-approved', tone: 'rose', href: '/penilaian', label: `${requestNews.ajuanToDo} ajuan Anda disetujui HRD — wajib dinilai sebelum deadline` });
    if (requestNews.decided > 0) items.push({ id: 'request-decided', tone: 'blue', href: '/penilaian?tab=pengajuan', label: `${requestNews.decided} permohonan Anda sudah diputuskan HRD` });
    if (reportReady > 0) items.push({ id: 'report', tone: 'emerald', href: '/laporan', label: 'Laporan Hasil Anda sudah final' });
    if (kpiMissing && kpiMissing.missing > 0) items.push({ id: 'kpi', tone: 'indigo', href: '/kpi', label: `${kpiMissing.missing} anggota belum ada KPI ${kpiMissing.ym}` });
    items.push(...hrdTodos, ...direksiTodos);
    items.push(...(await devPlanTodos(userId, hrdMode, strict)));
    return items;
  } catch (e) {
    if (strict) throw e;
    return [];
  }
}

/** Penilaian 360° yang ditugaskan ke user tapi belum 'submitted' (periode aktif). */
async function countAssessPending(supabase: SB, periodId: string, userId: string): Promise<number> {
  const [{ data: maps }, { data: subs }] = await Promise.all([
    // Hanya pemetaan AKTIF (selaras halaman /penilaian) — pemetaan terhapus/nonaktif tak dihitung.
    supabase.from('mappings').select('target_id').eq('period_id', periodId).eq('assessor_id', userId).eq('is_active', true).then(must),
    // 'invalidated' (dibatalkan HRD, 0046) = bukan lagi tugas.
    supabase.from('assessments').select('target_id').eq('period_id', periodId).eq('assessor_id', userId).in('status', ['submitted', 'invalidated']).then(must),
  ]);
  if (!maps?.length) return 0;
  const done = new Set((subs ?? []).map((s) => s.target_id));
  return maps.filter((m) => !done.has(m.target_id)).length;
}

/**
 * Kabar permohonan milik penilai (periode aktif):
 *  - ajuanToDo: AJUAN ("tambah rekan") yang DISETUJUI HRD tapi belum dikirim — tetap tampil sampai
 *    dinilai, karena Ajuan yang tak terkirim saat deadline kena potongan −3 (Q3 2026 dst.).
 *  - decided: permohonan lain yang diputuskan HRD dalam 7 hari terakhir (ditolak, atau koreksi/hapus
 *    disetujui) — pemberitahuan sementara, tanpa status "sudah dibaca".
 */
async function myRequestNews(supabase: SB, periodId: string, userId: string): Promise<{ ajuanToDo: number; decided: number }> {
  const [{ data: reqs }, { data: done }, { data: maps }] = await Promise.all([
    supabase.from('relation_correction_requests').select('kind, status, target_id, reviewed_at')
      .eq('period_id', periodId).eq('assessor_id', userId).in('status', ['approved', 'rejected']).then(must),
    supabase.from('assessments').select('target_id').eq('period_id', periodId).eq('assessor_id', userId).in('status', ['submitted', 'invalidated']).then(must),
    supabase.from('mappings').select('target_id').eq('period_id', periodId).eq('assessor_id', userId).eq('is_active', true).then(must),
  ]);
  const activeTargets = new Set((maps ?? []).map((m) => m.target_id));
  const doneSet = new Set((done ?? []).map((a) => a.target_id));
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  let ajuanToDo = 0, decided = 0;
  for (const r of reqs ?? []) {
    if (r.kind === 'add' && r.status === 'approved') {
      if (activeTargets.has(r.target_id) && !doneSet.has(r.target_id)) ajuanToDo++;
    } else if (r.reviewed_at && Date.parse(r.reviewed_at) >= weekAgo) {
      decided++;
    }
  }
  return { ajuanToDo, decided };
}

/** Laporan Hasil user yang sudah difinalisasi pada periode aktif. */
async function countReportReady(supabase: SB, periodId: string, userId: string): Promise<number> {
  const { count } = must(await supabase
    .from('final_reports').select('*', { count: 'exact', head: true })
    .eq('period_id', periodId).eq('employee_id', userId).eq('status', 'finalized'));
  return count ?? 0;
}

/** Anggota tim SPV yang belum punya skor KPI di bulan TERAKHIR periode aktif. */
async function countKpiMissing(supabase: SB, periodId: string, userId: string, role: Role): Promise<{ missing: number; ym: string } | null> {
  let ids: string[];
  if (role === 'manager' || role === 'direksi') {
    ids = kpiHandled(role === 'manager' ? await managerReach(userId) : await direksiReach()).filter((p) => p.isActive).map((p) => p.id);
  } else {
    const { data: team } = must(await supabase.from('spv_team_members').select('employee_id').eq('spv_id', userId));
    // HRD Mode SPV: + anak buah SPV yang keluar.
    const orphans = role === 'hrd' ? (await loadManagedOrphans()).filter((o) => o.isActive && o.id !== userId).map((o) => o.id) : [];
    ids = [...new Set([...(team ?? []).map((t) => t.employee_id), ...orphans])];
  }
  if (!ids.length) return null;
  const { data: months } = must(await supabase.from('period_months').select('ym').eq('period_id', periodId).order('ym', { ascending: false }).limit(1));
  const ym = months?.[0]?.ym;
  if (!ym) return null;
  const { data: have } = must(await supabase.from('kpi_scores').select('employee_id').eq('ym', ym).in('employee_id', ids));
  return { missing: ids.length - new Set((have ?? []).map((h) => h.employee_id)).size, ym };
}

/**
 * Laporan belum Final = pegawai AKTIF (internal, non-Direksi) yang laporannya belum Final. Dihitung per orang,
 * bukan "jumlah aktif − jumlah Final": laporan Final milik Direksi / pegawai yang sudah keluar tidak boleh
 * mengurangi hitungan pegawai aktif (dulu tugas ini bisa hilang padahal masih ada laporan belum Final).
 */
export function countPendingReports(activeIds: string[], finalizedIds: string[]): number {
  const done = new Set(finalizedIds);
  return activeIds.filter((id) => !done.has(id)).length;
}

/** Tugas HRD Admin: koreksi relasi menunggu + penilaian 360 belum lengkap + laporan belum final. */
async function hrdAdminTodos(supabase: SB, periodId: string, has360: boolean, strict: boolean): Promise<TodoItem[]> {
  const out: TodoItem[] = [];
  if (has360) {
    // Selaras kartu Progress 360: WAJIB dihitung sendiri; AJUAN (Opsional hasil permohonan pegawai yang
    // disetujui HRD) dipisah; Opsional biasa & Ad-Hoc tak dihitung. Selesai = submitted/invalidated (0046).
    const [maps, done, { data: ajuanReqs }] = await Promise.all([
      fetchAllPaged<{ assessor_id: string; target_id: string; mandatory: boolean }>((from, to) =>
        supabase.from('mappings').select('assessor_id, target_id, mandatory').eq('period_id', periodId).eq('is_active', true).eq('is_adhoc', false)
          .order('assessor_id').order('target_id').range(from, to)),
      fetchAllPaged<{ assessor_id: string; target_id: string }>((from, to) =>
        supabase.from('assessments').select('assessor_id, target_id').eq('period_id', periodId).in('status', ['submitted', 'invalidated'])
          .order('assessor_id').order('target_id').range(from, to)),
      supabase.from('relation_correction_requests').select('assessor_id, target_id').eq('period_id', periodId).eq('kind', 'add').eq('status', 'approved').then(must),
    ]);
    const doneSet = new Set(done.map((a) => `${a.assessor_id}|${a.target_id}`));
    const ajuanSet = new Set((ajuanReqs ?? []).map((r) => `${r.assessor_id}|${r.target_id}`));
    let wajib = 0, ajuan = 0;
    for (const m of maps) {
      const k = `${m.assessor_id}|${m.target_id}`;
      if (doneSet.has(k)) continue;
      if (m.mandatory) wajib++;
      else if (ajuanSet.has(k)) ajuan++;
    }
    if (wajib > 0) out.push({ id: 'hrd-progress', tone: 'amber', href: '/admin/progress', label: `${wajib} penilaian wajib belum lengkap` });
    if (ajuan > 0) out.push({ id: 'hrd-ajuan', tone: 'blue', href: '/admin/progress', label: `${ajuan} penilaian ajuan belum selesai` });
  }
  const [activeEmps, finalized, { count: corrCount }] = await Promise.all([
    fetchAllPaged<{ id: string }>((from, to) =>
      supabase.from('employees').select('id').eq('is_active', true).neq('role', 'direksi').eq('is_external', false)
        .order('id').range(from, to)),
    fetchAllPaged<{ employee_id: string }>((from, to) =>
      supabase.from('final_reports').select('employee_id').eq('period_id', periodId).eq('status', 'finalized')
        .order('employee_id').range(from, to)),
    supabase.from('relation_correction_requests').select('*', { count: 'exact', head: true }).eq('period_id', periodId).eq('status', 'pending').then(must),
  ]);
  // Permohonan pemetaan (koreksi relasi / hapus / tambah) menunggu keputusan HRD (Pemetaan → tab Permohonan).
  if ((corrCount ?? 0) > 0) out.push({ id: 'hrd-corr', tone: 'rose', href: '/admin/pemetaan', label: `${corrCount} permohonan pemetaan menunggu` });
  const pendingReports = countPendingReports(activeEmps.map((e) => e.id), finalized.map((r) => r.employee_id));
  if (pendingReports > 0) out.push({ id: 'hrd-final', tone: 'blue', href: '/admin/laporan', label: `${pendingReports} laporan belum difinalisasi` });
  // Laporan FINAL yang skornya sudah usang (KPI/360° berubah sejak difinalisasi).
  // Gagal baca → tanpa notifikasi ini (bukan angka salah), tugas HRD lain tetap tampil.
  const stale = await (strict ? countStaleFinalReports(supabase, periodId, has360) : countStaleFinalReports(supabase, periodId, has360).catch(() => 0));
  if (stale > 0) out.push({ id: 'hrd-stale', tone: 'amber', href: '/admin/laporan', label: `${stale} laporan Final berubah — perbarui di Review & Finalisasi` });
  return out;
}

/**
 * Hitung laporan FINAL yang Skor Akhir TERSIMPAN-nya beda dari skor TERKINI — artinya
 * KPI/360° berubah setelah finalisasi (pegawai masih melihat angka lama).
 * Bandingkan final_score tersimpan vs finalScoreOf(KPI,360) terkini.
 */
export async function countStaleFinalReports(supabase: SB, periodId: string, has360: boolean): Promise<number> {
  const { data: reports } = await supabase.from('final_reports')
    .select('employee_id, final_score').eq('period_id', periodId).eq('status', 'finalized');
  if (!reports?.length) return 0;
  const ids = reports.map((r) => r.employee_id);

  const { data: months } = await supabase.from('period_months').select('ym').eq('period_id', periodId);
  const yms = (months ?? []).map((m) => m.ym);
  // Semua pegawai Final × bulan periode bisa > 1.000 baris → chunk id + paginasi (gagal = lempar).
  const kpi = yms.length
    ? await fetchAllByIds<{ employee_id: string; score: number }>(ids, (chunk, from, to) =>
        supabase.from('kpi_scores').select('employee_id, ym, score').in('employee_id', chunk).in('ym', yms)
          .order('employee_id').order('ym').range(from, to))
    : [];
  const kpiValsBy = new Map<string, number[]>();
  kpi.forEach((r) => kpiValsBy.set(r.employee_id, [...(kpiValsBy.get(r.employee_id) ?? []), Number(r.score)]));

  const { data: r360 } = await supabase.from('result_360').select('employee_id, score').eq('period_id', periodId);
  const s360By = new Map((r360 ?? []).map((r) => [r.employee_id, r.score]));

  let n = 0;
  for (const rep of reports) {
    const kpiAvg = kpiAvgOf(kpiValsBy.get(rep.employee_id) ?? []);
    const live = finalScoreOf(kpiAvg, s360By.get(rep.employee_id) ?? null, has360);
    if (hasScoreDrift(live, rep.final_score)) n++;
  }
  return n;
}

/** Direksi: usulan suksesi yang diajukan HRD & menunggu ACC. */
async function direksiSuksesi(supabase: SB): Promise<TodoItem[]> {
  const { count } = must(await supabase
    .from('succession_plans').select('*', { count: 'exact', head: true }).eq('status', 'submitted'));
  return (count ?? 0) > 0
    ? [{ id: 'dir-suksesi', tone: 'indigo', href: '/suksesi', label: `${count} usulan suksesi menunggu persetujuan` }]
    : [];
}

/**
 * Rencana Pengembangan (0055) — dibaca service_role (atasan tak punya RLS baca rencana tim). Hanya periode laporan
 * yang rencananya belum ditutup HRD. Tabel belum ada / gagal → tanpa item (best-effort).
 *   Pemilik (mode base, bukan Direksi): rencana periode Final terbaru belum dikirim / perlu perbaikan.
 *   Atasan (mode base): rencana tim Menunggu Atasan. HRD posisi (Mode Admin): Menunggu HRD.
 */
async function devPlanTodos(userId: string, hrdMode: 'admin' | 'spv', strict: boolean): Promise<TodoItem[]> {
  try {
    const admin = createAdminClient() as unknown as SB;
    const { data: me } = must(await admin.from('employees').select('role, is_hrd_admin, is_coordinator, hrd_sections').eq('id', userId).maybeSingle());
    if (!me) return [];
    const actor = { id: userId, ...me };
    const out: TodoItem[] = [];
    const { data: openPeriods } = must(await admin.from('periods').select('id, label, start_date').is('dev_plan_closed_at', null));
    if (!openPeriods?.length) return [];
    const openIds = openPeriods.map((p) => p.id);

    if (hrdMode !== 'admin' && me.role !== 'direksi') {
      const { data: mine } = must(await admin.from('final_reports').select('period_id').eq('employee_id', userId).eq('status', 'finalized').in('period_id', openIds));
      const latest = openPeriods.filter((p) => (mine ?? []).some((m) => m.period_id === p.id))
        .sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
      if (latest) {
        const { data: plan } = must(await admin.from('development_plans').select('status').eq('employee_id', userId).eq('source_period_id', latest.id).maybeSingle());
        const st = plan?.status ?? null;
        if (st === 'revision') out.push({ id: 'devplan-revise', tone: 'rose', href: `/pengembangan?tab=saya&period=${latest.id}`, label: 'Rencana Pengembangan Anda perlu perbaikan' });
        else if (st === null || st === 'draft') out.push({ id: 'devplan-fill', tone: 'amber', href: `/pengembangan?tab=saya&period=${latest.id}`, label: `Isi ${planTitle(latest.label)}` });
      }
      // Catatan sesi 1-on-1 (0056) yang belum ditanggapi pemilik rencana.
      const { data: myPlans } = must(await admin.from('development_plans').select('id').eq('employee_id', userId).in('source_period_id', openIds));
      if (myPlans?.length) {
        const { data: open } = must(await admin.from('development_plan_sessions').select('id')
          .in('plan_id', myPlans.map((p) => p.id)).eq('kind', 'one_on_one').is('employee_note', null));
        if (open?.length) out.push({ id: 'devplan-respond', tone: 'blue', href: '/pengembangan?tab=saya', label: `${open.length} catatan sesi 1-on-1 menunggu tanggapan Anda` });
      }
    }

    const { data: waiting } = must(await admin.from('development_plans').select('employee_id, status')
      .in('source_period_id', openIds).in('status', ['waiting_supervisor', 'waiting_hrd']));
    if (waiting?.length) {
      const resolve = await loadSupervisorResolver(admin);
      // Rencana milik pegawai yang sudah nonaktif hanya bisa dilihat → bukan tugas siapa pun.
      const { data: emps } = must(await admin.from('employees').select('id, role').eq('is_active', true).in('id', [...new Set(waiting.map((w) => w.employee_id))]));
      const roleBy = new Map((emps ?? []).map((e) => [e.id, e.role]));
      let asSup = 0, asHrd = 0;
      for (const w of waiting) {
        if (!roleBy.has(w.employee_id)) continue;
        const info = resolve({ id: w.employee_id, role: roleBy.get(w.employee_id) ?? null });
        if (w.status === 'waiting_supervisor' && canActAsSupervisor(info, actor, w.employee_id, hrdMode) && hrdMode !== 'admin') asSup++;
        if (w.status === 'waiting_hrd' && canHrdSign(actor, hrdMode)) asHrd++;
      }
      if (asSup > 0) out.push({ id: 'devplan-sup', tone: 'indigo', href: '/pengembangan?tab=tim', label: `${asSup} rencana pengembangan tim menunggu komentar Anda` });
      if (asHrd > 0) out.push({ id: 'devplan-hrd', tone: 'indigo', href: '/admin/pengembangan', label: `${asHrd} rencana pengembangan menunggu keputusan HRD` });
    }
    return out;
  } catch (e) {
    if (strict) throw e;
    return [];
  }
}
