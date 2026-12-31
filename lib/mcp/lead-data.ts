/**
 * Jawaban untuk ATASAN (SPV, HRD posisi, koordinator, Manager, Direksi): pekerjaan yang menunggu mereka di website.
 * HANYA MEMBACA (pemilik 2026-12-29): Claude tidak pernah menyetujui, meminta perbaikan, mengisi KPI, atau menindaklanjuti
 * laporan pelanggaran — jawabannya mengarahkan ke halaman website. Lingkup mengikuti penegakan tombol di website:
 *   persetujuan laporan = setSpvAcc (app/(app)/laporan-tim/actions.ts), KPI = assertKpiScope (app/(app)/kpi/actions.ts),
 *   laporan pelanggaran = lib/violation-access.ts (satu-satunya penyaring per pembaca; penanda pelapor tak pernah dibaca).
 * Dibaca via service_role; gagal baca = dilempar (bukan jawaban kosong).
 */
import { loadManagedOrphans } from '@/lib/orphan-team';
import { direksiReach, kpiHandled, managerReach } from '@/lib/team-reach';
import { fetchAllByIds, fetchAllPaged } from '@/lib/supabase/paginate';
import { formatDateTimeWib } from '@/lib/datetime';
import { loadVisibleViolations, violationPageAllowed } from '@/lib/violation-access';
import { sortViolations, violationCategoryLabel, VIOLATION_STATUS_LABEL, type ViolationStatus } from '@/lib/outside-notes';
import { McpUserError } from './answer';
import { pageOf } from './paging';
import type { McpActor } from './access';
import type { Db } from './data';
import { allPeriods, coordinatorOf, loadPeople, pickPeriod, reportStatus, roleName, teamMembers, type Person } from './team-data';

type Report = { employee_id: string; status: string; spv_acc: boolean };
const todayWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const byName = (a: { nama: string }, b: { nama: string }) => a.nama.localeCompare(b.nama, 'id');
const countBy = (xs: string[]) => { const m: Record<string, number> = {}; for (const x of xs) m[x] = (m[x] ?? 0) + 1; return m; };

async function activePeriod(db: Db) {
  const { data, error } = await db.from('periods').select('id, label, has_360, form_open, assessment_deadline').eq('status', 'active').limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function linked(db: Db, table: 'spv_team_members' | 'coordinator_team_members', col: 'spv_id' | 'coordinator_id', id: string): Promise<string[]> {
  const rows = await fetchAllPaged<{ employee_id: string }>((from, to) =>
    (db.from(table).select('employee_id') as unknown as { eq: (c: string, v: string) => { order: (c: string) => { range: (f: number, t: number) => PromiseLike<{ data: { employee_id: string }[] | null; error: unknown }> } } })
      .eq(col, id).order('employee_id').range(from, to));
  return rows.map((r) => r.employee_id);
}

/** Pegawai yang punya koordinator: persetujuan & KPI-nya oleh koordinator, bukan SPV / HRD Mode SPV. */
async function coordinated(db: Db, ids: string[]): Promise<Set<string>> {
  const rows = await fetchAllByIds<{ employee_id: string }>(ids, (chunk, from, to) =>
    db.from('coordinator_team_members').select('employee_id').in('employee_id', chunk).order('employee_id').range(from, to));
  return new Set(rows.map((r) => r.employee_id));
}

/** HRD posisi (Mode SPV): sedivisi kecuali Direksi, Manager, eksternal — paritas dengan setSpvAcc & assertKpiScope. */
const hrdDept = (people: Person[], actor: McpActor) =>
  people.filter((p) => !!actor.dept && p.dept === actor.dept && p.role !== 'direksi' && p.role !== 'manager' && !p.is_external).map((p) => p.id);

/** Laporan yang DISETUJUI pemanggil di Laporan Kinerja Tim (aturan setSpvAcc). Laporan sendiri tak pernah. */
export async function approvalScope(db: Db, actor: McpActor, people: Person[]): Promise<string[]> {
  switch (actor.team) {
    case 'coordinator': return linked(db, 'coordinator_team_members', 'coordinator_id', actor.id);
    case 'manager': return (await managerReach(actor.id)).handle.map((p) => p.id);
    case 'direksi': return (await direksiReach()).handle.map((p) => p.id);
    case 'spv':
    case 'hrd': {
      const base = actor.team === 'spv'
        ? await linked(db, 'spv_team_members', 'spv_id', actor.id)
        : [...hrdDept(people, actor), ...(await loadManagedOrphans()).map((o) => o.id)];
      const ids = [...new Set(base)].filter((id) => id !== actor.id);
      const coord = await coordinated(db, ids);
      return ids.filter((id) => !coord.has(id));
    }
    default: return [];
  }
}

/** Pegawai yang KPI-nya diisi pemanggil di Input KPI Anggota (aturan assertKpiScope), hanya yang aktif. */
export async function kpiScope(db: Db, actor: McpActor, people: Person[]): Promise<string[]> {
  let ids: string[];
  switch (actor.team) {
    case 'coordinator': ids = await linked(db, 'coordinator_team_members', 'coordinator_id', actor.id); break;
    case 'manager': ids = [actor.id, ...kpiHandled(await managerReach(actor.id)).map((p) => p.id)]; break;
    case 'direksi': ids = kpiHandled(await direksiReach()).map((p) => p.id); break;
    case 'spv':
    case 'hrd': {
      const base = actor.team === 'spv'
        ? await linked(db, 'spv_team_members', 'spv_id', actor.id)
        : [...hrdDept(people, actor), ...(await loadManagedOrphans()).map((o) => o.id)];
      const all = [...new Set([actor.id, ...base])];
      const coord = await coordinated(db, all);
      ids = all.filter((id) => !coord.has(id));
      break;
    }
    default: return [];
  }
  const active = new Set(people.filter((p) => p.is_active).map((p) => p.id));
  return [...new Set(ids)].filter((id) => active.has(id));
}

/** Anggota tim yang KPI & persetujuannya oleh koordinator LAIN — agar Claude tidak menebak kenapa mereka tak ada di daftar. */
async function byOtherCoordinator(db: Db, actor: McpActor) {
  if (actor.team === 'coordinator') return [];
  const members = (await teamMembers(db, actor)).filter((m) => m.is_active && m.id !== actor.id);
  const coord = await coordinatorOf(db, members.map((m) => m.id));
  return members.flatMap((m) => { const c = coord.get(m.id); return c && c.id !== actor.id ? [{ nama: m.name, koordinator: c.name }] : []; })
    .sort(byName);
}

/** Persetujuan laporan periode aktif: yang menunggu pemanggil, yang sudah disetujui, dan yang belum dirilis HRD. */
export async function pendingApprovals(db: Db, actor: McpActor, origin: string) {
  const ap = await activePeriod(db);
  if (!ap) throw new McpUserError('Tidak ada periode aktif. Persetujuan laporan hanya untuk periode aktif.');
  const people = await loadPeople(db);
  const [ids, viaCoord] = await Promise.all([approvalScope(db, actor, people), byOtherCoordinator(db, actor)]);
  if (!ids.length) throw new McpUserError(`Tidak ada laporan yang Anda setujui.${viaCoord.length ? ` Laporan ${viaCoord.map((c) => `${c.nama} (koordinator ${c.koordinator})`).join(', ')} disetujui koordinatornya.` : ''}`);
  const reports = await fetchAllByIds<Report>(ids, (chunk, from, to) =>
    db.from('final_reports').select('employee_id, status, spv_acc').eq('period_id', ap.id).in('employee_id', chunk).order('employee_id').range(from, to));
  const rep = new Map(reports.map((r) => [r.employee_id, r])), who = new Map(people.map((p) => [p.id, p]));
  // Sama dengan daftar di website: yang aktif, atau yang sudah punya laporan di periode ini.
  const rows = ids.flatMap((id) => { const p = who.get(id), r = rep.get(id); return p && (p.is_active || r) ? [{ p, r }] : []; });
  const row = ({ p, r }: (typeof rows)[number]) => ({ nama: p.name, divisi: p.dept, status_laporan: reportStatus(r?.status) });
  const released = (r?: Report) => r?.status === 'in_review' || r?.status === 'finalized';
  const waiting = rows.filter((x) => released(x.r) && !x.r!.spv_acc).map(row).sort(byName);
  const done = rows.filter((x) => x.r?.spv_acc).map(row).sort(byName);
  const notYet = rows.filter((x) => !released(x.r)).map(row).sort(byName);
  return {
    periode: ap.label,
    menunggu_persetujuan_anda: { jumlah: waiting.length, pegawai: waiting },
    sudah_disetujui: { jumlah: done.length, pegawai: done.map((d) => d.nama) },
    belum_dirilis_hrd: { jumlah: notYet.length, pegawai: notYet.map((d) => d.nama), arti: 'Belum bisa disetujui sampai HRD merilisnya.' },
    ...(viaCoord.length ? { disetujui_koordinator: viaCoord } : {}),
    catatan: 'Claude tidak bisa menyetujui laporan. Persetujuan diberikan sendiri di website, menu Laporan Kinerja Tim.',
    link: `${origin}/laporan-tim`,
  };
}

/** KPI bulan berjalan dan bulan yang sudah lewat di periode aktif yang belum diisi pemanggil. null = tak punya tugas KPI. */
export async function kpiMissing(db: Db, actor: McpActor) {
  if (!actor.team) return null;
  const ap = await activePeriod(db);
  if (!ap) return null;
  const people = await loadPeople(db);
  const [ids, viaCoord] = await Promise.all([kpiScope(db, actor, people), byOtherCoordinator(db, actor)]);
  if (!ids.length) return null;
  const pm = await db.from('period_months').select('ym').eq('period_id', ap.id).order('ym');
  if (pm.error) throw new Error(pm.error.message);
  const now = todayWib().slice(0, 7);
  const months = (pm.data ?? []).map((m) => m.ym).filter((ym) => ym <= now);
  if (!months.length) return { periode: ap.label, bulan: [], catatan: 'Belum ada bulan KPI yang berjalan di periode aktif.' };
  const have = await fetchAllByIds<{ employee_id: string; ym: string }>(ids, (chunk, from, to) =>
    db.from('kpi_scores').select('employee_id, ym').in('employee_id', chunk).in('ym', months).order('employee_id').order('ym').range(from, to));
  const filled = new Set(have.map((h) => `${h.employee_id}|${h.ym}`)), name = new Map(people.map((p) => [p.id, p.name]));
  return {
    periode: ap.label, jumlah_pegawai_kpi_anda: ids.length,
    bulan: months.map((ym) => ({
      bulan: ym, belum_diisi: ids.filter((id) => !filled.has(`${id}|${ym}`)).map((id) => id === actor.id ? `${name.get(id) ?? '—'} (Anda sendiri)` : name.get(id) ?? '—').sort((a, b) => a.localeCompare(b, 'id')),
    })),
    ...(viaCoord.length ? { diisi_koordinator: viaCoord } : {}),
    catatan: 'KPI diisi sendiri di website, menu Input KPI Anggota. Claude tidak bisa mengisinya. Anggota di diisi_koordinator diisi koordinatornya, bukan Anda. Nama bertanda (Anda sendiri) = KPI pemanggil sendiri; sebut "KPI Anda sendiri", bukan pegawai lain yang kebetulan bernama sama.',
  };
}

/** Kemajuan penilaian 360° WAJIB tiap anggota sebagai PENILAI (aturan hitung Progress 360). Siapa yang dinilai tidak ikut. */
export async function teamAssessmentProgress(db: Db, actor: McpActor, origin: string, page = 1) {
  const ap = await activePeriod(db);
  if (!ap) throw new McpUserError('Tidak ada periode aktif.');
  if (!ap.has_360) throw new McpUserError(`Periode aktif (${ap.label}) tidak memakai penilaian 360°.`);
  const members = (await teamMembers(db, actor)).filter((m) => m.is_active);
  if (!members.length) throw new McpUserError('Belum ada pegawai dalam tim Anda.');
  const ids = members.map((m) => m.id);
  const [maps, asmts] = await Promise.all([
    fetchAllByIds<{ assessor_id: string; target_id: string }>(ids, (chunk, from, to) =>
      db.from('mappings').select('assessor_id, target_id').eq('period_id', ap.id).eq('is_active', true).eq('is_adhoc', false).eq('mandatory', true)
        .in('assessor_id', chunk).order('assessor_id').order('target_id').range(from, to)),
    fetchAllByIds<{ assessor_id: string; target_id: string; status: string }>(ids, (chunk, from, to) =>
      db.from('assessments').select('assessor_id, target_id, status').eq('period_id', ap.id)
        .in('assessor_id', chunk).order('assessor_id').order('target_id').range(from, to)),
  ]);
  const status = new Map(asmts.map((a) => [`${a.assessor_id}|${a.target_id}`, a.status]));
  const tally = new Map(ids.map((id) => [id, { wajib: 0, terkirim: 0 }]));
  for (const m of maps) {
    const s = status.get(`${m.assessor_id}|${m.target_id}`);
    if (s === 'invalidated') continue; // dibatalkan HRD: kewajibannya gugur
    const t = tally.get(m.assessor_id)!;
    t.wajib++;
    if (s === 'submitted') t.terkirim++;
  }
  const rows = members.map((m) => {
    const t = tally.get(m.id)!;
    return { nama: m.name, divisi: m.dept, ...(m.id === actor.id ? { diri_sendiri: true } : {}), penilaian_wajib: t.wajib, terkirim: t.terkirim, sisa: t.wajib - t.terkirim };
  }).sort((a, b) => b.sisa - a.sisa || byName(a, b));
  const { items, info } = pageOf(rows, page);
  return {
    periode: ap.label, deadline: ap.assessment_deadline ? formatDateTimeWib(ap.assessment_deadline) : null, form_terbuka: !!ap.form_open,
    ringkasan: {
      anggota: rows.length, sudah_lengkap: rows.filter((r) => r.penilaian_wajib > 0 && r.sisa === 0).length, belum_lengkap: rows.filter((r) => r.sisa > 0).length,
      penilaian_wajib: rows.reduce((n, r) => n + r.penilaian_wajib, 0), terkirim: rows.reduce((n, r) => n + r.terkirim, 0),
    },
    pegawai: items, ...info,
    catatan: 'Jumlah penilaian 360° wajib yang harus diisi tiap anggota sebagai penilai. Siapa yang mereka nilai tidak dibuka. Anggota tanpa kewajiban menilai tercatat 0.',
  };
}

const STATUS_FILTER: Record<string, ViolationStatus> = { belum: 'received', proses: 'in_progress', selesai: 'done' };
export const VIOLATION_FILTERS = ['semua', 'belum', 'proses', 'selesai'] as const;

/**
 * Laporan pelanggaran yang boleh dibaca pemanggil (sama dengan halaman Laporan Pelanggaran): atasan = tentang timnya, Direksi
 * = semua. Untuk menjawab jumlah dan memberi saran tindak lanjut; menindaklanjuti tetap di website. Tanpa pelapor & waktu kirim.
 */
export async function violationsFor(
  db: Db, actor: McpActor, opts: { kuartal?: string; status?: string; terlapor?: string; tanggunganSaja?: boolean; page?: number }, origin: string,
) {
  // Koneksi Claude tidak punya Mode Admin: HRD dibaca seperti Mode SPV (HRD Mode Admin memang tidak punya akses, 0074).
  if (!violationPageAllowed(actor.row, 'spv')) throw new McpUserError('Laporan pelanggaran hanya bisa dibaca atasan pegawai yang dilaporkan dan Direksi.');
  const admin = db as unknown as Parameters<typeof loadVisibleViolations>[0];
  const [{ reports, people }, periods, aspects] = await Promise.all([
    loadVisibleViolations(admin, { ...actor.row, id: actor.id }),
    allPeriods(db),
    fetchAllPaged<{ id: string; name: string }>((from, to) => db.from('culture_aspects').select('id, name').order('id').range(from, to)),
  ]);
  const period = opts.kuartal?.trim() ? pickPeriod(periods, opts.kuartal) : null;
  const label = new Map(periods.map((p) => [p.id, p.label])), aspectName = new Map(aspects.map((a) => [a.id, a.name]));
  let inPeriod = sortViolations(reports.filter((r) => (!period || r.period_id === period.id) && (!opts.tanggunganSaja || r.access === 'handle')));
  // Saring per terlapor (uji staging 2026-12-30: tanpa ini Claude harus membuka semua halaman, boros kuota Claude gratis).
  // Dicocokkan HANYA di antara terlapor laporan yang boleh dibaca pemanggil.
  const who = opts.terlapor?.trim().toLowerCase();
  if (who) {
    const words = who.split(/\s+/);
    const hit = [...new Set(inPeriod.map((r) => r.target_id))].filter((id) => {
      const p = people.get(id); // nama + divisi, agar nama kembar bisa dibedakan ("Rina Kembar Operasional")
      const own = `${p?.name ?? ''} ${p?.dept ?? ''}`.toLowerCase().replace(/[[\]()]/g, ' ').split(/\s+/);
      return words.every((w) => own.some((o) => o.startsWith(w)));
    });
    if (!hit.length) throw new McpUserError(`Tidak ada laporan pelanggaran tentang "${opts.terlapor}" yang bisa Anda baca${period ? ` di ${period.label}` : ''}.`);
    if (hit.length > 1) {
      const names = hit.map((id) => `${people.get(id)?.name ?? '—'} (${people.get(id)?.dept ?? '—'})`);
      throw new McpUserError(`Ada ${hit.length} pegawai yang cocok: ${names.slice(0, 10).join('; ')}. Tanyakan yang mana, lalu panggil lagi dengan nama beserta divisinya (mis. "${people.get(hit[0])?.name.replace(/^\[[^\]]*\]\s*/, '') ?? ''} ${people.get(hit[0])?.dept ?? ''}").`);
    }
    inPeriod = inPeriod.filter((r) => r.target_id === hit[0]);
  }
  const want = opts.status && opts.status !== 'semua' ? STATUS_FILTER[opts.status] : null;
  const shown = inPeriod.filter((r) => !want || r.status === want);
  const count = (s: ViolationStatus) => inPeriod.filter((r) => r.status === s).length;
  const { items, info } = pageOf(shown.map((r) => {
    const t = people.get(r.target_id);
    return {
      periode: label.get(r.period_id) ?? '—', tanggal_kejadian: r.incident_date, terlapor: t?.name ?? '—', divisi: t?.dept ?? '—', peran_terlapor: t ? roleName(t.role, !!t.is_coordinator) : '—',
      kategori: violationCategoryLabel(r, aspectName), isi: r.body, catatan_pelapor: r.note,
      status: VIOLATION_STATUS_LABEL[r.status], tanggapan_ke_pelapor: r.hrd_response,
      peran_anda: r.access === 'handle' ? 'Anda yang menindaklanjuti' : 'Hanya membaca (ditindaklanjuti atasan lain)',
    };
  }), opts.page);
  return {
    cakupan: [period ? period.label : 'Semua periode', opts.terlapor?.trim() && `terlapor: ${people.get(inPeriod[0]?.target_id)?.name ?? opts.terlapor}`, opts.tanggunganSaja && 'hanya yang Anda tindak lanjuti'].filter(Boolean).join(' · '),
    ringkasan: {
      total: inPeriod.length, belum_ditangani: count('received'), sedang_ditindaklanjuti: count('in_progress'), selesai: count('done'),
      anda_tindaklanjuti_belum_selesai: inPeriod.filter((r) => r.access === 'handle' && r.status !== 'done').length,
    },
    per_kategori: countBy(inPeriod.map((r) => violationCategoryLabel(r, aspectName))),
    per_peran_terlapor: countBy(inPeriod.map((r) => { const t = people.get(r.target_id); return t ? roleName(t.role, !!t.is_coordinator) : '—'; })),
    laporan: items, ...info,
    catatan: 'Pelapor tidak diketahui dan waktu kirim sengaja tidak disimpan, jadi pertanyaan "laporan hari ini" tidak bisa dijawab; tanggal yang ada = tanggal kejadian. Status dan tanggapan diubah sendiri di website, menu Laporan Pelanggaran. Jangan membuat atau menawarkan file (Excel, CSV, dokumen) berisi laporan ini; cukup ringkasan di chat.',
    link: `${origin}/admin/pelanggaran${period ? `?period=${period.id}` : ''}`,
  };
}

/** Status laporan semua pegawai satu periode (Tinjauan Hasil Akhir Direksi): jumlah per status, per divisi. */
export async function reportStatusSummary(db: Db, text: string | undefined, origin: string, page = '/review-hasil') {
  const [periods, people] = await Promise.all([allPeriods(db), loadPeople(db)]);
  const p = pickPeriod(periods, text);
  const load = async (id: string) => {
    const reports = await fetchAllPaged<Report>((from, to) =>
      db.from('final_reports').select('employee_id, status, spv_acc').eq('period_id', id).order('employee_id').range(from, to));
    const rep = new Map(reports.map((r) => [r.employee_id, r]));
    return people.filter((e) => !e.is_external && (e.is_active || rep.has(e.id))).map((e) => ({ e, r: rep.get(e.id) }));
  };
  type Rows = Awaited<ReturnType<typeof load>>;
  const tally = (xs: Rows) => ({ jumlah: xs.length, ...countBy(xs.map((x) => reportStatus(x.r?.status))) });
  const overall = (xs: Rows) => ({ ...tally(xs), sudah_disetujui_atasan: xs.filter((x) => x.r?.spv_acc).length });
  const rows = await load(p.id);
  // Kuartal tidak disebut & yang dipakai periode aktif: "kuartal ini" bisa berarti periode aktif ATAU kuartal sebelumnya yang
  // sedang/sudah difinalisasi. Kirim keduanya supaya Claude tidak diam-diam memilih satu (uji Direksi E9, 2026-12-31).
  const prev = !text?.trim() && p.status === 'active' ? periods.find((x) => x.status !== 'active' && (x.start_date ?? '') < (p.start_date ?? '')) : undefined;
  const before = prev ? { periode: prev.label, semua: overall(await load(prev.id)), link: `${origin}${page}?period=${prev.id}` } : null;
  return {
    periode: p.label, periode_aktif: p.status === 'active',
    ...(before ? {
      kuartal_sebelumnya: before,
      catatan_dua_kuartal: `Pengguna tidak menyebut kuartal. "Kuartal ini" bisa berarti ${p.label} (periode aktif, masih berjalan) atau ${before.periode} (kuartal sebelumnya, laporannya biasanya difinalisasi sekarang). Jangan memilih salah satu diam-diam: sebutkan angka KEDUANYA dengan nama kuartalnya, atau tanyakan dulu yang dimaksud.`,
    } : {}),
    semua: overall(rows),
    per_divisi: [...new Set(rows.map((x) => x.e.dept))].sort().map((d) => ({ divisi: d, ...tally(rows.filter((x) => x.e.dept === d)) })),
    arti_status: 'Draf = disusun HRD; Ditinjau = dirilis HRD ke atasan untuk disetujui; Final = difinalisasi dan bisa dibuka pegawai.',
    link: `${origin}${page}?period=${p.id}`,
  };
}
