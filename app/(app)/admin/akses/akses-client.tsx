'use client';

import { useMemo, useState, useTransition } from 'react';
import { ShieldCheck, Users, ListChecks, SlidersHorizontal, Plug, X, UserPlus, ScrollText, FileStack, Check, Eye, PenLine, Pencil, UserRound } from 'lucide-react';
import { setPageGrant, setPageGrantForRole, removePageGrant, removePageGrantForAll, removeAllPageGrantsForEmployee, markAccessReviewed } from './actions';
import { setHrdAdmin, setCoordinator, setCoordinatorTeam, setCoordinatorArea, setHrdSections } from '../pegawai/actions';
import { callAction } from '@/lib/call-action';
import { isHrdDept, roleGrantRecipients, HRD_SECTIONS, HRD_SECTION_LABELS, GRANT_ROLE_TARGETS, GRANT_ROLE_TARGET_LABELS, type HrdSection, type GrantRoleTarget } from '@/lib/auth/roles';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { SearchableSelect } from '@/components/searchable-select';
import { usePager, Pager, MultiCheckFilter, StableHeight } from '@/components/table-controls';
import { AksesLog, type AksesLogRow } from './akses-log';
import { ClaudeAccess, type ClaudeAccessData } from './claude-access';
import { CARD, CardTitle, Note, FIELD, pillCls } from '@/components/infarm-ui';
import { TabBar, TabButton, TabPanel } from '@/components/tab-nav';

export type AksesEmployee = {
  id: string;
  name: string;
  dept: string;
  role: string;
  isExternal: boolean;
  isHrdAdmin: boolean;
  isCoordinator: boolean;
  coordinatorArea: string | null;    // bidang koordinator (0065), mis. "Konten" — keterangan saja
  hrdSections: string[] | null;
  joinedOn: string | null;           // tgl masuk (untuk "Pegawai Baru")
  accessReviewedAt: string | null;   // penanda HRD sudah meninjau akses pegawai baru (null = belum)
  grants: Record<string, { scopes: string[]; canEdit: boolean; canFinalize: boolean }>; // section → { lingkup, meringkas, finalisasi }
};
type PageOpt = { key: string; label: string; kind: string }; // kind: 'pemantauan' | 'administrator'
type ScopeOpt = { key: string; label: string };

const ROLE_LABEL: Record<string, string> = { employee: 'Pegawai', spv: 'Supervisor', manager: 'Manager', hrd: 'HRD', direksi: 'Direksi' };
const NEW_WINDOW_DAYS = 30; // jendela "Pegawai Baru": joined_on ≤ N hari & belum ditinjau

// Kelas tampilan Design System Infarm (skala rapat): tombol utama/sekunder/destruktif, label bagian, pemilih.
const PRIMARY_BTN = 'inline-flex items-center gap-1.5 rounded-xl bg-brand text-white font-bold text-[13px] min-h-9 px-4 hover:bg-brand-ink disabled:opacity-50';
const GHOST_BTN = 'inline-flex items-center gap-1.5 text-[13px] font-semibold min-h-9 px-3.5 rounded-xl border border-line bg-surface text-ink-soft hover:text-ink hover:border-line-strong disabled:opacity-50';
const DANGER_BTN = 'inline-flex items-center gap-1.5 text-xs font-semibold min-h-9 px-3 rounded-xl border border-danger-tint bg-danger-tint text-danger-ink hover:border-danger-ink disabled:opacity-50';
const SECTION_LABEL = 'text-xs font-bold uppercase tracking-[0.08em] text-ink-soft mb-2';
const SELECT = `${FIELD} bg-surface`;

/** Tab utama: SATU alur "Kelola Akses" (penerima-dulu) + Log aktivitas terpisah. */
type MainTab = 'kelola' | 'claude' | 'log';
/** Sumbu penerima di Langkah 1: seorang pegawai · sebuah peran · sebuah halaman (untuk cabut-massal). */
type Recipient = 'employee' | 'role' | 'page';

/**
 * Klasifikasi peran seorang pemegang untuk FILTER daftar pemegang (mode Halaman). Bisa lebih dari
 * satu — koordinator juga berposisi employee → muncul di 'koordinator' DAN 'pegawai' (selaras
 * roleMemberRows agar cakupan "se-peran" konsisten).
 */
function holderRoleTags(e: AksesEmployee): string[] {
  const t: string[] = [];
  if (e.role === 'spv' || e.role === 'manager') t.push(e.role);
  else if (e.role === 'direksi') t.push('direksi');
  else if (e.role === 'employee') t.push('pegawai');
  if (e.isCoordinator) t.push('koordinator');
  return t;
}

/** Akses BAWAAN peran (read-only, tak bisa dicabut lewat halaman ini) — untuk lapis info di profil. */
function inheritedAccess(e: AksesEmployee): string[] {
  const out: string[] = [];
  if (e.role === 'hrd' || e.isHrdAdmin) out.push('Menu Administrator HRD (sesuai “Atur Akses”).');
  if (e.role === 'spv') out.push('Input KPI, Laporan Kinerja Tim, & Monitor Kinerja — untuk anggota timnya.');
  if (e.role === 'manager') out.push('Input KPI, Laporan Kinerja Tim, & Monitor Kinerja — untuk supervisor dan staf di bawahnya (tim supervisornya hanya lihat).');
  if (e.isCoordinator) out.push('Input KPI & Laporan Kinerja Tim — untuk tim naungannya (Koordinator).');
  if (e.role === 'direksi') out.push('Dashboard eksekutif, persetujuan promosi/suksesi, & Tinjauan Hasil Akhir (agregat).');
  out.push('Mengisi 360° Feedback & melihat Laporan Hasil miliknya sendiri.');
  return out;
}

/**
 * Konsol Manajemen Akses — SATU alur "penerima-dulu": (1) pilih SIAPA (pegawai / peran / halaman),
 * (2) lihat profil aksesnya dalam satu layar (bawaan peran · akses halaman · kapabilitas), (3) beri/
 * ubah/cabut di tempat. Menyatukan bekas dua "pintu" (Tambah akses baru + Izin Peran) & tab Mencabut.
 * Log aktivitas tetap tab terpisah. Perubahan optimistis di state lokal + pesan status per baris.
 */
export function AksesClient({
  employees, pages, scopes, coordTeams: initialTeams, meId, initialTab = 'kelola', logRows, logPage, logPageSize, logTotal, claude,
}: {
  employees: AksesEmployee[]; pages: PageOpt[]; scopes: ScopeOpt[]; coordTeams: Record<string, string[]>; meId: string;
  initialTab?: string; logRows: AksesLogRow[]; logPage: number; logPageSize: number; logTotal: number;
  /** null = tab disembunyikan: bukan Administrator Sistem (0078), atau koneksi Claude tidak dipasang di lingkungan ini. */
  claude: ClaudeAccessData | null;
}) {
  const [rows, setRows] = useState(employees);
  const [teams, setTeams] = useState<Record<string, string[]>>(initialTeams);
  const [mainTab, setMainTab] = useState<MainTab>(initialTab === 'log' ? 'log' : 'kelola');
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const [coordDlg, setCoordDlg] = useState<{ r: AksesEmployee; selected: Set<string>; q: string } | null>(null);
  const [sectionsDlg, setSectionsDlg] = useState<{ r: AksesEmployee; full: boolean; selected: Set<string> } | null>(null);
  // Isian Bidang Koordinator yang sedang diketik (per pegawai terpilih); null = tampilkan nilai tersimpan.
  const [areaDraft, setAreaDraft] = useState<{ id: string; value: string } | null>(null);

  // ── Langkah 1: penerima ──
  const [recipient, setRecipient] = useState<Recipient>('employee');
  const [selEmp, setSelEmp] = useState('');           // pegawai terpilih
  const [selRole, setSelRole] = useState<string>(GRANT_ROLE_TARGETS[0]); // peran terpilih
  const [selPage, setSelPage] = useState('');         // halaman terpilih (sumbu Halaman)
  const [addPageSel, setAddPageSel] = useState('');   // halaman yg dipilih untuk DIBERIKAN (mode pegawai/peran)

  // ── Panel Lingkup & Izin (dipakai saat memberi/ubah satu grant) ──
  const [panel, setPanel] = useState<{ empId: string; section: string; scopes: string[]; canEdit: boolean; canFinalize: boolean; roleTarget?: string | null } | null>(null);
  const [panelMsg, setPanelMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [roleConfirm, setRoleConfirm] = useState<{ roleTarget: string; section: string; scopes: string[]; canEdit: boolean; canFinalize: boolean; count: number } | null>(null);
  const [bulkRevoke, setBulkRevoke] = useState<
    | { kind: 'page'; section: string; count: number }
    | { kind: 'employee'; empId: string; name: string; count: number }
    | null
  >(null);

  const pageLabelByKey = useMemo(() => Object.fromEntries(pages.map((p) => [p.key, p.label])), [pages]);
  const scopeLabelByKey = useMemo(() => Object.fromEntries(scopes.map((s) => [s.key, s.label])), [scopes]);
  const empOptions = useMemo(() => rows.map((r) => ({ value: r.id, label: `${r.name} — ${r.dept}` })), [rows]);
  const grantedSections = (e: AksesEmployee) => Object.keys(e.grants).filter((k) => e.grants[k].scopes.length > 0);

  const selEmpObj = useMemo(() => rows.find((r) => r.id === selEmp) ?? null, [rows, selEmp]);

  /** Jalankan aksi server + tampilkan status pada baris; patch state lokal bila sukses. */
  function run(id: string, fn: () => Promise<{ ok: boolean; msg?: string; error?: string }>, patch?: () => void) {
    startTransition(async () => {
      const res = await callAction(fn);
      if (res.ok) { patch?.(); setMsg({ id, text: res.msg ?? 'Tersimpan.', ok: true }); }
      else setMsg({ id, text: res.error ?? 'Gagal.', ok: false });
    });
  }
  const patchRow = (id: string, upd: Partial<AksesEmployee>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...upd } : r)));

  // ── Grant halaman ber-lingkup + izin 3-tingkat ──
  function changeGrant(emp: AksesEmployee, section: string, scps: string[], canEdit: boolean, canFinalize: boolean) {
    run(emp.id, () => (scps.length ? setPageGrant(emp.id, section, scps, canEdit, canFinalize) : removePageGrant(emp.id, section)), () => {
      const grants = { ...emp.grants };
      if (scps.length) grants[section] = { scopes: scps, canEdit, canFinalize: canEdit && canFinalize }; else delete grants[section];
      patchRow(emp.id, { grants });
    });
  }
  /** Putar izin (Lihat → Meringkas → Finalisasi → Lihat), lingkup tetap. Halaman administrator saja. */
  function cycleIzin(emp: AksesEmployee, section: string) {
    const g = emp.grants[section];
    if (!g) return;
    const [nextEdit, nextFin] = !g.canEdit ? [true, false] : !g.canFinalize ? [true, true] : [false, false];
    changeGrant(emp, section, g.scopes, nextEdit, nextFin);
  }
  /** Cabut satu grant halaman (reversibel → tanpa konfirmasi). */
  function revokeGrant(emp: AksesEmployee, section: string) {
    run(emp.id, () => removePageGrant(emp.id, section), () => {
      const grants = { ...emp.grants }; delete grants[section];
      patchRow(emp.id, { grants });
      setPanel((p) => (p && p.empId === emp.id && p.section === section ? null : p));
    });
  }
  /** Cabut satu halaman dari SEMUA pemegang (mode Halaman). */
  function doRevokePageAll(section: string) {
    setBulkRevoke(null);
    startTransition(async () => {
      const res = await removePageGrantForAll(section);
      if (res.ok) {
        setRows((prev) => prev.map((r) => {
          if (!r.grants[section]) return r;
          const grants = { ...r.grants }; delete grants[section]; return { ...r, grants };
        }));
        setMsg({ id: `page:${section}`, text: res.msg ?? 'Akses dicabut.', ok: true });
        setPanel((p) => (p && p.section === section ? null : p));
      } else setMsg({ id: `page:${section}`, text: res.error ?? 'Gagal.', ok: false });
    });
  }
  /** Cabut SEMUA akses halaman milik satu pegawai. */
  function doRevokeEmployeeAll(empId: string) {
    setBulkRevoke(null);
    run(empId, () => removeAllPageGrantsForEmployee(empId), () => patchRow(empId, { grants: {} }));
    setPanel((p) => (p && p.empId === empId ? null : p));
  }

  // ── Panel: buka untuk pegawai / peran ──
  function openPanel(empId: string, section: string) {
    const emp = rows.find((r) => r.id === empId);
    if (!emp || !section) return;
    const g = emp.grants[section];
    setPanel({ empId, section, scopes: g?.scopes ?? [], canEdit: !!g?.canEdit, canFinalize: !!g?.canFinalize, roleTarget: null });
    setPanelMsg(null);
  }
  function openRolePanel(roleTarget: string, section: string) {
    if (!section) return;
    setPanel({ empId: '', section, scopes: [], canEdit: false, canFinalize: false, roleTarget });
    setPanelMsg(null);
  }
  function roleMemberRows(roleTarget: string) {
    return rows.filter((r) => !r.isExternal && (
      roleTarget === 'koordinator' ? r.isCoordinator :
      roleTarget === 'pegawai' ? r.role === 'employee' :
      roleTarget === 'spv' || roleTarget === 'manager' ? r.role === roleTarget :
      roleTarget === 'direksi' ? r.role === 'direksi' : false));
  }
  /** Penerima hibah massal per peran = anggota peran KECUALI pelaku sendiri (server mengecualikannya). */
  function roleTargetRows(roleTarget: string) {
    return roleGrantRecipients(rows, roleTarget, meId);
  }
  function doRoleSave(roleTarget: string, section: string, scps: string[], canEdit: boolean, canFinalize: boolean) {
    setRoleConfirm(null);
    startTransition(async () => {
      const res = await setPageGrantForRole(roleTarget, section, scps, canEdit, canFinalize);
      if (res.ok) {
        const memberIds = new Set(roleTargetRows(roleTarget).map((r) => r.id));
        setRows((prev) => prev.map((r) => (memberIds.has(r.id) ? { ...r, grants: { ...r.grants, [section]: { scopes: scps, canEdit, canFinalize: canEdit && canFinalize } } } : r)));
        // Panel ditutup → pesan ditaruh di luar panel (bagian peran) agar tetap terbaca.
        setMsg({ id: `role:${roleTarget}`, text: res.msg ?? 'Akses massal tersimpan.', ok: true });
        setPanelMsg(null);
        setPanel(null);
      } else setPanelMsg({ ok: false, text: res.error ?? 'Gagal menyimpan.' });
    });
  }
  function togglePanelScope(key: string) {
    setPanel((p) => {
      if (!p) return p;
      if (p.scopes.includes(key)) return { ...p, scopes: p.scopes.filter((s) => s !== key) };
      if (key === 'all') return { ...p, scopes: ['all'] };
      return { ...p, scopes: [...p.scopes.filter((s) => s !== 'all'), key] };
    });
  }
  function savePanel() {
    if (!panel) return;
    const scps = panel.scopes;
    if (!scps.length) { setPanelMsg({ ok: false, text: 'Pilih minimal satu lingkup data.' }); return; }
    const section = panel.section;
    const kind = pages.find((p) => p.key === section)?.kind;
    const canEdit = kind === 'administrator' ? panel.canEdit : false;
    const canFinalize = kind === 'administrator' ? (panel.canEdit && panel.canFinalize) : false;
    if (panel.roleTarget) {
      const rt = panel.roleTarget;
      const count = roleTargetRows(rt).length;
      if (count === 0) { setPanelMsg({ ok: false, text: `Tak ada anggota ${GRANT_ROLE_TARGET_LABELS[rt as GrantRoleTarget]} saat ini selain Anda sendiri.` }); return; }
      if (canFinalize) { setRoleConfirm({ roleTarget: rt, section, scopes: scps, canEdit, canFinalize, count }); return; }
      doRoleSave(rt, section, scps, canEdit, canFinalize);
      return;
    }
    const emp = rows.find((r) => r.id === panel.empId);
    if (!emp) return;
    startTransition(async () => {
      const res = await setPageGrant(emp.id, section, scps, canEdit, canFinalize);
      if (res.ok) {
        patchRow(emp.id, { grants: { ...emp.grants, [section]: { scopes: scps, canEdit, canFinalize } } });
        // Panel ditutup → pesan ditaruh di baris pegawai (di luar panel) agar tetap terbaca.
        setMsg({ id: emp.id, text: res.msg ?? 'Akses tersimpan.', ok: true });
        setPanelMsg(null);
        setPanel(null);
      } else setPanelMsg({ ok: false, text: res.error ?? 'Gagal menyimpan.' });
    });
  }

  // ── Kapabilitas peran ──
  const toggleHrd = (r: AksesEmployee) => run(r.id, () => setHrdAdmin(r.id, !r.isHrdAdmin), () => patchRow(r.id, { isHrdAdmin: !r.isHrdAdmin, ...(r.isHrdAdmin ? { hrdSections: null } : {}) }));
  const toggleCoord = (r: AksesEmployee) => run(r.id, () => setCoordinator(r.id, !r.isCoordinator), () => {
    const next = !r.isCoordinator;
    patchRow(r.id, { isCoordinator: next });
    if (!next) setTeams((t) => { const c = { ...t }; delete c[r.id]; return c; });
  });
  function submitCoord() {
    if (!coordDlg) return;
    const { r, selected } = coordDlg;
    setCoordDlg(null);
    run(r.id, () => setCoordinatorTeam(r.id, [...selected]), () => setTeams((t) => ({ ...t, [r.id]: [...selected] })));
  }
  function saveArea(r: AksesEmployee, value: string) {
    const clean = value.trim().replace(/\s+/g, ' ');
    run(r.id, () => callAction(() => setCoordinatorArea(r.id, clean)), () => {
      patchRow(r.id, { coordinatorArea: clean || null });
      setAreaDraft(null);
    });
  }
  function submitSections() {
    if (!sectionsDlg) return;
    const { r, full, selected } = sectionsDlg;
    const payload = full || selected.size === 0 ? null : [...selected];
    setSectionsDlg(null);
    run(r.id, () => setHrdSections(r.id, payload), () => patchRow(r.id, { hrdSections: payload }));
  }

  // ── Pegawai Baru: joined_on dalam jendela & belum ditinjau. ──
  // Batas jendela dihitung SEKALI saat komponen dibuat (Date.now() tak murni → jangan di tiap render).
  const [newCutoff] = useState(() => new Date(Date.now() - NEW_WINDOW_DAYS * 86400000).toISOString().slice(0, 10));
  const newEmployees = useMemo(
    () => rows.filter((r) => !r.isExternal && r.accessReviewedAt == null && r.joinedOn != null && r.joinedOn >= newCutoff),
    [rows, newCutoff],
  );
  function markReviewed(r: AksesEmployee) {
    run(r.id, () => markAccessReviewed(r.id), () => patchRow(r.id, { accessReviewedAt: new Date().toISOString() }));
  }
  /** Pilih pegawai ini di Langkah 1 (dari kartu Pegawai Baru). */
  function pickEmployee(id: string) {
    setRecipient('employee'); setSelEmp(id); setPanel(null); setPanelMsg(null); setAddPageSel('');
  }

  // ── Mode Halaman: pemegang halaman terpilih + filter (peran/divisi) + cakupan per-peran. ──
  const [holderRoleSel, setHolderRoleSel] = useState<Set<string>>(new Set()); // kosong = semua peran
  const [holderDeptSel, setHolderDeptSel] = useState<Set<string>>(new Set()); // kosong = semua divisi
  const holders = useMemo(
    () => (recipient === 'page' && selPage ? rows.filter((e) => (e.grants[selPage]?.scopes.length ?? 0) > 0) : []),
    [rows, recipient, selPage],
  );
  const holderDepts = useMemo(() => [...new Set(holders.map((h) => h.dept))].sort(), [holders]);
  const filteredHolders = useMemo(() => holders.filter((h) =>
    (holderDeptSel.size === 0 || holderDeptSel.has(h.dept)) &&
    (holderRoleSel.size === 0 || holderRoleTags(h).some((t) => holderRoleSel.has(t))),
  ), [holders, holderRoleSel, holderDeptSel]);
  const holdersPager = usePager(filteredHolders);
  // Cakupan per-peran: berapa anggota tiap peran yang MEMEGANG halaman ini → chip "se-peran"
  // (hijau bila SELURUH anggota peran memegangnya). Klik chip = saring daftar ke peran itu.
  const roleCoverage = useMemo(() => {
    if (recipient !== 'page' || !selPage) return [];
    return GRANT_ROLE_TARGETS.map((rt) => {
      const members = roleMemberRows(rt);
      const held = members.filter((m) => (m.grants[selPage]?.scopes.length ?? 0) > 0).length;
      return { rt, total: members.length, held };
    }).filter((c) => c.total > 0 && c.held > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, recipient, selPage]);

  const panelPage = panel ? pages.find((p) => p.key === panel.section) ?? null : null;
  const panelEmp = panel && panel.empId ? rows.find((r) => r.id === panel.empId) ?? null : null;
  const showTeamScope = panel?.roleTarget === 'koordinator' || (!!panelEmp && panelEmp.isCoordinator);
  const visibleScopes = scopes.filter((s) => s.key !== 'coordinator_team' || showTeamScope);

  const btn = (active: boolean, tone: string) =>
    `inline-flex items-center gap-1.5 text-xs font-semibold min-h-9 px-3 rounded-full border disabled:opacity-60 ${active ? tone : 'bg-surface text-ink-soft border-line hover:text-ink hover:border-line-strong'}`;
  const izinBadge = (g: { canEdit: boolean; canFinalize: boolean }) =>
    g.canFinalize ? { t: 'finalisasi', i: PenLine, c: 'bg-warn-tint text-warn-ink border-warn-tint' }
    : g.canEdit ? { t: 'meringkas', i: PenLine, c: 'bg-surface text-brand-ink border-brand/30' }
    : { t: 'lihat', i: Eye, c: 'bg-neutral-tint text-ink-soft border-neutral-tint' };

  /** Kartu Lingkup & Izin (dipakai mode pegawai & peran). Fungsi render biasa, BUKAN komponen: komponen yang
   *  didefinisikan di dalam render dibuat ulang tiap render (state & fokus input hilang). */
  function renderPanelCard() {
    if (!panel || !panelPage) return null;
    return (
      <div className="mt-3 rounded-xl border border-line bg-infarm-surface p-4">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <CardTitle icon={SlidersHorizontal}>Atur: {panelPage.label}</CardTitle>
            {panel.roleTarget
              ? <p className="text-xs text-brand-ink font-semibold mt-0.5">Semua {GRANT_ROLE_TARGET_LABELS[panel.roleTarget as GrantRoleTarget]} · <span className="font-mono">{roleTargetRows(panel.roleTarget).length}</span> orang</p>
              : <p className="text-xs text-ink-soft mt-0.5">{panelEmp?.name} · {panelEmp?.dept}</p>}
          </div>
          <button type="button" onClick={() => { setPanel(null); setPanelMsg(null); }} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-faint hover:text-ink-soft">Tutup <X className="w-3.5 h-3.5" /></button>
        </div>

        {/* Lingkup data (MULTI). "Semua pegawai" menyerap → mematikan lingkup lain. */}
        <div className="mb-3">
          <p className="text-xs font-semibold text-ink-soft mb-1.5">Lingkup data <span className="font-normal text-ink-faint">(boleh lebih dari satu)</span></p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {visibleScopes.map((s) => {
              const checked = panel.scopes.includes(s.key);
              const disabled = pending || (s.key !== 'all' && panel.scopes.includes('all'));
              return (
                <label key={s.key} className={`flex items-center gap-2 text-[13px] ${disabled ? 'opacity-40' : 'cursor-pointer'}`}>
                  <input type="checkbox" checked={checked} disabled={disabled} onChange={() => togglePanelScope(s.key)} className="accent-brand" />
                  <span className="text-ink">{s.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Izin 3-tingkat (halaman administrator saja). */}
        <div className="mb-3">
          <p className="text-xs font-semibold text-ink-soft mb-1.5">Izin</p>
          {panelPage.kind === 'administrator' ? (
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                <input type="radio" name="panel-izin" checked={!panel.canEdit} disabled={pending}
                  onChange={() => setPanel((p) => (p ? { ...p, canEdit: false, canFinalize: false } : p))} className="accent-brand" />
                <span className="text-ink">Lihat saja</span>
              </label>
              <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                <input type="radio" name="panel-izin" checked={panel.canEdit && !panel.canFinalize} disabled={pending}
                  onChange={() => setPanel((p) => (p ? { ...p, canEdit: true, canFinalize: false } : p))} className="accent-brand" />
                <span className="text-ink">Boleh meringkas <span className="text-xs text-ink-faint">(tulis Ringkasan Aspek, tanpa finalisasi)</span></span>
              </label>
              <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                <input type="radio" name="panel-izin" checked={panel.canEdit && panel.canFinalize} disabled={pending}
                  onChange={() => setPanel((p) => (p ? { ...p, canEdit: true, canFinalize: true } : p))} className="accent-brand" />
                <span className="text-ink">Boleh finalisasi <span className="text-xs text-ink-faint">(termasuk finalisasi &amp; rilis)</span></span>
              </label>
            </div>
          ) : (
            <p className="text-xs text-ink-soft">Halaman pemantauan selalu <strong>hanya lihat</strong>.</p>
          )}
        </div>

        {panelMsg && <p className={`text-xs font-semibold mb-2 ${panelMsg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{panelMsg.text}</p>}
        <div className="flex items-center gap-2">
          <button type="button" onClick={savePanel} disabled={pending}
            className={PRIMARY_BTN}>Simpan akses</button>
          {!panel.roleTarget && panelEmp?.grants[panel.section] && (
            <button type="button" onClick={() => revokeGrant(panelEmp, panel.section)} disabled={pending}
              className={DANGER_BTN}>Cabut akses</button>
          )}
        </div>
      </div>
    );
  }

  const RECIPIENTS: { key: Recipient; label: string; icon: React.ElementType }[] = [
    { key: 'employee', label: 'Seorang pegawai', icon: UserPlus },
    { key: 'role', label: 'Sebuah peran', icon: Users },
    { key: 'page', label: 'Sebuah halaman', icon: FileStack },
  ];

  return (
    <div>
      {/* Tab utama: Kelola Akses | Log aktivitas */}
      <TabBar>
        {([['kelola', 'Kelola Akses', SlidersHorizontal], ...(claude ? [['claude', 'Koneksi Claude', Plug] as const] : []), ['log', 'Log aktivitas', ScrollText]] as const).map(([key, label, Icon]) => (
          <TabButton key={key} active={mainTab === key} onClick={() => setMainTab(key)} icon={Icon}>{label}</TabButton>
        ))}
      </TabBar>
      <TabPanel>

      {mainTab === 'log' && <AksesLog rows={logRows} page={logPage} pageSize={logPageSize} total={logTotal} />}

      {mainTab === 'claude' && claude && <ClaudeAccess data={claude} />}

      {mainTab === 'kelola' && (<>
        {/* Pegawai Baru: pintasan meninjau akses pegawai yang baru masuk. */}
        {newEmployees.length > 0 && (
          <div className={`${CARD} mb-5`}>
            <CardTitle icon={UserPlus} className="mb-3">Pegawai Baru <span className="font-mono font-semibold text-warn-ink">({newEmployees.length})</span></CardTitle>
            <div className="mb-3 max-w-3xl">
              <Note tone="warn">
                Bergabung ≤ {NEW_WINDOW_DAYS} hari dan belum direview. Mereka hanya punya akses <strong>bawaan peran</strong>.
                Klik <span className="font-semibold">Tinjau</span>, lalu <span className="font-semibold">Tandai selesai</span>.
              </Note>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {newEmployees.map((r) => {
                const gc = grantedSections(r).length;
                return (
                  <div key={r.id} className="rounded-xl border border-line bg-infarm-surface p-3">
                    <div className="font-semibold text-ink text-[13px]">{r.name}</div>
                    <div className="text-xs text-ink-soft">{r.dept} · {ROLE_LABEL[r.role] ?? r.role} · masuk <span className="font-mono">{r.joinedOn}</span></div>
                    <div className="text-xs text-ink-faint mt-0.5">{gc ? `${gc} akses tambahan` : 'belum ada akses tambahan'}</div>
                    {msg && msg.id === r.id && <div className={`text-xs font-semibold mt-1 ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</div>}
                    <div className="flex items-center gap-2 mt-2">
                      <button type="button" onClick={() => pickEmployee(r.id)} disabled={pending}
                        className={PRIMARY_BTN}>Tinjau</button>
                      <button type="button" onClick={() => markReviewed(r)} disabled={pending}
                        className={GHOST_BTN}>Tandai selesai</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Langkah 1 — Pilih penerima ── */}
        <div className={`${CARD} mb-4`}>
          <h3 className={SECTION_LABEL}>Langkah 1 · Pilih siapa</h3>
          <div className="flex flex-wrap gap-2 mb-3">
            {RECIPIENTS.map((r) => {
              const Icon = r.icon;
              const active = recipient === r.key;
              return (
                <button key={r.key} type="button" onClick={() => { setRecipient(r.key); setPanel(null); setPanelMsg(null); }}
                  className={pillCls(active)}>
                  <Icon className="w-4 h-4" />{r.label}
                </button>
              );
            })}
          </div>
          {recipient === 'employee' && (
            <SearchableSelect value={selEmp} onChange={(v) => { setSelEmp(v); setPanel(null); setAddPageSel(''); }}
              options={empOptions} placeholder="— cari & pilih pegawai —" ariaLabel="Pilih pegawai"
              className={`${SELECT} max-w-md`} />
          )}
          {recipient === 'role' && (
            <select value={selRole} onChange={(e) => { setSelRole(e.target.value); setPanel(null); setAddPageSel(''); }}
              className={`${SELECT} w-full max-w-md font-semibold`}>
              {GRANT_ROLE_TARGETS.map((rt) => <option key={rt} value={rt}>Semua {GRANT_ROLE_TARGET_LABELS[rt]}</option>)}
            </select>
          )}
          {recipient === 'page' && (
            <select value={selPage} onChange={(e) => { setSelPage(e.target.value); setPanel(null); setHolderRoleSel(new Set()); setHolderDeptSel(new Set()); }}
              className={`${SELECT} w-full max-w-md font-semibold`}>
              <option value="">— pilih halaman —</option>
              {pages.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          )}
        </div>

        {/* ── Langkah 2 — Profil / aksi ── */}
        {recipient === 'employee' && !selEmpObj && (
          <p className="text-[13px] text-ink-soft py-8 text-center">Pilih pegawai di atas untuk melihat & mengatur aksesnya.</p>
        )}

        {recipient === 'employee' && selEmpObj && (() => {
          const emp = selEmpObj;
          const secs = grantedSections(emp);
          const eligibleHrd = emp.role !== 'direksi' && emp.role !== 'hrd' && (isHrdDept(emp.dept) || emp.isHrdAdmin);
          const eligibleCoord = emp.role === 'employee';
          return (
            <div className={`${CARD} space-y-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle icon={UserRound}>{emp.name}</CardTitle>
                  <div className="text-xs text-ink-soft mt-0.5">{emp.dept} · {ROLE_LABEL[emp.role] ?? emp.role}</div>
                </div>
                {secs.length > 1 && (
                  <button type="button" onClick={() => setBulkRevoke({ kind: 'employee', empId: emp.id, name: emp.name, count: secs.length })} disabled={pending}
                    className={DANGER_BTN}>Cabut semua akses halaman</button>
                )}
              </div>
              {msg && msg.id === emp.id && <div className={`text-xs font-semibold ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</div>}

              {/* (A) Bawaan peran */}
              <div className="pt-3 border-t border-line-soft">
                <p className={SECTION_LABEL}>Akses bawaan peran <span className="font-normal normal-case tracking-normal text-ink-faint">(otomatis, tak bisa diubah di sini)</span></p>
                <ul className="text-[13px] text-ink-soft space-y-0.5 list-disc pl-4">
                  {inheritedAccess(emp).map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              </div>

              {/* (B) Akses halaman tambahan */}
              <div className="pt-3 border-t border-line-soft">
                <p className={SECTION_LABEL}>Akses halaman tambahan</p>
                {secs.length === 0 ? (
                  <p className="text-[13px] text-ink-soft mb-2">Belum ada. Beri akses halaman di bawah.</p>
                ) : (
                  <div className="space-y-1.5 mb-2">
                    {secs.map((section) => {
                      const g = emp.grants[section];
                      const isAdmin = pages.find((p) => p.key === section)?.kind === 'administrator';
                      const summary = g.scopes.map((s) => scopeLabelByKey[s] ?? s).join(' + ');
                      const bd = izinBadge(g);
                      const BdIcon = bd.i;
                      return (
                        <div key={section} className="flex items-center gap-2 rounded-xl bg-brand-tint px-3 py-2">
                          <button type="button" onClick={() => openPanel(emp.id, section)} disabled={pending} title="Ubah lingkup akses ini"
                            className="flex-1 min-w-0 text-left text-[13px] disabled:opacity-50">
                            <span className="font-semibold text-brand-ink">{pageLabelByKey[section] ?? section}</span>
                            <span className="text-brand-ink/80"> · {summary}</span>
                            <Pencil aria-hidden className="inline w-3.5 h-3.5 ml-1.5 -mt-0.5 text-brand-ink/60" />
                          </button>
                          {isAdmin && (
                            <button type="button" onClick={() => cycleIzin(emp, section)} disabled={pending} title="Ganti izin bergiliran: Lihat → Meringkas → Finalisasi"
                              className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border disabled:opacity-50 ${bd.c}`}><BdIcon className="w-3 h-3" />{bd.t}</button>
                          )}
                          <button type="button" onClick={() => revokeGrant(emp, section)} disabled={pending} title="Cabut akses ini"
                            aria-label={`Cabut akses ${pageLabelByKey[section] ?? section}`}
                            className="shrink-0 inline-flex items-center justify-center w-7 h-7 text-danger-ink hover:bg-danger-tint rounded-control disabled:opacity-50"><X className="w-4 h-4" /></button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* Beri akses halaman baru */}
                <div className="flex flex-wrap items-center gap-2">
                  <select value={addPageSel} onChange={(e) => setAddPageSel(e.target.value)}
                    className={SELECT}>
                    <option value="">＋ beri akses halaman…</option>
                    {pages.map((p) => <option key={p.key} value={p.key}>{p.label}{emp.grants[p.key] ? ' (ubah)' : ''}</option>)}
                  </select>
                  <button type="button" onClick={() => { if (addPageSel) openPanel(emp.id, addPageSel); }} disabled={!addPageSel || pending}
                    className={PRIMARY_BTN}>
                    <SlidersHorizontal className="w-4 h-4" /> Atur →
                  </button>
                </div>
                {panel && !panel.roleTarget && panel.empId === emp.id && renderPanelCard()}
              </div>

              {/* (C) Kapabilitas */}
              <div className="pt-3 border-t border-line-soft">
                <p className={SECTION_LABEL}>Izin khusus / jabatan</p>
                {!eligibleHrd && !eligibleCoord ? (
                  <p className="text-[13px] text-ink-soft">Tidak ada izin khusus yang berlaku untuk {ROLE_LABEL[emp.role] ?? emp.role} ini.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {eligibleHrd && (
                      <button type="button" onClick={() => toggleHrd(emp)} disabled={pending}
                        title={emp.isHrdAdmin ? 'Cabut izin HRD Admin' : 'Beri izin HRD Admin'}
                        className={btn(emp.isHrdAdmin, 'text-brand-ink bg-brand-tint border-brand-tint hover:border-brand/40')}><ShieldCheck className="w-4 h-4" /> HRD Admin</button>
                    )}
                    {emp.isHrdAdmin && emp.id !== meId && (
                      <button type="button" onClick={() => setSectionsDlg({ r: emp, full: !(emp.hrdSections && emp.hrdSections.length > 0), selected: new Set(emp.hrdSections ?? []) })} disabled={pending}
                        title="Atur bagian admin yang boleh dibuka rekan HRD ini"
                        className={btn(!!(emp.hrdSections && emp.hrdSections.length > 0), 'text-warn-ink bg-warn-tint border-warn-tint hover:border-warn/40')}>
                        <SlidersHorizontal className="w-4 h-4" /> Atur Akses{emp.hrdSections && emp.hrdSections.length > 0 ? ` (${emp.hrdSections.length})` : ''}</button>
                    )}
                    {eligibleCoord && (
                      <button type="button" onClick={() => toggleCoord(emp)} disabled={pending}
                        title={emp.isCoordinator ? 'Cabut peran Koordinator' : 'Jadikan Koordinator'}
                        className={btn(emp.isCoordinator, 'text-infarm-soil bg-infarm-cream border-infarm-cream hover:border-infarm-soil/40')}><Users className="w-4 h-4" /> Koordinator</button>
                    )}
                    {emp.isCoordinator && (
                      <button type="button" onClick={() => setCoordDlg({ r: emp, selected: new Set(teams[emp.id] ?? []), q: '' })} disabled={pending}
                        title="Kelola pegawai yang dinaungi koordinator ini"
                        className={btn(!!teams[emp.id]?.length, 'text-infarm-soil bg-infarm-cream border-infarm-cream hover:border-infarm-soil/40')}>
                        <ListChecks className="w-4 h-4" /> Kelola Tim{teams[emp.id]?.length ? ` (${teams[emp.id].length})` : ''}</button>
                    )}
                  </div>
                )}
                {emp.isCoordinator && (() => {
                  const value = areaDraft?.id === emp.id ? areaDraft.value : (emp.coordinatorArea ?? '');
                  const changed = value.trim() !== (emp.coordinatorArea ?? '');
                  return (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label htmlFor="coord-area" className="text-[13px] font-semibold text-ink">Bidang Koordinator:</label>
                      <input id="coord-area" value={value} maxLength={60} placeholder="mis. Konten, Purchasing, Warehouse"
                        onChange={(e) => setAreaDraft({ id: emp.id, value: e.target.value })}
                        onKeyDown={(e) => { if (e.key === 'Enter' && changed) saveArea(emp, value); }}
                        className={`${SELECT} w-64 max-w-full`} />
                      <button type="button" onClick={() => saveArea(emp, value)} disabled={pending || !changed} className={GHOST_BTN}>Simpan</button>
                      <span className="text-xs text-ink-soft">Keterangan saja, tidak mengubah akses.</span>
                    </div>
                  );
                })()}
                <p className="text-xs text-ink-faint mt-2">Peninjau Lintas Divisi kini diberikan lewat akses halaman <strong>“Review & Finalisasi”</strong> (lingkup “selain divisinya”, izin “Boleh meringkas”).</p>
              </div>
            </div>
          );
        })()}

        {/* Mode PERAN: beri akses halaman ke semua anggota peran. */}
        {recipient === 'role' && (
          <div className={CARD}>
            <p className="text-[13px] text-ink-soft mb-3">
              Diterapkan ke <strong className="data-value">{roleTargetRows(selRole).length}</strong> {GRANT_ROLE_TARGET_LABELS[selRole as GrantRoleTarget]} saat ini
              {roleMemberRows(selRole).some((r) => r.id === meId) && <span className="text-ink-faint"> (Anda sendiri tidak termasuk)</span>}.
              Pegawai baru tidak otomatis ikut. <span className="text-ink-faint">Izin khusus (HRD/Koordinator) diberikan per orang.</span>
            </p>

            {/* Daftar koordinator saat ini (siapa saja yang sedang menjabat + tim naungannya). */}
            {selRole === 'koordinator' && (
              <div className="mb-3 rounded-xl border border-line bg-infarm-surface p-3">
                <p className={SECTION_LABEL}>Koordinator saat ini (<span className="font-mono">{roleMemberRows('koordinator').length}</span>)</p>
                {roleMemberRows('koordinator').length === 0 ? (
                  <p className="text-[13px] text-ink-soft">Belum ada koordinator. Tetapkan lewat pilihan <strong>Seorang pegawai</strong> → izin khusus <strong>Koordinator</strong>.</p>
                ) : (
                  <ul className="divide-y divide-line-soft">
                    {roleMemberRows('koordinator').map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-x-2 py-1.5 text-[13px]">
                        <span className="font-semibold text-ink">{c.name}</span>
                        <span className="text-ink-soft">· {c.dept}{c.coordinatorArea ? ` · ${c.coordinatorArea}` : ''}</span>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-infarm-cream text-infarm-soil">menaungi <span className="font-mono">{teams[c.id]?.length ?? 0}</span> pegawai</span>
                        <button type="button" onClick={() => pickEmployee(c.id)}
                          className="ml-auto text-xs font-semibold text-brand-ink hover:underline">Kelola →</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select value={addPageSel} onChange={(e) => setAddPageSel(e.target.value)}
                className={SELECT}>
                <option value="">＋ beri akses halaman…</option>
                {pages.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              <button type="button" onClick={() => { if (addPageSel) openRolePanel(selRole, addPageSel); }} disabled={!addPageSel || pending}
                className={PRIMARY_BTN}>
                <SlidersHorizontal className="w-4 h-4" /> Atur →
              </button>
            </div>
            {msg && msg.id === `role:${selRole}` && <p className={`text-xs font-semibold mt-2 ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</p>}
            {panel && panel.roleTarget === selRole && renderPanelCard()}
          </div>
        )}

        {/* Mode HALAMAN: pemegang + cabut (satu / semua). */}
        {recipient === 'page' && !selPage && (
          <p className="text-[13px] text-ink-soft py-8 text-center">Pilih halaman di atas untuk melihat siapa saja pemegangnya.</p>
        )}
        {recipient === 'page' && selPage && (
          <div className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <CardTitle icon={FileStack}>Pemegang: {pageLabelByKey[selPage] ?? selPage}</CardTitle>
                <p className="text-xs text-ink-soft mt-0.5"><span className="font-mono">{holders.length}</span> pegawai memegang akses halaman ini.</p>
                {msg && msg.id === `page:${selPage}` && <p className={`text-xs font-semibold mt-0.5 ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</p>}
              </div>
              {holders.length > 0 && (
                <button type="button" onClick={() => setBulkRevoke({ kind: 'page', section: selPage, count: holders.length })} disabled={pending}
                  className={DANGER_BTN}>
                  <X className="w-3.5 h-3.5" /> Cabut dari semua ({holders.length})</button>
              )}
            </div>

            {/* Cakupan per-peran (chip "se-peran"): hijau = SELURUH anggota peran memegang; klik = saring. */}
            {roleCoverage.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mb-3">
                <span className="text-xs text-ink-soft">Cakupan peran:</span>
                {roleCoverage.map((c) => {
                  const full = c.held === c.total;
                  const label = GRANT_ROLE_TARGET_LABELS[c.rt];
                  const activeFilter = holderRoleSel.has(c.rt);
                  return (
                    <button key={c.rt} type="button"
                      onClick={() => { setHolderRoleSel((s) => { const n = new Set(s); if (n.has(c.rt)) n.delete(c.rt); else n.add(c.rt); return n; }); holdersPager.setPage(0); }}
                      title={full ? `Semua ${label} (${c.total}) memegang halaman ini — klik untuk menyaring daftar` : `${c.held} dari ${c.total} ${label} memegang — klik untuk menyaring`}
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border transition-shadow ${activeFilter ? 'ring-2 ring-offset-1 ring-brand/40 ' : ''}${full ? 'bg-brand-tint text-brand-ink border-brand-tint' : 'bg-neutral-tint text-ink-soft border-line'}`}>
                      {full ? <><Check className="w-3 h-3" />{`Semua ${label} (${c.total})`}</> : `${c.held}/${c.total} ${label}`}
                    </button>
                  );
                })}
              </div>
            )}

            {holders.length === 0 ? (
              <p className="text-[13px] text-ink-soft">Belum ada pemegang. Berikan lewat pilihan <strong>Seorang pegawai</strong> atau <strong>Sebuah peran</strong>.</p>
            ) : (
              <div className="space-y-3">
                {/* Filter pemegang: per peran & per divisi (kosong = semua). */}
                <div className="flex flex-wrap items-center gap-2">
                  <MultiCheckFilter label="Peran"
                    options={GRANT_ROLE_TARGETS.map((rt) => ({ value: rt, label: GRANT_ROLE_TARGET_LABELS[rt] }))}
                    selected={holderRoleSel} onChange={(s) => { setHolderRoleSel(s); holdersPager.setPage(0); }} />
                  <MultiCheckFilter label="Divisi"
                    options={holderDepts.map((d) => ({ value: d, label: d }))}
                    selected={holderDeptSel} onChange={(s) => { setHolderDeptSel(s); holdersPager.setPage(0); }} />
                  {(holderRoleSel.size > 0 || holderDeptSel.size > 0) && (
                    <button type="button" onClick={() => { setHolderRoleSel(new Set()); setHolderDeptSel(new Set()); holdersPager.setPage(0); }}
                      className="text-[13px] font-semibold min-h-9 px-4 rounded-xl bg-neutral-tint text-ink-soft hover:text-ink">Bersihkan</button>
                  )}
                  <span className="text-xs text-ink-soft ml-auto"><span className="font-mono">{filteredHolders.length}</span> dari <span className="font-mono">{holders.length}</span> pemegang</span>
                </div>

                {filteredHolders.length === 0 ? (
                  <p className="text-[13px] text-ink-soft py-4 text-center">Tak ada pemegang cocok dengan filter.</p>
                ) : (<StableHeight>
                <div className="space-y-1.5">
                  {holdersPager.shown.map((emp) => {
                    const g = emp.grants[selPage];
                    const isAdmin = pages.find((p) => p.key === selPage)?.kind === 'administrator';
                    const summary = g.scopes.map((s) => scopeLabelByKey[s] ?? s).join(' + ');
                    const bd = izinBadge(g);
                    const BdIcon = bd.i;
                    return (
                      <div key={emp.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 hover:bg-infarm-surface/60">
                        <div className="flex-1 min-w-0 text-[13px]">
                          <span className="font-semibold text-ink">{emp.name}</span>
                          <span className="text-ink-soft"> · {emp.dept} · {summary}</span>
                        </div>
                        {isAdmin && (
                          <button type="button" onClick={() => cycleIzin(emp, selPage)} disabled={pending} title="Putar izin: Lihat → Meringkas → Finalisasi"
                            className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border disabled:opacity-50 ${bd.c}`}><BdIcon className="w-3 h-3" />{bd.t}</button>
                        )}
                        <button type="button" onClick={() => revokeGrant(emp, selPage)} disabled={pending} title="Cabut akses pegawai ini"
                          className="shrink-0 inline-flex items-center justify-center w-7 h-7 text-danger-ink hover:bg-danger-tint rounded-control disabled:opacity-50"><X className="w-4 h-4" /></button>
                      </div>
                    );
                  })}
                </div>
                <Pager page={holdersPager.page} pageCount={holdersPager.pageCount} setPage={holdersPager.setPage}
                  total={holdersPager.total} rangeFrom={holdersPager.rangeFrom} rangeTo={holdersPager.rangeTo} unit="pemegang" />
                </StableHeight>)}
              </div>
            )}
          </div>
        )}

        <div className="mt-4 max-w-3xl">
          <Note>
            Lingkup dan izin diterapkan di server. Semua perubahan tercatat di <span className="font-semibold text-ink-soft">Log aktivitas</span>.
            “Atur Akses” hanya membatasi <strong>menu</strong> rekan HRD, bukan mengunci data.
          </Note>
        </div>
      </>)}
      </TabPanel>

      {/* Dialog: Tim Koordinasi */}
      <ConfirmDialog open={!!coordDlg} icon="👥" title={coordDlg ? `Tim Koordinasi — ${coordDlg.r.name}` : ''} tone="primary"
        confirmLabel={coordDlg ? `Simpan (${coordDlg.selected.size})` : 'Simpan'} busy={pending}
        onConfirm={submitCoord} onCancel={() => { if (!pending) setCoordDlg(null); }}>
        <p>Pilih pegawai yang dinaungi koordinator ini — hanya pegawai <strong>sedivisi</strong> ({coordDlg?.r.dept}) yang belum punya koordinator lain.</p>
        <input value={coordDlg?.q ?? ''} onChange={(e) => setCoordDlg((c) => (c ? { ...c, q: e.target.value } : c))}
          placeholder="Cari nama / divisi…" className={`${FIELD} w-full`} />
        <div className="max-h-64 overflow-y-auto border border-line rounded-control divide-y divide-line-soft">
          {coordDlg && (() => {
            const term = coordDlg.q.trim().toLowerCase();
            // Hanya pegawai SEDIVISI dgn koordinator (ditegakkan juga di server). Anggota lama beda
            // divisi tetap ditampilkan (ditandai) agar bisa dilepas — simpan ditolak selama masih tercentang.
            const cands = rows.filter((r) => r.id !== coordDlg.r.id && !r.isExternal && r.role !== 'direksi' && r.role !== 'manager'
              && (r.dept === coordDlg.r.dept || coordDlg.selected.has(r.id))
              && (!term || `${r.name} ${r.dept}`.toLowerCase().includes(term)));
            if (cands.length === 0) return <p className="text-xs text-ink-soft italic p-3">Tidak ada pegawai cocok.</p>;
            // Satu pegawai satu koordinator (ditegakkan juga di server): yang sudah di tim lain tak bisa dicentang.
            const ownerOf = new Map<string, string>();
            for (const [cid, ids] of Object.entries(teams)) {
              if (cid === coordDlg.r.id) continue;
              const name = rows.find((x) => x.id === cid)?.name ?? 'koordinator lain';
              for (const id of ids) ownerOf.set(id, name);
            }
            return cands.map((r) => {
              const checked = coordDlg.selected.has(r.id);
              const owner = ownerOf.get(r.id);
              const locked = !!owner && !checked;
              const outside = r.dept !== coordDlg.r.dept;
              return (
                <label key={r.id} className={`flex items-center gap-2 px-2.5 py-1.5 ${locked ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-neutral-tint'} ${checked ? 'bg-brand-tint/60' : ''}`}>
                  <input type="checkbox" checked={checked} disabled={locked} onChange={() => setCoordDlg((c) => {
                    if (!c) return c; const s = new Set(c.selected); if (s.has(r.id)) s.delete(r.id); else s.add(r.id); return { ...c, selected: s };
                  })} className="accent-brand" />
                  <span className="text-xs text-ink font-semibold">{r.name}</span>
                  <span className="text-[11px] text-ink-faint">{r.dept}</span>
                  {outside && <span className="ml-auto text-[11px] font-semibold text-danger-ink bg-danger-tint px-2 py-0.5 rounded-full">berbeda divisi — lepaskan</span>}
                  {owner && !outside && (
                    <span className={`ml-auto text-[11px] font-semibold px-2 py-0.5 rounded-full ${checked ? 'text-danger-ink bg-danger-tint' : 'text-ink-soft bg-neutral-tint'}`}>
                      {checked ? `juga di tim ${owner} — lepaskan` : `di tim ${owner}`}
                    </span>
                  )}
                </label>
              );
            });
          })()}
        </div>
      </ConfirmDialog>

      {/* Dialog: Atur Akses HRD (hrd_sections) */}
      <ConfirmDialog open={!!sectionsDlg} icon="🧩" title={sectionsDlg ? `Atur Akses HRD — ${sectionsDlg.r.name}` : ''} tone="primary"
        confirmLabel={sectionsDlg ? (sectionsDlg.full ? 'Simpan (Akses penuh)' : `Simpan (${sectionsDlg.selected.size})`) : 'Simpan'} busy={pending}
        onConfirm={submitSections} onCancel={() => { if (!pending) setSectionsDlg(null); }}>
        <p>Batasi halaman admin yang boleh dibuka rekan HRD ini. <strong>Akses penuh</strong> = semua bagian.</p>
        <Note tone="warn">
          Ini hanya membatasi <strong>menu</strong>, bukan mengunci data — pemegang izin HRD tetap bisa membaca data. Gunakan untuk pembagian tugas antarrekan HRD.
        </Note>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 cursor-pointer text-[13px]">
            <input type="radio" name="hrd-scope" checked={!!sectionsDlg?.full} onChange={() => setSectionsDlg((d) => (d ? { ...d, full: true } : d))} className="accent-brand" />
            <span className="font-semibold text-ink">Akses penuh (semua bagian)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer text-[13px]">
            <input type="radio" name="hrd-scope" checked={!sectionsDlg?.full} onChange={() => setSectionsDlg((d) => (d ? { ...d, full: false } : d))} className="accent-brand" />
            <span className="font-semibold text-ink">Akses terbatas — centang bagian yang diizinkan:</span>
          </label>
        </div>
        {sectionsDlg && !sectionsDlg.full && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 border border-line rounded-control p-2 max-h-64 overflow-y-auto">
            {HRD_SECTIONS.map((s) => {
              const checked = sectionsDlg.selected.has(s);
              return (
                <label key={s} className={`flex items-center gap-2 px-2 py-1.5 rounded-control cursor-pointer hover:bg-neutral-tint ${checked ? 'bg-brand-tint/70' : ''}`}>
                  <input type="checkbox" checked={checked} onChange={() => setSectionsDlg((d) => {
                    if (!d) return d; const sel = new Set(d.selected); if (sel.has(s)) sel.delete(s); else sel.add(s); return { ...d, selected: sel };
                  })} className="accent-brand" />
                  <span className="text-xs text-ink">{HRD_SECTION_LABELS[s as HrdSection]}</span>
                </label>
              );
            })}
          </div>
        )}
      </ConfirmDialog>

      {/* Konfirmasi cabut-massal */}
      <ConfirmDialog open={!!bulkRevoke} icon="🗑️" title="Cabut akses secara massal?" tone="danger"
        confirmLabel={bulkRevoke ? `Ya, cabut (${bulkRevoke.count})` : 'Ya, cabut'} busy={pending}
        onConfirm={() => { if (!bulkRevoke) return; if (bulkRevoke.kind === 'page') doRevokePageAll(bulkRevoke.section); else doRevokeEmployeeAll(bulkRevoke.empId); }}
        onCancel={() => { if (!pending) setBulkRevoke(null); }}>
        {bulkRevoke?.kind === 'page' && (
          <p>Mencabut akses halaman <strong>{pageLabelByKey[bulkRevoke.section] ?? bulkRevoke.section}</strong> dari <strong>{bulkRevoke.count} pegawai</strong> sekaligus. Akses bawaan peran mereka tak terpengaruh. Lanjutkan?</p>
        )}
        {bulkRevoke?.kind === 'employee' && (
          <p>Mencabut <strong>semua {bulkRevoke.count} akses halaman</strong> milik <strong>{bulkRevoke.name}</strong>. Akses bawaan perannya tak terpengaruh. Lanjutkan?</p>
        )}
      </ConfirmDialog>

      {/* Peringatan: izin FINALISASI ke PERAN luas */}
      <ConfirmDialog open={!!roleConfirm} icon="⚠️" title="Beri izin finalisasi ke banyak orang?" tone="danger"
        confirmLabel={roleConfirm ? `Ya, berikan ke ${roleConfirm.count} orang` : 'Ya, berikan'} busy={pending}
        onConfirm={() => roleConfirm && doRoleSave(roleConfirm.roleTarget, roleConfirm.section, roleConfirm.scopes, roleConfirm.canEdit, roleConfirm.canFinalize)}
        onCancel={() => { if (!pending) setRoleConfirm(null); }}>
        {roleConfirm && (
          <p><strong>SEMUA {GRANT_ROLE_TARGET_LABELS[roleConfirm.roleTarget as GrantRoleTarget]} ({roleConfirm.count} orang)</strong> akan bisa <strong>memfinalisasi dan merilis</strong> halaman <strong>{pages.find((p) => p.key === roleConfirm.section)?.label}</strong> di lingkupnya masing-masing. Ini izin paling berdampak. Lanjutkan?</p>
        )}
      </ConfirmDialog>
    </div>
  );
}
