import { redirect } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { isFullHrd, GRANTABLE_PAGES, GRANTABLE_PAGE_LABELS, GRANTABLE_PAGE_KIND, PAGE_SCOPES, PAGE_SCOPE_LABELS } from '@/lib/auth/roles';
import { ACCESS_AUDIT_ACTIONS } from '@/lib/audit/log';
import { AksesClient, type AksesEmployee } from './akses-client';
import { type AksesLogRow } from './akses-log';
import { type ClaudeAccessData } from './claude-access';
import { reachOf } from '@/lib/mcp/access';
import { mcpEnabled, mcpPilot } from '@/lib/mcp/config';
import { tableMissing } from '@/lib/report-folder';
import { fetchAllPaged } from '@/lib/supabase/paginate';
import { CARD, PageTitle } from '@/components/infarm-ui';
import { INFARM_PAGE } from '@/app/infarm-fonts';

const LOG_PAGE_SIZE = 5;

/**
 * Manajemen Akses (HRD) — halaman TUNGGAL untuk memberi akses HALAMAN ber-lingkup kepada pegawai
 * non-HRD (SPV/Koordinator/Direksi/Employee): seluruh pegawai / hanya divisinya / selain divisinya
 * (RBAC data-driven, migrasi 0024). AUGMENT — tak mengubah akses default per-peran.
 *
 * GERBANG: HANYA HRD PENUH (isFullHrd) — rekan HRD yang aksesnya dibatasi tak boleh membuka halaman
 * ini (cegah menaikkan aksesnya sendiri). Data dibaca via service_role (daftar pegawai + grant).
 */
export default async function AdminAksesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; logPage?: string }>;
}) {
  const { tab: tabParam, logPage: logPageParam } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isFullHrd(me)) {
    return (
      <Shell>
        <Header />
        <div className={CARD}>
          <p className="text-[13px] text-ink-soft">Halaman ini hanya untuk HRD Admin dengan akses penuh.</p>
        </div>
      </Shell>
    );
  }

  const admin = createAdminClient();
  const [{ data: empData }, { data: grantData }, { data: coordData }] = await Promise.all([
    admin.from('employees').select('id, name, dept, role, is_external, is_hrd_admin, is_coordinator, hrd_sections, joined_on, access_reviewed_at').eq('is_external', false).order('dept').order('name'),
    admin.from('page_grants').select('employee_id, section, scope, scopes, can_edit, can_finalize'),
    admin.from('coordinator_team_members').select('coordinator_id, employee_id'),
  ]);

  // Bidang koordinator (0065) dibaca terpisah: kolom belum ada → tanpa bidang, halaman tetap jalan.
  const { data: areaRows, error: areaErr } = await admin.from('employees').select('id, coordinator_area').eq('is_coordinator', true);
  const areaBy = new Map(areaErr ? [] : (areaRows ?? []).map((r) => [r.id, r.coordinator_area ?? null]));

  // Tim per koordinator (untuk dialog): coordinator_id → daftar employee_id.
  const coordTeams: Record<string, string[]> = {};
  (coordData ?? []).forEach((c) => { (coordTeams[c.coordinator_id] ??= []).push(c.employee_id); });

  // Peta grant per pegawai: employee_id → { section → { scopes[], canEdit, canFinalize } }.
  // Utamakan kolom `scopes[]` (0028); fallback ke `scope` tunggal lama bila kosong.
  const grantsByEmp = new Map<string, Record<string, { scopes: string[]; canEdit: boolean; canFinalize: boolean }>>();
  (grantData ?? []).forEach((g) => {
    const m = grantsByEmp.get(g.employee_id) ?? {};
    const scopes = g.scopes && g.scopes.length ? g.scopes : (g.scope ? [g.scope] : []);
    const canEdit = !!g.can_edit;
    m[g.section] = { scopes, canEdit, canFinalize: canEdit && !!g.can_finalize };
    grantsByEmp.set(g.employee_id, m);
  });

  const employees: AksesEmployee[] = (empData ?? []).map((e) => ({
    id: e.id,
    name: e.name,
    dept: e.dept ?? '—',
    role: e.role,
    isExternal: !!e.is_external,
    isHrdAdmin: !!e.is_hrd_admin,
    isCoordinator: !!e.is_coordinator,
    coordinatorArea: areaBy.get(e.id) ?? null,
    hrdSections: e.hrd_sections ?? null,
    joinedOn: e.joined_on ?? null,
    accessReviewedAt: e.access_reviewed_at ?? null,
    grants: grantsByEmp.get(e.id) ?? {},
  }));

  const pages = GRANTABLE_PAGES.map((key) => ({ key, label: GRANTABLE_PAGE_LABELS[key], kind: GRANTABLE_PAGE_KIND[key] }));
  const scopes = PAGE_SCOPES.map((key) => ({ key, label: PAGE_SCOPE_LABELS[key] }));

  // ── Log Akses: jejak perubahan akses (grant halaman + izin peran) dari hrd_audit_log, disaring ke
  //    kode aksi akses saja (ACCESS_AUDIT_ACTIONS). Paginasi server-side (?logPage=), 8/hal. ──
  const logPage = Math.max(0, Number.parseInt(logPageParam ?? '0', 10) || 0);
  const { data: logData, count: logCount } = await admin
    .from('hrd_audit_log')
    .select('id, actor_name, summary, target_label, created_at', { count: 'exact' })
    .in('action', ACCESS_AUDIT_ACTIONS as unknown as string[])
    .order('created_at', { ascending: false })
    .range(logPage * LOG_PAGE_SIZE, logPage * LOG_PAGE_SIZE + LOG_PAGE_SIZE - 1);
  const logRows: AksesLogRow[] = (logData ?? []).map((r) => ({
    id: r.id,
    actor: r.actor_name ?? '—',
    summary: r.summary,
    targetLabel: r.target_label,
    createdAt: r.created_at,
  }));

  const initialTab = tabParam === 'cabut' || tabParam === 'log' ? tabParam : 'beri';

  return (
    <Shell>
      <Header />
      <AksesClient
        employees={employees} pages={pages} scopes={scopes} coordTeams={coordTeams} meId={user.id}
        initialTab={initialTab}
        logRows={logRows} logPage={logPage} logPageSize={LOG_PAGE_SIZE} logTotal={logCount ?? 0}
        claude={mcpEnabled() ? await loadClaudeAccess(admin) : null}
      />
    </Shell>
  );
}

/**
 * Pemakaian koneksi Claude per pegawai aktif (akses otomatis sejak 2026-12-29) + blokir HRD (0076), saklar darurat &
 * pegawai yang dibuka (0071). Tabel 0068 belum ada / gagal baca → `ready: false`. Bagian 0071 belum ada → saklar `null`, daftar dibuka kosong.
 */
async function loadClaudeAccess(admin: ReturnType<typeof createAdminClient>): Promise<ClaudeAccessData> {
  try {
    const [access, people, usage, sw, opened] = await Promise.all([
      fetchAllPaged((from, to) => admin.from('mcp_access').select('*').order('employee_id').range(from, to)),
      fetchAllPaged((from, to) => admin.from('employees').select('id, emp_code, name, dept, role, is_active, is_hrd_admin, is_coordinator, hrd_sections').eq('is_external', false).order('name').order('id').range(from, to)),
      fetchAllPaged((from, to) => admin.from('mcp_usage').select('employee_id, created_at').order('id').range(from, to)),
      admin.from('mcp_settings').select('enabled').eq('id', 1).maybeSingle(),
      fetchAllPaged((from, to) => admin.from('mcp_usage').select('employee_id, subject_id, tool, ok, created_at').not('subject_id', 'is', null)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to)).catch(() => []),
    ]);
    if (sw.error && !tableMissing(sw.error)) throw new Error('saklar');
    const nameOf = new Map(people.map((p) => [p.id, p.name]));
    const use = new Map<string, { calls: number; last: string }>();
    for (const u of usage) use.set(u.employee_id, { calls: (use.get(u.employee_id)?.calls ?? 0) + 1, last: u.created_at });
    const pick = new Map(access.map((a) => [a.employee_id, a]));
    const pilot = mcpPilot();
    return {
      ready: true,
      pilot: pilot === 'all' ? null : pilot.map((code) => people.find((p) => p.emp_code?.toUpperCase() === code)?.name ?? code),
      switchOn: sw.error ? null : sw.data?.enabled !== false,
      opened: opened.map((u) => ({
        at: u.created_at, by: nameOf.get(u.employee_id) ?? '—', tool: u.tool, subject: nameOf.get(u.subject_id ?? '') ?? '—', ok: u.ok,
      })),
      // Semua pegawai aktif boleh (tanpa diberi akses), jadi semuanya tampil; yang paling baru memakai lebih dulu.
      rows: people.filter((p) => p.is_active).map((p) => ({
        id: p.id, name: p.name, dept: p.dept ?? '—', role: roleLabel(p), canWrite: pick.get(p.id)?.can_write === true,
        blocked: !!pick.get(p.id)?.blocked_at, reach: reachLabel(p),
        lastUsed: use.get(p.id)?.last ?? null, calls: use.get(p.id)?.calls ?? 0,
      })).sort((a, b) => (b.lastUsed ?? '').localeCompare(a.lastUsed ?? '') || a.name.localeCompare(b.name)),
    };
  } catch {
    return { ready: false, rows: [], switchOn: null, opened: [], pilot: null };
  }
}

/** Peran untuk filter daftar koneksi Claude (posisi; koordinator & izin HRD adalah izin di atas peran Pegawai). */
function roleLabel(p: { role: string; is_coordinator: boolean | null; is_hrd_admin: boolean | null }): string {
  if (p.role === 'direksi') return 'Direksi';
  if (p.role === 'hrd') return 'HRD';
  if (p.role === 'manager') return 'Manager';
  if (p.role === 'spv') return 'Supervisor';
  if (p.is_coordinator) return 'Koordinator';
  return p.is_hrd_admin ? 'Pegawai berizin HRD' : 'Pegawai';
}

/** Data siapa yang terbuka lewat Claude, dari hak akses orangnya saat ini. */
function reachLabel(p: Parameters<typeof reachOf>[0] & { is_active: boolean }): string {
  if (!p.is_active) return 'Nonaktif, tertutup';
  const { team, hrd } = reachOf(p);
  return ['Diri', team === 'direksi' ? 'Yang ditangani + Perusahaan' : team && 'Tim', hrd.length > 0 && 'HRD'].filter(Boolean).join(' + ');
}

function Header() {
  return (
    <div className="max-w-3xl">
      <PageTitle title="Manajemen Akses">
        Berikan akses halaman tertentu kepada Manager, Supervisor, Koordinator, Direksi, atau pegawai, dengan
        <span className="font-semibold text-ink"> lingkup data</span>: seluruh pegawai, divisinya saja,
        atau selain divisinya. Akses bawaan peran tidak berubah.
      </PageTitle>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7`}>{children}</main>;
}
