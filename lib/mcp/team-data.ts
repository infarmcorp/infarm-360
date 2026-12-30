/**
 * Jawaban tentang ORANG LAIN: tim (SPV, HRD posisi, koordinator) dan pegawai mana pun bagi HRD. Batasnya sama dengan
 * website: daftar orang disusun dari hak akses pemanggil dulu, baru nama dicocokkan di dalam daftar itu, sehingga nama di
 * luar lingkup tak bisa dibedakan dari nama yang tidak ada. Detail laporan tim memakai loader halaman (lib/report.ts)
 * yang memeriksa ulang lingkup dan status rilis. Nama penilai (L3) selalu dibuang.
 */
import {
  loadReport, loadTeamReportForCoordinator, loadTeamReportForHrdSpv, loadTeamReportForSpv, loadReportForUpper, loadReportForDireksiReview,
  withoutNamedFeedback, type ReportData,
} from '@/lib/report';
import { deptOrIds, loadOrphanIds } from '@/lib/orphan-team';
import { direksiReach, managerReach } from '@/lib/team-reach';
import { belowManager } from '@/lib/auth/roles';
import { companyAverages, scoreMaps, teamAverages } from '@/lib/team-metrics';
import { aspectAveragesFrom, aspectScoresByEmployee, orgAspectAverages } from '@/lib/aspect360';
import { loadMonitorHistory } from '@/lib/monitor/history';
import { finalizedPeriods, loadPlan, loadPlanPeople, loadSupervisorResolver } from '@/lib/dev-plan-server';
import { canActAsSupervisor, canViewPlan, nextQuarterLabel, planStatusLabel } from '@/lib/dev-plan';
import { displayedFinalOf, finalScoreOf, kpiAvgOf, perfLabelOf, playerClassOf, playerLabelOf, roundScore } from '@/lib/scoring';
import { TREND_META, trendOf } from '@/lib/trend';
import { fetchAllByIds, fetchAllPaged } from '@/lib/supabase/paginate';
import { McpUserError, type NoteSubject } from './answer';
import { pageOf } from './paging';
import type { McpActor } from './access';
import { matchQuarter, planContent, planDeadline, reportAnswer, type Db, type Quarter } from './data';
import { nameMasker } from './mask';

export type Person = {
  id: string; emp_code: string; name: string; nickname: string | null; dept: string; role: string; is_active: boolean; is_external: boolean;
};
export type Period = Quarter & { status: string };

const ROLE_NAME: Record<string, string> = { employee: 'Pegawai', spv: 'Supervisor', manager: 'Manager', hrd: 'HRD', direksi: 'Direksi' };
/** Peran yang dibaca pengguna (istilah website: supervisor, bukan SPV). Uji staging 2026-12-30: "berapa supervisor yang dilaporkan?" */
export const roleName = (role: string | null | undefined, isCoordinator = false) =>
  [ROLE_NAME[role ?? ''] ?? role ?? '—', isCoordinator && role !== 'direksi' ? 'Koordinator' : null].filter(Boolean).join(' + ');
const STATUS_LABEL: Record<string, string> = { draft: 'Draf', in_review: 'Ditinjau', finalized: 'Final' };
export const reportStatus = (status: string | null | undefined) => (status ? STATUS_LABEL[status] ?? status : 'Belum ada laporan');
const TREND_MAX = 8;
const KPI_MONTHS = 12;
export const PROVISIONAL = 'sementara, baru KPI';
/**
 * Skor Akhir yang baru berisi KPI karena 360° belum masuk (periode memakai 360°, laporan belum Final). Eval A02: tanpa tanda
 * ini Claude membandingkan "88,5 hanya KPI" dengan kuartal lengkap dan menyimpulkan anggota tim membaik.
 */
export const isProvisional = (has360: boolean, kpi: number | null, s360: number | null, status: string | null | undefined) =>
  has360 && kpi != null && s360 == null && status !== 'finalized';
const s = (n: number | null | undefined) => (n == null ? null : roundScore(n));
const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Semua periode, terbaru dulu. */
export async function allPeriods(db: Db): Promise<Period[]> {
  const { data, error } = await db.from('periods').select('id, label, has_360, start_date, status').order('start_date', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Periode yang disebut pengguna; kosong = periode aktif, sama dengan bawaan halaman website. */
export function pickPeriod(periods: Period[], text?: string): Period {
  const hit = text?.trim() ? matchQuarter(periods, text) : periods.find((p) => p.status === 'active') ?? periods[0];
  if (!hit) throw new McpUserError(`Periode tidak ditemukan. Yang tersedia: ${periods.map((p) => p.label).join(', ')}.`);
  return hit;
}

const PERSON = 'id, emp_code, name, nickname, dept, role, is_active, is_external';
export const loadPeople = (db: Db) => fetchAllPaged<Person>((from, to) => db.from('employees').select(PERSON).order('id').range(from, to));

/** Cocokkan kode atau nama di dalam `list` (yang sudah dibatasi lingkupnya). Lebih dari satu = minta diperjelas. */
export function findPerson(list: Person[], text: string): Person {
  const t = text.trim().toLowerCase(), words = t.split(/\s+/);
  const exact = list.filter((p) => [p.emp_code, p.name].some((v) => v.toLowerCase() === t));
  const hits = exact.length ? exact : list.filter((p) => {
    const own = `${p.name} ${p.nickname ?? ''}`.toLowerCase().split(/\s+/);
    return words.every((w) => own.some((o) => o.startsWith(w)));
  });
  if (!t || !hits.length) throw new McpUserError('Pegawai itu tidak ditemukan atau di luar akses Anda.');
  if (hits.length > 1) {
    throw new McpUserError(`Ada ${hits.length} pegawai yang cocok: ${hits.slice(0, 10).map((p) => `${p.name} (${p.emp_code}, ${p.dept})`).join('; ')}. Tanyakan yang mana.`);
  }
  return hits[0];
}

/**
 * Koordinator tiap anggota (sama dengan yang terlihat di website: anggota berkoordinator hanya lihat-saja bagi supervisor).
 * Eval staging 2026-12-30: tanpa ini Claude tidak tahu ada koordinator dan menebak dari KPI yang "hilang".
 */
export async function coordinatorOf(db: Db, ids: string[]): Promise<Map<string, { id: string; name: string }>> {
  const links = await fetchAllByIds<{ employee_id: string; coordinator_id: string }>(ids, (chunk, from, to) =>
    db.from('coordinator_team_members').select('employee_id, coordinator_id').in('employee_id', chunk).order('employee_id').range(from, to));
  const coordIds = [...new Set(links.map((l) => l.coordinator_id))];
  const names = await fetchAllByIds<{ id: string; name: string }>(coordIds, (chunk, from, to) =>
    db.from('employees').select('id, name').in('id', chunk).order('id').range(from, to));
  const name = new Map(names.map((n) => [n.id, n.name]));
  return new Map(links.map((l) => [l.employee_id, { id: l.coordinator_id, name: name.get(l.coordinator_id) ?? '—' }]));
}

/** Kelompok koordinator di dalam tim: siapa koordinatornya dan anggotanya. Kosong = tim tanpa koordinator. */
export function coordinatorGroups(members: Person[], coord: Map<string, { id: string; name: string }>) {
  const groups = new Map<string, { koordinator: string; anggota: string[] }>();
  for (const m of members) {
    const c = coord.get(m.id);
    if (!c) continue;
    const g = groups.get(c.id) ?? { koordinator: c.name, anggota: [] };
    g.anggota.push(m.name);
    groups.set(c.id, g);
  }
  return [...groups.values()].map((g) => ({ ...g, anggota: g.anggota.sort((a, b) => a.localeCompare(b, 'id')) }))
    .sort((a, b) => a.koordinator.localeCompare(b.koordinator, 'id'));
}

/** Anggota tim di Monitor Kinerja: SPV = tim + dirinya; HRD posisi = divisinya + anak buah SPV yang keluar; koordinator = naungannya;
 *  manager = dirinya + semua pegawai di bawahnya; Direksi = yang ia tangani + yang ia lihat (Laporan Kinerja Tim Direksi). */
export async function teamMembers(db: Db, actor: McpActor): Promise<Person[]> {
  if (actor.team === 'direksi') {
    const reach = await direksiReach();
    const ids = [...reach.handle, ...reach.view].map((p) => p.id);
    return fetchAllByIds<Person>(ids, (chunk, from, to) => db.from('employees').select(PERSON).in('id', chunk).order('id').range(from, to));
  }
  if (actor.team === 'hrd') {
    const filter = deptOrIds(actor.dept || '__none__', await loadOrphanIds());
    return belowManager(await fetchAllPaged<Person>((from, to) =>
      db.from('employees').select(PERSON).or(filter).neq('role', 'direksi').eq('is_external', false).order('id').range(from, to)));
  }
  if (actor.team === 'manager') {
    const reach = await managerReach(actor.id);
    const ids = [actor.id, ...reach.handle.map((p) => p.id), ...reach.view.map((p) => p.id)];
    return fetchAllByIds<Person>(ids, (chunk, from, to) => db.from('employees').select(PERSON).in('id', chunk).order('id').range(from, to));
  }
  const links = actor.team === 'spv'
    ? await db.from('spv_team_members').select('employee_id').eq('spv_id', actor.id)
    : await db.from('coordinator_team_members').select('employee_id').eq('coordinator_id', actor.id);
  if (links.error) throw new Error(links.error.message);
  const ids = [...new Set([...(actor.team === 'spv' ? [actor.id] : []), ...(links.data ?? []).map((r) => r.employee_id)])];
  return fetchAllByIds<Person>(ids, (chunk, from, to) => db.from('employees').select(PERSON).in('id', chunk).order('id').range(from, to));
}

/** Dashboard tim satu periode — isi Monitor Kinerja dan daftar Laporan Kinerja Tim. */
export async function teamDashboard(db: Db, actor: McpActor, text: string | undefined, origin: string, page = 1) {
  const [periods, members] = await Promise.all([allPeriods(db), teamMembers(db, actor)]);
  const p = pickPeriod(periods, text);
  if (!members.length) throw new McpUserError('Belum ada pegawai dalam tim Anda.');
  const ids = members.map((m) => m.id);
  const [{ kpiBy, s360By, monthlyBy }, company, reports, aspects, orgAspects, coord] = await Promise.all([
    scoreMaps(p.id, ids), companyAverages(p.id),
    fetchAllByIds<{ employee_id: string; status: string; spv_acc: boolean; final_score: number | null }>(ids, (chunk, from, to) =>
      db.from('final_reports').select('employee_id, status, spv_acc, final_score').eq('period_id', p.id).in('employee_id', chunk).order('employee_id').range(from, to)),
    p.has_360 ? aspectScoresByEmployee(p.id, ids) : null,
    p.has_360 ? orgAspectAverages(p.id) : null,
    coordinatorOf(db, ids),
  ]);
  const report = new Map(reports.map((r) => [r.employee_id, r]));
  const leads = new Set([...coord.values()].map((c) => c.id));
  const rows = members.map((m) => {
    const kpi = kpiBy.get(m.id) ?? null, s360 = s360By.get(m.id) ?? null, rep = report.get(m.id);
    const months = monthlyBy.get(m.id) ?? [], trend = trendOf(months.slice(0, 3));
    const final = displayedFinalOf(finalScoreOf(kpi, s360, p.has_360), rep);
    return {
      kpiAvg: kpi, s360, final, active: m.is_active,
      out: {
        nama: m.name, divisi: m.dept, peran: roleName(m.role, leads.has(m.id)), ...(m.id === actor.id ? { diri_sendiri: true } : {}), ...(m.is_active ? {} : { nonaktif: true }),
        ...(coord.has(m.id) ? { koordinator: coord.get(m.id)!.name } : {}), ...(leads.has(m.id) ? { adalah_koordinator: true } : {}),
        kpi: s(kpi), kpi_per_bulan: months.map(s), skor_360: s(s360), skor_akhir: s(final), kategori: final == null ? null : perfLabelOf(roundScore(final)),
        ...(isProvisional(p.has_360, kpi, s360, rep?.status) ? { catatan: PROVISIONAL } : {}),
        kelas_4_box: playerLabelOf(playerClassOf(kpi, p.has_360 ? s360 : null)), tren_kpi: trend === 'empty' ? null : TREND_META[trend].label,
        aspek_360: Object.fromEntries([...(aspects?.byEmp.get(m.id) ?? [])].map(([k, v]) => [k, s(v)])),
        status_laporan: reportStatus(rep?.status), laporan_disetujui: !!rep?.spv_acc,
      },
    };
  }).filter((r) => r.active || r.kpiAvg != null || r.s360 != null).sort((a, b) => (b.final ?? -1) - (a.final ?? -1));
  const team = teamAverages(rows);
  const empty = rows.every((r) => r.kpiAvg == null && r.s360 == null);
  const provisional = rows.filter((r) => 'catatan' in r.out).length;
  const { items, info } = pageOf(rows.map((r) => r.out), page);
  return {
    periode: p.label, periode_aktif: p.status === 'active', jumlah_pegawai: rows.length,
    kelompok_koordinator: coordinatorGroups(members, coord),
    arti_koordinator: 'Anggota yang punya koordinator: KPI dan persetujuan laporannya oleh koordinator; atasan lain hanya melihat. Daftar kosong = tim ini tanpa koordinator.',
    ...(empty ? { catatan: noScores(p, periods) }
      : provisional ? { catatan: `${provisional} pegawai bertanda "${PROVISIONAL}": skor 360°-nya belum masuk, jadi Skor Akhirnya belum lengkap dan belum bisa dibandingkan dengan kuartal lain.` } : {}),
    rerata: { kpi_tim: s(team.kpi), kpi_perusahaan: s(company.kpi), skor_360_tim: s(team.s360), skor_360_perusahaan: s(company.s360) },
    aspek_360: [...(aspects ? aspectAveragesFrom(aspects) : [])].map(([aspek, v]) => ({ aspek, tim: s(v), organisasi: s(orgAspects?.get(aspek)) })),
    pegawai: items, ...info,
    link: `${origin}/monitor?period=${p.id}`,
  };
}

/** Penjelasan jawaban kosong, supaya Claude tidak menebak sebabnya. */
export const noScores = (p: Period, periods: Period[]) =>
  `Belum ada KPI maupun skor 360° di ${p.label}. Periode lain: ${periods.filter((x) => x.id !== p.id).map((x) => x.label).join(', ') || '-'}.`;

/** Skor tim dan tiap anggota lintas kuartal — grafik "Arah" di Monitor Kinerja. */
export async function teamTrend(db: Db, actor: McpActor) {
  const [periods, members] = await Promise.all([allPeriods(db), teamMembers(db, actor)]);
  if (!members.length) throw new McpUserError('Belum ada pegawai dalam tim Anda.');
  const [h, pm] = await Promise.all([loadMonitorHistory(db, members.map((m) => m.id)), db.from('period_months').select('period_id, ym')]);
  if (pm.error) throw new Error(pm.error.message);
  const months = new Map<string, string[]>();
  for (const r of pm.data ?? []) months.set(r.period_id, [...(months.get(r.period_id) ?? []), r.ym]);
  const kpi = new Map(h.kpi.map((r) => [`${r.employee_id}|${r.ym}`, r.score]));
  const s360 = new Map(h.r360.map((r) => [`${r.employee_id}|${r.period_id}`, r.score]));
  const report = new Map(h.reports.map((r) => [`${r.employee_id}|${r.period_id}`, r]));
  type Row = { kuartal: string; kpi: number | null; skor_360: number | null; skor_akhir: number | null; catatan?: string };
  const rowOf = (id: string, p: Period): Row => {
    const k = kpiAvgOf((months.get(p.id) ?? []).map((ym) => kpi.get(`${id}|${ym}`) ?? null));
    const x = p.has_360 ? s360.get(`${id}|${p.id}`) ?? null : null;
    const rep = report.get(`${id}|${p.id}`);
    return {
      kuartal: p.label, kpi: k, skor_360: x, skor_akhir: displayedFinalOf(finalScoreOf(k, x, p.has_360), rep),
      ...(isProvisional(p.has_360, k, x, rep?.status) ? { catatan: PROVISIONAL } : {}),
    };
  };
  const filled = (r: Row) => r.kpi != null || r.skor_360 != null;
  const rounded = (r: Row): Row => ({ kuartal: r.kuartal, kpi: s(r.kpi), skor_360: s(r.skor_360), skor_akhir: s(r.skor_akhir), ...(r.catatan ? { catatan: r.catatan } : {}) });
  /** Rerata tim ikut ditandai bila sebagian atau semua anggotanya baru KPI. */
  const teamNote = (rows: Row[]) => {
    const n = rows.filter((r) => r.catatan).length, total = rows.filter(filled).length;
    return !n ? {} : { catatan: n === total ? PROVISIONAL : `${n} dari ${total} anggota ${PROVISIONAL}` };
  };
  const shown = periods.filter((p) => members.some((m) => filled(rowOf(m.id, p)))).slice(0, TREND_MAX).reverse();
  // KPI per BULAN (eval: "tren KPI bawahanku?" butuh lebih rinci dari rerata kuartal): bulan yang punya KPI, maksimal KPI_MONTHS terakhir.
  const yms = [...new Set(h.kpi.map((r) => r.ym))].sort().slice(-KPI_MONTHS);
  const kpiAt = (id: string, ym: string) => { const v = kpi.get(`${id}|${ym}`); return v == null ? null : Number(v); };
  const monthOf = (id: string) => yms.flatMap((ym) => { const v = kpiAt(id, ym); return v == null ? [] : [{ bulan: ym, kpi: s(v) }]; });
  return {
    kpi_per_bulan_tim: yms.map((ym) => ({ bulan: ym, rerata: s(mean(members.map((m) => kpiAt(m.id, ym)))) })),
    rerata_tim: shown.map((p) => {
      const rows = members.map((m) => rowOf(m.id, p));
      return rounded({ kuartal: p.label, kpi: mean(rows.map((r) => r.kpi)), skor_360: mean(rows.map((r) => r.skor_360)), skor_akhir: mean(rows.map((r) => r.skor_akhir)), ...teamNote(rows) });
    }),
    pegawai: members.map((m) => ({ nama: m.name, kuartal: shown.map((p) => rowOf(m.id, p)).filter(filled).map(rounded), kpi_per_bulan: monthOf(m.id) }))
      .filter((m) => m.kuartal.length || m.kpi_per_bulan.length),
    catatan: `Rerata tim bisa berubah karena anggotanya berganti, bukan hanya karena skor orangnya naik atau turun. Kuartal bertanda "${PROVISIONAL}" belum punya skor 360°: jangan dibandingkan dengan kuartal lengkap untuk menyimpulkan naik atau turun.`,
  };
}

/** Laporan yang boleh dibuka pemanggil: HRD bagian Laporan & Direksi (Tinjauan Hasil Akhir) = semua pegawai; tim = lingkup halaman detail laporan. */
async function reportSubjects(db: Db, actor: McpActor): Promise<Person[]> {
  if ((actor.team === 'coordinator' || actor.team === 'manager') && !actor.hrd.includes('laporan')) return teamMembers(db, actor);
  const people = (await loadPeople(db)).filter((p) => !p.is_external);
  if (actor.hrd.includes('laporan') || actor.team === 'direksi') return people;
  const orphans = new Set(actor.team === 'hrd' ? await loadOrphanIds() : []);
  return people.filter((p) => p.id === actor.id || (p.role !== 'direksi' && p.role !== 'manager' && ((!!actor.dept && p.dept === actor.dept) || orphans.has(p.id))));
}

async function reportFor(db: Db, actor: McpActor, id: string, p: Period): Promise<ReportData | null> {
  if (actor.hrd.includes('laporan')) {
    const rep = await loadReport(db, id, p);
    return rep && withoutNamedFeedback(rep);
  }
  if (actor.team === 'spv') return loadTeamReportForSpv(actor.id, id, p);
  if (actor.team === 'hrd') return loadTeamReportForHrdSpv(actor.id, id, p);
  if (actor.team === 'manager') return loadReportForUpper(actor.id, id, p);
  if (actor.team === 'coordinator') return loadTeamReportForCoordinator(actor.id, id, p);
  if (actor.team === 'direksi') {
    // Jalur Tinjauan Hasil Akhir (semua pegawai, semua status). Komentar anonim TIDAK lewat Claude (pemilik 2026-12-29): teksnya dibuang
    // di employeeReport sesudah rating per indikator dihitung (indicatorRatings).
    return loadReportForDireksiReview(actor.id, id, p);
  }
  return null;
}

/** Komentar mentah di koneksi Claude: hanya pemegang izin HRD bagian Laporan (keputusan pemilik 2026-12-22). */
export const RAW_HRD_ONLY = 'Komentar dan jawaban esai asli tidak dibuka lewat koneksi Claude untuk atasan. Untuk menjelaskan ringkasan HRD, pakai skor aspek dan rating_per_indikator; komentar anonimnya bisa dibaca sendiri di website lewat link.';

/** Indikator dengan penilai lebih sedikit dari ini tidak diberi angka: rerata dari 1–2 orang mudah ditebak penilainya (pemilik 2026-12-29). */
export const MIN_RATERS_PER_INDICATOR = 3;

/**
 * Rerata rating per indikator untuk ATASAN lewat Claude (pemilik 2026-12-29): angka saja, tanpa teks komentar, Self tidak ikut
 * (sudah dibuang di loadReport). Atasan sudah melihat rating ini di website; komentar tetap hanya di website.
 */
export function indicatorRatings(rep: Pick<ReportData, 'byAspect'>) {
  return rep.byAspect.map((a) => ({
    aspek: a.name,
    indikator: a.indicators.map((i) => i.ratings.length >= MIN_RATERS_PER_INDICATOR
      ? { indikator: i.text, rerata: roundScore(i.ratings.reduce((n, r) => n + r, 0) / i.ratings.length), jumlah_penilai: i.ratings.length }
      : { indikator: i.text, rerata: null, jumlah_penilai: i.ratings.length, catatan: `Disembunyikan: penilai kurang dari ${MIN_RATERS_PER_INDICATOR} orang` }),
  }));
}

/** Satu laporan. Tim: hanya sesudah HRD merilis, tanpa komentar mentah; HRD bagian Laporan: semua status, komentar anonim. */
export async function employeeReport(db: Db, actor: McpActor, who: string, text: string | undefined, origin: string, note: NoteSubject = () => {}) {
  const [periods, people] = await Promise.all([allPeriods(db), reportSubjects(db, actor)]);
  const p = pickPeriod(periods, text), emp = findPerson(people, who);
  note(emp.id);
  const rep = await reportFor(db, actor, emp.id, p);
  if (!rep) throw new McpUserError(actor.team === 'direksi' && !actor.hrd.includes('laporan')
    ? `Belum ada laporan ${emp.name} untuk ${p.label}.` : `Laporan ${emp.name} untuk ${p.label} belum dirilis HRD.`);
  const hrd = actor.hrd.includes('laporan');
  // Catatan PDF milik HRD: atasan baru melihatnya setelah Final.
  const notes = hrd || rep.status === 'finalized';
  const base = {
    pegawai: { nama: emp.name, kode: emp.emp_code, divisi: emp.dept }, status_laporan: reportStatus(rep.status),
    ...(await reportAnswer(db, emp.id, p, notes ? rep : { ...rep, pdfNotes: {} })),
  };
  const link = `${origin}/laporan/${emp.id}?period=${p.id}`;
  if (!hrd) {
    return {
      ...base,
      ...(rep.byAspect.length ? { rating_per_indikator: { skala: '1–5, tanpa penilaian diri', aspek: indicatorRatings(rep) } } : {}),
      komentar_anonim: RAW_HRD_ONLY, link,
    };
  }
  // Semua nama pegawai yang dikenal disamarkan di tulisan penilai (audit MCP temuan 4), termasuk penilai eksternal.
  const mask = nameMasker(await loadPeople(db), emp);
  return {
    ...base,
    komentar_anonim: rep.byAspect.map((a) => ({
      aspek: a.name,
      indikator: a.indicators.map((i) => ({ indikator: i.text, masukan: i.entries.map((e) => ({ rating: e.rating, komentar: e.comment && mask(e.comment) })) })),
    })),
    jawaban_esai_anonim: rep.essays.map((e) => ({ pertanyaan: e.question, jawaban: e.answers.map(mask) })),
    link,
  };
}

/** Rencana pengembangan orang lain: aturan lihat sama dengan halamannya (canViewPlan). Tanpa nama = daftar status. */
export async function teamPlans(db: Db, actor: McpActor, who: string | undefined, text: string | undefined, origin: string, note: NoteSubject = () => {}) {
  const [people, resolve, periods] = await Promise.all([loadPlanPeople(db), loadSupervisorResolver(db), finalizedPeriods(db)]);
  if (!periods.length) throw new McpUserError('Belum ada laporan yang Final.');
  const me = { id: actor.id, ...actor.row }, hrd = actor.hrd.includes('pengembangan');
  const seen = people.filter((e) => e.id !== actor.id && (hrd || canViewPlan(resolve(e), me, e.id, 'spv')));
  // Tanpa kuartal: kuartal terbaru yang punya laporan Final DI LINGKUP pemanggil, bukan terbaru se-perusahaan (uji Manager
  // Sales 2026-12-30: data contoh divisi lain membuat Q4 terpilih, padahal rencana timnya berasal dari laporan Q3).
  const seenFinal = text?.trim() ? [] : await fetchAllByIds<{ period_id: string }>(seen.map((e) => e.id), (chunk, from, to) =>
    db.from('final_reports').select('period_id').eq('status', 'finalized').in('employee_id', chunk).order('period_id').order('employee_id').range(from, to));
  const mineFinal = new Set(seenFinal.map((f) => f.period_id));
  const p = text?.trim() ? matchQuarter(periods, text) : periods.find((x) => mineFinal.has(x.id)) ?? periods[0];
  if (!p) throw new McpUserError(`Belum ada laporan Final di periode itu. Yang tersedia: ${periods.map((x) => x.label).join(', ')}.`);
  const base = { dari_laporan: p.label, dijalankan_di: nextQuarterLabel(p.label), ...planDeadline(p.dev_plan_due), ditutup_hrd: !!p.dev_plan_closed_at };

  if (who?.trim()) {
    const ids = new Set(seen.map((e) => e.id));
    const emp = findPerson((await loadPeople(db)).filter((x) => ids.has(x.id)), who);
    note(emp.id);
    const { missing, plan, items } = await loadPlan(db, emp.id, p.id);
    if (missing) throw new Error('tabel rencana belum ada');
    return {
      ...base, nama: emp.name, status: planStatusLabel(plan?.status ?? null, emp.role), ...(plan ? await planContent(db, plan, items) : {}),
      link: `${origin}/pengembangan/${emp.id}?period=${p.id}`,
    };
  }
  const ids = seen.map((e) => e.id);
  const [finals, plans] = await Promise.all([
    fetchAllByIds<{ employee_id: string }>(ids, (chunk, from, to) =>
      db.from('final_reports').select('employee_id').eq('period_id', p.id).eq('status', 'finalized').in('employee_id', chunk).order('employee_id').range(from, to)),
    fetchAllByIds<{ employee_id: string; status: Parameters<typeof planStatusLabel>[0] }>(ids, (chunk, from, to) =>
      db.from('development_plans').select('employee_id, status').eq('source_period_id', p.id).in('employee_id', chunk).order('employee_id').range(from, to)),
  ]);
  const final = new Set(finals.map((f) => f.employee_id)), status = new Map(plans.map((x) => [x.employee_id, x.status]));
  const rows = seen.filter((e) => final.has(e.id)).sort((a, b) => a.name.localeCompare(b.name)).map((e) => {
    const mine = canActAsSupervisor(resolve(e), me, e.id, 'spv'), st = status.get(e.id) ?? null;
    return {
      nama: e.name, divisi: e.dept, status: planStatusLabel(st, e.role), anda_atasannya: mine,
      // Rencana yang sedang menunggu persetujuan PEMANGGIL sebagai atasan. Menyetujui tetap di website.
      ...(mine && st === 'waiting_supervisor' ? { menunggu_persetujuan_anda: true } : {}),
    };
  });
  const waiting = rows.filter((r) => 'menunggu_persetujuan_anda' in r).length;
  return {
    ...base, menunggu_persetujuan_anda: waiting,
    pegawai: rows,
    catatan: `Hanya pegawai yang laporannya sudah Final di kuartal itu. Menyetujui atau meminta perbaikan rencana hanya bisa di website${waiting ? `: ${origin}/pengembangan` : ''}.`,
  };
}
