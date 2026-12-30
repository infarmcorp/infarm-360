/**
 * Isi jawaban alat MCP tentang DIRI SENDIRI (orang lain → team-data.ts). Semua fungsi menerima `employeeId` dari TOKEN (lib/mcp/auth.ts) dan membaca via service_role,
 * jadi: (1) tiap query wajib menyaring employeeId, (2) hanya laporan FINAL, (3) jawaban disusun dari DAFTAR KOLOM yang
 * diizinkan (sama dengan Laporan Hasil Saya) — komentar mentah & nama penilai tak pernah ikut.
 */
import type { createClient } from '@/lib/supabase/server';
import { loadReport, withoutRaw, type ReportData } from '@/lib/report';
import { loadPlan, loadSessions, planWindow, type PlanItemRow, type PlanRow } from '@/lib/dev-plan-server';
import {
  ITEM_PROGRESS_LABEL, OVERALL_LABEL, PLAN_ITEM_FIELDS, type PlanItem, SESSION_KIND_LABEL, nextQuarterLabel, ownerCanEdit, planStatusLabel, planTitle,
} from '@/lib/dev-plan';
import { DEV_PLAN_OFF } from '@/lib/dev-plan-write';
import { putPlanProposal } from '@/lib/plan-proposals';
import { logAuditAsService } from '@/lib/audit/log';
import { getTodos } from '@/lib/todos/compute';
import { perfLabelOf, roundScore } from '@/lib/scoring';
import { formatDateTimeWib } from '@/lib/datetime';
import { fetchAllByIds } from '@/lib/supabase/paginate';
import { reporterRef } from '@/lib/violation-ref';
import { loadMyViolationReports, sortViolations, violationCategoryLabel, VIOLATION_STATUS_LABEL } from '@/lib/outside-notes';
import { McpUserError } from './answer';
import { dueIsPast } from './due';

export type Db = Awaited<ReturnType<typeof createClient>>;
export type Quarter = { id: string; label: string; has_360: boolean; start_date: string };

export const COMPARE_MAX = 4;
const todayWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

/** Kuartal yang laporan pegawai ini sudah Final, terbaru dulu. Gagal baca = lempar, bukan daftar kosong. */
export async function finalQuarters(db: Db, employeeId: string): Promise<Quarter[]> {
  const fr = await db.from('final_reports').select('period_id').eq('employee_id', employeeId).eq('status', 'finalized');
  if (fr.error) throw new Error(fr.error.message);
  const ids = [...new Set((fr.data ?? []).map((r) => r.period_id))];
  if (!ids.length) return [];
  const p = await db.from('periods').select('id, label, has_360, start_date').in('id', ids).order('start_date', { ascending: false });
  if (p.error) throw new Error(p.error.message);
  return p.data ?? [];
}

const quarterKey = (s: string) => {
  const t = s.toLowerCase();
  const q = /(?:q|kuartal|triwulan|tw)\s*-?\s*([1-4])\b/.exec(t)?.[1];
  return q ? { q, year: /\b(20\d{2})\b/.exec(t)?.[1] ?? null } : null;
};

/** Cocokkan "Q3 2026" / "kuartal 3"; tanpa tahun = kuartal itu yang terbaru. `list` urut terbaru dulu. */
export function matchQuarter<T extends { label: string }>(list: T[], text: string): T | undefined {
  const t = text.trim(), want = quarterKey(t);
  return list.find((q) => q.label.toLowerCase() === t.toLowerCase())
    ?? (want ? list.find((q) => { const k = quarterKey(q.label); return k?.q === want.q && (!want.year || k.year === want.year); }) : undefined);
}

export const NO_FINAL = 'Belum ada laporan yang sudah Final.';

/**
 * Sebab belum ada laporan Final, supaya Claude tidak menjanjikan laporan yang tidak akan ada (eval P07: pegawai baru
 * diberi kesan laporan Q3-nya menyusul). "Belum Final" = laporannya ada tetapi belum difinalisasi; selain itu tidak ada data.
 */
export async function noFinalReason(db: Db, employeeId: string): Promise<string> {
  const fr = await db.from('final_reports').select('period_id, status').eq('employee_id', employeeId);
  if (fr.error) throw new Error(fr.error.message);
  const ids = [...new Set((fr.data ?? []).filter((r) => r.status !== 'finalized').map((r) => r.period_id))];
  if (ids.length) {
    const p = await db.from('periods').select('label, start_date').in('id', ids).order('start_date', { ascending: false });
    if (p.error) throw new Error(p.error.message);
    const labels = (p.data ?? []).map((x) => x.label).join(', ');
    return `${NO_FINAL} Laporan ${labels} sedang disusun dan baru bisa dibuka setelah HRD memfinalisasinya. Tidak ada laporan untuk kuartal lain.`;
  }
  return `${NO_FINAL} Tidak ada data penilaian untuk pengguna ini di kuartal mana pun. Jangan menjanjikan laporan akan menyusul; `
    + 'bila pengguna merasa seharusnya ada (mis. sudah bekerja selama periode penilaian), sarankan menghubungi HRD.';
}

/** Kuartal Final yang disebut pengguna. Kosong = terbaru. Daftar kosong: pemanggil memberi sebabnya (noFinalReason). */
export function pickQuarter(quarters: Quarter[], text?: string): Quarter {
  const list = quarters.map((q) => q.label).join(', ');
  if (!quarters.length) throw new McpUserError(NO_FINAL);
  if (!text?.trim()) return quarters[0];
  const hit = matchQuarter(quarters, text);
  if (!hit) throw new McpUserError(`Kuartal itu tidak ada atau laporannya belum Final. Yang tersedia: ${list}.`);
  return hit;
}

async function finalReport(db: Db, employeeId: string, q: Quarter): Promise<ReportData> {
  const rep = await loadReport(db, employeeId, q);
  // Diperiksa ulang: laporan bisa dibuka kembali ke draf di antara dua pembacaan.
  if (!rep || rep.status !== 'finalized') throw new McpUserError(`Laporan ${q.label} belum Final.`);
  return withoutRaw(rep);
}

const score = (n: number | null) => (n == null ? null : roundScore(n));
const rated = (n: number | null) => ({ skor: score(n), kategori: n == null ? null : perfLabelOf(roundScore(n)) });

export const quarterResult = async (db: Db, employeeId: string, q: Quarter) =>
  reportAnswer(db, employeeId, q, await finalReport(db, employeeId, q));

/** Kolom laporan yang boleh keluar. Komentar mentah tidak ada di sini; pemanggil yang berhak menambahkannya sendiri. */
export async function reportAnswer(db: Db, employeeId: string, q: Quarter, rep: ReportData) {
  const months = await db.from('period_months').select('ym').eq('period_id', q.id);
  if (months.error) throw new Error(months.error.message);
  const yms = (months.data ?? []).map((m) => m.ym);
  const kpi = await db.from('kpi_scores').select('ym, score').eq('employee_id', employeeId).in('ym', yms).order('ym');
  if (kpi.error) throw new Error(kpi.error.message);
  return {
    kuartal: q.label,
    skor_akhir: rated(rep.finalScore),
    kpi: { rerata: score(rep.kpiAvg), per_bulan: (kpi.data ?? []).map((k) => ({ bulan: k.ym, skor: score(Number(k.score)) })) },
    umpan_balik_360: q.has_360
      ? {
          ...rated(rep.s360),
          potongan_telat_menilai: rep.latePenalty360,
          aspek: rep.aspects.map((a) => ({
            nama: a.name, skor: score(a.score), penilaian_diri: score(a.self), ringkasan_hrd: rep.aspectSummaries[a.name]?.trim() || null,
          })),
          ringkasan_pertanyaan: rep.qualSummaries,
          catatan_hrd: rep.pdfNotes,
        }
      : null,
  };
}

const diff = (now: number | null, before: number | null) =>
  (now == null || before == null ? null : roundScore(roundScore(now) - roundScore(before)));

export async function compareQuarters(db: Db, employeeId: string, quarters: Quarter[]) {
  if (quarters.length < 2) throw new McpUserError('Perbandingan butuh minimal dua kuartal yang laporannya sudah Final.');
  const picked = quarters.slice(0, COMPARE_MAX).reverse(); // terlama → terbaru
  const reps = await Promise.all(picked.map((q) => finalReport(db, employeeId, q)));
  return {
    kuartal: reps.map((r, i) => ({
      nama: picked[i].label, skor_akhir: score(r.finalScore), kpi: score(r.kpiAvg), skor_360: score(r.s360),
      aspek: Object.fromEntries(r.aspects.map((a) => [a.name, score(a.score)])),
    })),
    perubahan: reps.slice(1).map((r, i) => {
      const prev = reps[i];
      const before = new Map(prev.aspects.map((a) => [a.name, a.score]));
      return {
        dari: picked[i].label, ke: picked[i + 1].label,
        skor_akhir: diff(r.finalScore, prev.finalScore), kpi: diff(r.kpiAvg, prev.kpiAvg), skor_360: diff(r.s360, prev.s360),
        aspek: Object.fromEntries(r.aspects.filter((a) => before.has(a.name)).map((a) => [a.name, diff(a.score, before.get(a.name) ?? null)])),
      };
    }),
  };
}

/**
 * Simpan USULAN rencana milik sendiri (0071, keputusan pemilik 2026-12-22 — audit MCP temuan 1 & 17). Rencananya sendiri
 * tidak berubah: pemilik memeriksa usulan di website lalu menekan Pakai Usulan (jalur savePlanDraft yang sama dengan
 * formulir). Syarat rencana terbuka diperiksa sekarang juga, supaya usulan yang pasti ditolak tidak disimpan.
 */
export async function proposePlan(db: Db, owner: { id: string; name: string; role: string }, q: Quarter, items: PlanItem[], origin: string) {
  // Ditegakkan di sini, bukan hanya arahan: Claude pernah mengganti tenggat yang disetujui dengan tanggal yang sudah lewat.
  const past = items.filter((i) => dueIsPast(i.due_text, todayWib()));
  if (past.length) {
    throw new McpUserError(`Belum disimpan: tenggat sudah lewat untuk ${past.map((i) => `"${i.area}" (${i.due_text})`).join('; ')}. Hari ini ${todayWib()}. Pakai tenggat yang disetujui pengguna, atau tanyakan tenggat baru; jangan memilih sendiri.`);
  }
  const win = await planWindow(db, owner.id, q.id);
  if (!win.ok) throw new McpUserError(win.error);
  const cur = await loadPlan(db, owner.id, q.id);
  if (cur.missing) throw new McpUserError(DEV_PLAN_OFF);
  if (!ownerCanEdit(cur.plan?.status ?? null, owner.role)) {
    throw new McpUserError('Rencana ini sedang ditinjau atau sudah disepakati, jadi isinya tidak bisa diubah.');
  }
  await putPlanProposal(db, { employeeId: owner.id, periodId: q.id }, items);
  await logAuditAsService({
    action: 'devplan.claude_proposal', category: 'pengembangan', summary: `Menyimpan usulan ${planTitle(q.label)} dari Claude`,
    targetType: 'employee', targetId: owner.id, targetLabel: owner.name, meta: { items: items.length },
  }, owner);
  return {
    status: 'Usulan, belum masuk rencana', jumlah_prioritas: items.length, dari_laporan: q.label,
    link: `${origin}/pengembangan?tab=saya&period=${q.id}`,
    isi_usulan: items.map((i) => Object.fromEntries(PLAN_ITEM_FIELDS.map((f) => [f.label, i[f.key]]))),
    catatan: `Tampilkan isi_usulan ke pengguna dan sebutkan bila ada yang berbeda dari yang disetujui. Rencananya belum berubah: pengguna perlu membuka link ini, memeriksa usulan, lalu menekan Pakai Usulan${cur.items.length ? ` (draf saat ini berisi ${cur.items.length} prioritas dan akan diganti)` : ''}. Usulan sebelumnya dari Claude untuk kuartal ini ikut diganti.`,
  };
}

/** Tanggal terakhir kuartal "Q3 2026" → "2026-09-30"; label lain → null. */
export function quarterEnd(label: string): string | null {
  const m = /^Q([1-4])\s+(\d{4})$/.exec(label.trim());
  return m ? new Date(Date.UTC(Number(m[2]), Number(m[1]) * 3, 0)).toISOString().slice(0, 10) : null;
}

/** Hal yang harus ditanyakan Claude sebelum menyusun draf — dikirim di jawaban supaya tidak menebak kuartal & tenggat. */
export function draftQuestions(q: Quarter, open: Quarter[], today: string): string[] {
  const target = nextQuarterLabel(q.label), end = quarterEnd(target);
  return [
    ...(open.length > 1
      ? [`Dari laporan kuartal mana rencananya dibuat? Pilihan yang masih bisa diisi: ${open.map((o) => o.label).join(', ')}. Lewati hanya bila pengguna sudah menyebut kuartalnya sendiri.`]
      : []),
    ...(end && end < today
      ? [`Kuartal pelaksanaannya (${target}) sudah berakhir ${end}, sedangkan hari ini ${today}. Beri tahu pengguna dan tanyakan tenggat yang ia inginkan; jangan mengisi tanggal yang sudah lewat.`]
      : []),
    'Siapa Pendamping tiap prioritas? Boleh ditanyakan bersamaan saat menunjukkan draf.',
  ];
}

/**
 * Tenggat rencana dengan nama yang sama seperti di website, "Batas rencana disepakati" (eval P05/P06/A03/A04: nama lama
 * `batas_pengisian` dibaca Claude sebagai batas mengirim formulir).
 */
export const planDeadline = (due: string | null) => ({
  batas_rencana_disepakati: due,
  ...(due ? { arti_batas: 'Pada tanggal ini rencana sudah harus DISETUJUI atasan dan HRD, bukan batas mengirim. Kirim jauh sebelumnya.' } : {}),
});

export async function developmentPlan(db: Db, employeeId: string, role: string, quarters: Quarter[], q: Quarter) {
  const [{ missing, plan, items }, per] = await Promise.all([
    loadPlan(db, employeeId, q.id),
    db.from('periods').select('id, dev_plan_closed_at, dev_plan_due').in('id', quarters.map((x) => x.id)),
  ]);
  if (per.error) throw new Error(per.error.message);
  if (missing) throw new Error('tabel rencana belum ada');
  const target = nextQuarterLabel(q.label);
  const row = new Map((per.data ?? []).map((p) => [p.id, p]));
  const today = todayWib();
  const open = quarters.filter((x) => row.has(x.id) && !row.get(x.id)!.dev_plan_closed_at);
  const base = {
    dari_laporan: q.label, dijalankan_di: target, pengisian_ditutup_hrd: !!row.get(q.id)?.dev_plan_closed_at,
    ...planDeadline(row.get(q.id)?.dev_plan_due ?? null),
    // Hanya ini yang boleh ditawarkan saat membuat draf (eval P06: Claude menawarkan Q2 yang sudah ditutup).
    kuartal_yang_bisa_diisi: open.map((x) => x.label),
    hasil_kuartal_pelaksanaan_sudah_final: quarters.some((x) => x.label === target),
    hari_ini: today,
    // Di jawaban, bukan hanya di petunjuk server: petunjuk bisa tersimpan versi lama di Claude.
    format_draf: `Bila membuat draf, tiap prioritas WAJIB memakai tepat kolom formulir website ini: ${PLAN_ITEM_FIELDS.map((f) => f.label).join(' | ')}.`,
    tanyakan_sebelum_membuat_draf: draftQuestions(q, open, today),
  };
  if (!plan) return { ...base, status: planStatusLabel(null, role), prioritas: [], catatan_sesi: [] };
  return { ...base, status: planStatusLabel(plan.status, role), ...(await planContent(db, plan, items)) };
}

/** Isi satu rencana: prioritas, komentar atasan, dan catatan sesi. */
export async function planContent(db: Db, plan: PlanRow, items: PlanItemRow[]) {
  const { sessions } = await loadSessions(db, plan.id);
  const area = new Map(items.map((i) => [i.id, i.area]));
  return {
    alasan_perbaikan: plan.status === 'revision' ? plan.revision_reason : null,
    prioritas: items.map((i) => ({
      area: i.area, target: i.target, langkah: i.actions, tenggat: i.due_text, pendamping: i.companion, tanda_berhasil: i.success_indicator,
    })),
    komentar_atasan: { konfirmasi: plan.sup_confirmation, konteks: plan.sup_context, dukungan: plan.sup_support, harapan: plan.sup_hope },
    catatan_sesi: sessions.map((s) => ({
      jenis: SESSION_KIND_LABEL[s.kind], tanggal: s.session_date, ringkasan: s.summary,
      keadaan: s.overall_status ? OVERALL_LABEL[s.overall_status] : null,
      kemajuan: s.item_progress.map((p) => ({ area: area.get(p.item_id) ?? null, status: ITEM_PROGRESS_LABEL[p.status], catatan: p.note })),
      tanggapan_pemilik_rencana: s.employee_note,
    })),
  };
}

const MY_REPORT_STATUS: Record<string, string> = {
  draft: 'Sedang disusun HRD', in_review: 'Sedang ditinjau atasan', finalized: 'Final, bisa dibuka di Laporan Hasil Saya',
};
async function myReportStatus(db: Db, employeeId: string, periodId: string): Promise<string> {
  const { data, error } = await db.from('final_reports').select('status').eq('employee_id', employeeId).eq('period_id', periodId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.status ? MY_REPORT_STATUS[data.status] ?? data.status : 'Belum dibuat HRD';
}

/** Tugas yang belum selesai. HRD posisi mendapat tugas Mode SPV dan, terpisah, tugas Mode Admin. */
export async function myTasks(db: Db, employeeId: string, role: string) {
  const p = await db.from('periods').select('id, label, assessment_deadline').eq('status', 'active').limit(1).maybeSingle();
  if (p.error) throw new Error(p.error.message);
  // strict: bagian yang gagal dibaca menggagalkan jawaban, bukan menjadi "tidak ada tugas" (audit MCP temuan 6).
  const todos = async (mode: 'spv' | 'admin') =>
    (await getTodos(db, employeeId, role as Parameters<typeof getTodos>[2], mode, { strict: true })).map((t) => t.label);
  return {
    periode_aktif: p.data?.label ?? null,
    deadline_penilaian_360: p.data?.assessment_deadline ? formatDateTimeWib(p.data.assessment_deadline) : null,
    // Hanya STATUS laporan sendiri di periode aktif, tanpa angka: angka baru dibuka setelah Final (sama dengan Laporan Hasil Saya).
    ...(p.data ? { status_laporan_saya_periode_aktif: await myReportStatus(db, employeeId, p.data.id) } : {}),
    tugas: await todos('spv'),
    ...(role === 'hrd' ? { tugas_hrd_admin: await todos('admin') } : {}),
    // Eval P04: tenggat rencana dulu tidak ada di sini, lalu Claude berkata "sistem tidak menyebutkan tenggat".
    tenggat_rencana_pengembangan: await openPlanDeadlines(db, employeeId),
    laporan_pelanggaran_yang_saya_kirim: await myViolations(db, employeeId),
  };
}

/**
 * Laporan pelanggaran yang DIKIRIM pemanggil ("Laporan Saya", pemilik 2026-12-29): status & tanggapan atasan, sama dengan
 * tab Laporan Saya di website. Dicari lewat penanda tersembunyi (lib/violation-ref.ts) dari id TOKEN; penandanya tak pernah
 * keluar dari server. Sengaja bagian dari tugas_saya (bukan alat sendiri): catatan pemakaian hanya berisi nama alat, jadi
 * alat khusus "laporan saya" akan menandai siapa yang pernah melapor.
 */
export async function myViolations(db: Db, employeeId: string) {
  const ref = reporterRef(employeeId);
  if (!ref) return [];
  const rows = sortViolations(await loadMyViolationReports(db as unknown as Parameters<typeof loadMyViolationReports>[0], ref));
  if (!rows.length) return [];
  const [targets, periods, aspects] = await Promise.all([
    fetchAllByIds<{ id: string; name: string }>([...new Set(rows.map((r) => r.target_id))], (chunk, from, to) =>
      db.from('employees').select('id, name').in('id', chunk).order('id').range(from, to)),
    fetchAllByIds<{ id: string; label: string }>([...new Set(rows.map((r) => r.period_id))], (chunk, from, to) =>
      db.from('periods').select('id, label').in('id', chunk).order('id').range(from, to)),
    fetchAllByIds<{ id: string; name: string }>([...new Set(rows.flatMap((r) => (r.aspect_id ? [r.aspect_id] : [])))], (chunk, from, to) =>
      db.from('culture_aspects').select('id, name').in('id', chunk).order('id').range(from, to)),
  ]);
  const name = new Map(targets.map((t) => [t.id, t.name])), label = new Map(periods.map((p) => [p.id, p.label]));
  const aspectName = new Map(aspects.map((a) => [a.id, a.name]));
  return rows.map((r) => ({
    periode: label.get(r.period_id) ?? '—', tanggal_kejadian: r.incident_date, terlapor: name.get(r.target_id) ?? '—',
    kategori: violationCategoryLabel(r, aspectName), isi_singkat: r.body.length > 160 ? `${r.body.slice(0, 160)}…` : r.body,
    status: VIOLATION_STATUS_LABEL[r.status], tanggapan_atasan: r.hrd_response,
  }));
}

/** Tenggat rencana dari laporan Final milik sendiri yang pengisiannya belum ditutup HRD. */
async function openPlanDeadlines(db: Db, employeeId: string) {
  const quarters = await finalQuarters(db, employeeId);
  if (!quarters.length) return [];
  const per = await db.from('periods').select('id, dev_plan_closed_at, dev_plan_due').in('id', quarters.map((q) => q.id));
  if (per.error) throw new Error(per.error.message);
  const row = new Map((per.data ?? []).map((p) => [p.id, p]));
  return quarters.filter((q) => row.has(q.id) && !row.get(q.id)!.dev_plan_closed_at)
    .map((q) => ({ dari_laporan: q.label, dijalankan_di: nextQuarterLabel(q.label), ...planDeadline(row.get(q.id)!.dev_plan_due ?? null) }));
}

const nowYmWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).slice(0, 7);

/**
 * PETA WAKTU (pemilik 2026-12-30): "kuartal ini" bisa berarti periode aktif (KPI & 360° berjalan, belum Final), laporan Final
 * terbaru, atau rencana pengembangan (dari laporan satu kuartal, dijalankan di kuartal berikutnya). Dikumpulkan di satu tempat
 * agar Claude tahu kapan harus bertanya. Gagal baca = dilempar.
 */
export async function timeMap(db: Db, employeeId: string) {
  const [active, finals, plans] = await Promise.all([
    db.from('periods').select('id, label, has_360, form_open, assessment_deadline').eq('status', 'active').limit(1).maybeSingle(),
    finalQuarters(db, employeeId),
    openPlanDeadlines(db, employeeId),
  ]);
  if (active.error) throw new Error(active.error.message);
  const ap = active.data;
  let months: string[] = [];
  if (ap) {
    const pm = await db.from('period_months').select('ym').eq('period_id', ap.id).order('ym');
    if (pm.error) throw new Error(pm.error.message);
    months = (pm.data ?? []).map((m) => m.ym);
  }
  const now = nowYmWib();
  return {
    bulan_ini: now,
    periode_aktif: ap ? {
      kuartal: ap.label,
      arti: 'Kuartal yang sedang berjalan: KPI diisi tiap bulan' + (ap.has_360 ? ', penilaian 360° berjalan' : '') + '. Hasilnya belum Final.',
      bulan_kpi_berjalan: months.filter((m) => m <= now),
      ...(ap.has_360 ? { form_360_terbuka: !!ap.form_open, deadline_360: ap.assessment_deadline ? formatDateTimeWib(ap.assessment_deadline) : null } : {}),
    } : null,
    laporan_final_terbaru_saya: finals[0]?.label ?? null,
    rencana_pengembangan_bisa_diisi: plans,
    aturan: 'Rencana pengembangan dibuat dari laporan Final satu kuartal dan dijalankan di kuartal berikutnya. Alat "saya" memakai laporan Final terbaru; alat tim memakai periode aktif.',
  };
}
