import { cookies } from 'next/headers';
import { PencilLine, History, LayoutList, type LucideIcon } from 'lucide-react';
import { redirect } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { belowManager, canAdmin, canCoordinate, grantedAccess, employeeInScopes } from '@/lib/auth/roles';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { CARD, CardTitle, PageTitle } from '@/components/infarm-ui';
import { TabBar, Tab, TabPanel } from '@/components/tab-nav';
import { deptOrIds, loadManagedOrphans } from '@/lib/orphan-team';
import { direksiReach, kpiHandled, managerReach } from '@/lib/team-reach';
import { KpiForm } from './kpi-form';
import { RekapView } from './rekap-view';
import { RiwayatView } from './riwayat-view';
import { DeptSelect } from './dept-select';

/**
 * Kinerja Tim / Monitoring KPI (SPV/HRD/Direksi). Tab via ?tab=input|riwayat|rekap.
 *  - Input KPI: aktivitas SUPERVISI → hanya SPV atau HRD dalam mode SPV.
 *  - Riwayat & Audit: SPV (tim) / HRD (semua, monitoring).
 *  - Rekapitulasi Kuartal: + Direksi (read-only).
 * RLS membatasi data ke lingkup peran.
 */
export default async function KpiPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; period?: string; view?: string; auditPage?: string; auditQ?: string; dept?: string }>;
}) {
  const { tab: tabParam, period, view: viewParam, auditPage: auditPageParam, auditQ: auditQParam, dept: deptParam } = await searchParams;
  // Monitoring: tab Rekap|Riwayat (default rekap) → HANYA tab aktif yang query (hemat egress:
  // audit kpi_audit yang append-only tak ditarik saat landing). Paginasi/pencarian audit di server.
  const view = viewParam === 'riwayat' ? 'riwayat' : 'rekap';
  const auditPage = Math.max(0, Number(auditPageParam) || 0);
  const auditQ = auditQParam ?? '';
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, is_coordinator, dept').eq('id', user.id).maybeSingle();
  const role = me?.role ?? 'employee';
  const admin = canAdmin(me);
  // Koordinator "murni" (grant is_coordinator, bukan SPV/HRD): input KPI HANYA pegawai naungannya.
  const isCoord = canCoordinate(me) && role === 'employee';
  const jar = await cookies();
  // Cookie absen = base/SPV (konsisten dgn layout.tsx & app/page.tsx; login mereset ke base).
  const hrdMode = jar.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';

  // Input KPI: SPV / HRD-posisi mode-SPV (supervisi tim/divisi) + KOORDINATOR (tim naungannya).
  // Monitoring & Audit KPI (baca semua) untuk pemegang izin HRD (admin) / SPV (tim).
  // Direksi hanya Input KPI, dan hanya selama ada pegawai tanpa atasan (lib/team-reach.ts). `?view=` = jalur grant.
  const direksiInput = role === 'direksi' && !viewParam && kpiHandled(await direksiReach()).length > 0;
  // Manager: KPI dirinya + staf tanpa SPV/koordinator; Riwayat & Rekap = semua pegawai di bawahnya (service_role berlingkup).
  const isManager = role === 'manager' && !(admin && hrdMode === 'admin');
  const canInput = role === 'spv' || isManager || (role === 'hrd' && hrdMode === 'spv') || isCoord || direksiInput;
  const inputOnly = isCoord || direksiInput;
  const canAudit = role === 'spv' || admin;
  const canView = canAudit;
  if (!canView && !canInput) {
    // Jalur GRANT (Manajemen Akses): non-HRD/non-SPV yang DIBERI akses "Monitoring & Audit KPI"
    // berlingkup. Data disaring server (service_role) ke pegawai dalam lingkup grant — pemegang
    // grant diblokir RLS, jadi paparan ini murni app-level & LIHAT-SAJA (tanpa Input KPI).
    const { data: grants } = await supabase.from('page_grants').select('section, scope, scopes, can_edit').eq('employee_id', user.id);
    const kpiGrant = grantedAccess(grants ?? [], 'kpi');
    if (!kpiGrant) {
      return <Shell><p className="text-[13px] text-ink-soft">Halaman ini untuk Supervisor / HRD / Koordinator.</p></Shell>;
    }

    // Saring pegawai per-lingkup (mirror pola halaman grant lain: ambil semua → filter di JS).
    const svc = createAdminClient();
    const ownDept = me?.dept ?? '';
    let teamIds: Set<string> | null = null;
    if (kpiGrant.scopes.includes('coordinator_team')) {
      const { data: team } = await svc.from('coordinator_team_members').select('employee_id').eq('coordinator_id', user.id);
      teamIds = new Set((team ?? []).map((r) => r.employee_id));
    }
    const { data: allEmps } = await svc.from('employees').select('id, dept').neq('role', 'direksi').eq('is_external', false);
    const scopedEmps = (allEmps ?? [])
      .filter((e) => employeeInScopes(kpiGrant.scopes, ownDept, user.id, e, teamIds));
    const scopedIds = scopedEmps.map((e) => e.id);
    // Filter Divisi: pilihan HANYA divisi dalam lingkup grant; ?dept= di luar pilihan diabaikan
    // (fallback "Seluruh Divisi"), dan view tetap menyaring di dalam scopedIds → tak tembus lingkup.
    const deptOptions = uniqueDepts(scopedEmps);
    const dept = resolveDeptParam(deptParam, deptOptions);
    const deptFilter = deptOptions.length > 1 ? <DeptSelect depts={deptOptions} current={dept} /> : null;

    return (
      <Shell>
        <PageTitle title="Monitoring & Audit KPI">
          Rekapitulasi kuartal &amp; jejak audit perubahan KPI dalam lingkup akses Anda (hanya lihat).
        </PageTitle>
        <MonitoringTabs view={view} period={period} dept={dept} />
        <TabPanel>
          {view === 'riwayat' ? (
            <Panel title="Riwayat & Audit Perubahan KPI" icon={History} action={deptFilter}>
              <RiwayatView role={role} userId={user.id} scopedIds={scopedIds} page={auditPage} query={auditQ} dept={dept} />
            </Panel>
          ) : (
            <Panel title="Rekapitulasi Kuartal" icon={LayoutList} action={deptFilter}>
              <RekapView role={role} userId={user.id} periodParam={period} scopedIds={scopedIds} dept={dept} />
            </Panel>
          )}
        </TabPanel>
      </Shell>
    );
  }

  // Mode INPUT (SPV / HRD-SPV): berfitur tab. Mode MONITORING (HRD admin):
  // satu halaman — Rekapitulasi + Riwayat & Audit berdampingan (ala legacy), tanpa tab.
  if (!canInput) {
    // Filter Divisi: pilihan = divisi seluruh pegawai internal non-Direksi (lingkup Monitoring HRD).
    const { data: deptRows } = await supabase.from('employees').select('dept').neq('role', 'direksi').eq('is_external', false);
    const deptOptions = uniqueDepts(deptRows ?? []);
    const dept = resolveDeptParam(deptParam, deptOptions);
    const deptFilter = deptOptions.length > 1 ? <DeptSelect depts={deptOptions} current={dept} /> : null;
    return (
      <Shell>
        <PageTitle title="Monitoring & Audit KPI">
          Rekapitulasi kuartal &amp; jejak audit perubahan KPI seluruh pegawai.
        </PageTitle>
        <MonitoringTabs view={view} period={period} dept={dept} />
        <TabPanel>
          {view === 'riwayat' ? (
            <Panel title="Riwayat & Audit Perubahan KPI" icon={History} action={deptFilter}>
              <RiwayatView role={role} canAdmin={admin} userId={user.id} page={auditPage} query={auditQ} dept={dept} />
            </Panel>
          ) : (
            <Panel title="Rekapitulasi Kuartal" icon={LayoutList} action={deptFilter}>
              <RekapView role={role} userId={user.id} periodParam={period} dept={dept} />
            </Panel>
          )}
        </TabPanel>
      </Shell>
    );
  }

  // Mode input (tab). Koordinator "murni" dibatasi ke tab Input saja (tanpa Riwayat/Rekap —
  // yang butuh scoping baca tim; lihat keputusan "Input saja"). Tab dipaksa 'input' untuknya.
  const allowed = new Set<string>(['input', 'riwayat', 'rekap']);
  const requested = tabParam && allowed.has(tabParam) ? tabParam : null;
  const tab = inputOnly ? 'input' : (requested ?? 'input');

  // Section (kartu) hanya untuk tampilan TABEL BESAR (Riwayat & Rekap). Input KPI mengatur section-nya
  // sendiri di KpiForm — toolbar filter tanpa kartu, tabel input yang dibungkus kartu.
  const reach = isManager && tab !== 'input' ? await managerReach(user.id) : null;
  const scopedIds = reach ? [user.id, ...reach.handle.map((p) => p.id), ...reach.view.map((p) => p.id)] : null;
  const content = tab === 'input' ? (
    <InputTab supabase={supabase} userId={user.id} role={role} isCoord={isCoord} />
  ) : tab === 'riwayat' ? (
    <Panel title="Riwayat & Audit Perubahan KPI" icon={History}>
      <RiwayatView role={role} canAdmin={admin} userId={user.id} hrdMode={hrdMode} scopedIds={scopedIds} page={auditPage} query={auditQ} />
    </Panel>
  ) : (
    <Panel title="Rekapitulasi Kuartal" icon={LayoutList}>
      <RekapView role={role} userId={user.id} periodParam={period} hrdMode={hrdMode} scopedIds={scopedIds} />
    </Panel>
  );

  return (
    <Shell>
      <PageTitle title={inputOnly ? 'Input KPI' : 'Kinerja Tim'}>
        {direksiInput
          ? 'Input KPI bulanan untuk pegawai yang tidak punya koordinator, supervisor, atau manager.'
          : isCoord
          ? 'Input KPI bulanan untuk pegawai yang Anda koordinasikan.'
          : isManager
          ? 'KPI Anda sendiri dan staf yang langsung di bawah Anda. KPI tim supervisor diisi supervisornya; hasilnya terlihat di Rekapitulasi.'
          : 'Input KPI bulanan, riwayat audit, dan rekapitulasi per kuartal anggota tim.'}
      </PageTitle>

      {/* Sub-tab disembunyikan untuk koordinator (hanya Input KPI) → isi langsung di kanvas. */}
      {inputOnly ? <div className="mt-5">{content}</div> : (
        <>
          <TabBar>
            <Tab href="/kpi?tab=input" active={tab === 'input'} icon={PencilLine}>Input KPI</Tab>
            <Tab href="/kpi?tab=riwayat" active={tab === 'riwayat'} icon={History}>Riwayat &amp; Audit</Tab>
            <Tab href="/kpi?tab=rekap" active={tab === 'rekap'} icon={LayoutList}>Rekapitulasi Kuartal</Tab>
          </TabBar>
          <TabPanel>{content}</TabPanel>
        </>
      )}
    </Shell>
  );
}

/** Divisi unik (terurut) dari daftar pegawai — sumber pilihan filter Divisi. */
function uniqueDepts(rows: { dept: string | null }[]): string[] {
  return [...new Set(rows.map((r) => r.dept).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b));
}

/** ?dept= hanya sah bila ada di pilihan (lingkup penonton); selain itu = Seluruh Divisi (null). */
function resolveDeptParam(param: string | undefined, options: string[]): string | null {
  return param && options.includes(param) ? param : null;
}

/** Tab Monitoring: Rekap | Riwayat & Audit. Hanya tab aktif yang query (hemat egress). Filter Divisi ikut terbawa. */
function MonitoringTabs({ view, period, dept }: { view: 'rekap' | 'riwayat'; period?: string; dept?: string | null }) {
  const suffix = (period ? `&period=${encodeURIComponent(period)}` : '') + (dept ? `&dept=${encodeURIComponent(dept)}` : '');
  return (
    <TabBar>
      <Tab href={`/kpi?view=rekap${suffix}`} active={view === 'rekap'} icon={LayoutList}>Rekapitulasi Kuartal</Tab>
      <Tab href={`/kpi?view=riwayat${suffix}`} active={view === 'riwayat'} icon={History}>Riwayat &amp; Audit</Tab>
    </TabBar>
  );
}

/** Kartu standar Design System Infarm: judul berikon (+ filter di kanan atas) + isi (tabel berpager → tanpa scroll internal). */
function Panel({ title, icon, action, children }: { title: string; icon: LucideIcon; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={CARD}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <CardTitle icon={icon}>{title}</CardTitle>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * Tab Input KPI. Lingkup pegawai per pelaku:
 *  - SPV       → anggota tim (RLS is_my_member) + dirinya, KECUALI pegawai berkoordinator
 *    (itu diinput koordinatornya) — dikeluarkan dari daftar (paritas dgn alur ACC).
 *  - HRD mode-SPV → pegawai DIVISINYA, juga KECUALI pegawai berkoordinator (paritas UX).
 *    HRD mode-SPV & Direksi → + anak buah SPV yang keluar (lib/orphan-team.ts).
 *  - Manager → dirinya + pegawai tanpa SPV/koordinator; Direksi → + pegawai tanpa atasan (lib/team-reach.ts).
 *  - Koordinator → HANYA pegawai di coordinator_team_members-nya. Koordinator = pegawai biasa
 *    di RLS → baca lewat service_role (RLS blokir baca KPI/tim); tulis lewat cabang koordinator
 *    di saveKpiScores (juga service_role, berlingkup).
 */
type EmpRow = { id: string; emp_code: string; name: string; dept: string; role: string; is_active: boolean; left_on: string | null };
const EMP_COLS = 'id, emp_code, name, dept, role, is_active, left_on';

/**
 * PEGAWAI NONAKTIF di Input KPI (kebijakan 2026-09-10): dibatasi TANGGAL KELUAR, bukan
 * disembunyikan total. Yang resign di tengah kuartal tetap perlu dinilai untuk bulan-bulan
 * yang benar-benar ia kerjakan — menyembunyikannya memaksa HRD mengaktifkan ulang akun hanya
 * untuk mengisi KPI Juli. Penyaringan per-bulan (ym ≤ bulan `left_on`) ada di KpiForm; di sini
 * hanya dibuang yang tak bisa diinput bulan APA PUN:
 *   - nonaktif TANPA `left_on` (deaktivasi lama, sebelum tanggal keluar distempel) → tak ada
 *     acuan batas, jadi tak bisa dipastikan bulan mana yang sah.
 * Deaktivasi sengaja TIDAK mengeluarkan orang dari spv_team_members (reversibel), jadi tanpa
 * saringan ini mereka terus muncul di daftar SPV selamanya.
 */
function inputable(rows: EmpRow[] | null): EmpRow[] {
  return (rows ?? []).filter((e) => e.is_active || !!e.left_on);
}

async function InputTab({
  supabase, userId, role, isCoord,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>; userId: string; role: string; isCoord: boolean;
}) {
  // Koordinator = pegawai biasa di RLS → seluruh baca lewat service_role. SPV/HRD tetap RLS.
  const svc = createAdminClient();
  const readClient = isCoord || role === 'manager' ? svc : supabase;

  // Buang pegawai yang PUNYA koordinator dari daftar (dipakai jalur SPV & HRD mode-SPV).
  // coordinator_team_members tak terbaca SPV via RLS → lookup via service_role.
  const excludeCoordinated = async (list: EmpRow[]) => {
    if (list.length === 0) return list;
    const { data: ct } = await svc.from('coordinator_team_members')
      .select('employee_id').in('employee_id', list.map((e) => e.id));
    const coordinated = new Set((ct ?? []).map((r) => r.employee_id));
    return list.filter((e) => !coordinated.has(e.id));
  };

  // Dua rantai independen — lingkup pegawai vs periode/bulan aktif → jalankan paralel.
  const scopeEmps = async (): Promise<EmpRow[]> => {
    if (isCoord) {
      const { data: team } = await svc.from('coordinator_team_members').select('employee_id').eq('coordinator_id', userId);
      const ids = (team ?? []).map((r) => r.employee_id);
      if (!ids.length) return [];
      const { data } = await svc.from('employees').select(EMP_COLS)
        .in('id', ids).eq('is_external', false);
      return inputable(data);
    }
    if (role === 'direksi' || role === 'manager') {
      const handled = kpiHandled(role === 'manager' ? await managerReach(userId) : await direksiReach()).map((p) => p.id);
      const ids = role === 'manager' ? [userId, ...handled] : handled;
      if (!ids.length) return [];
      const { data } = await svc.from('employees').select(EMP_COLS).in('id', ids);
      return inputable(data);
    }
    if (role === 'hrd') {
      const orphanIds = (await loadManagedOrphans()).map((o) => o.id);
      const { data: me } = await supabase.from('employees').select('dept').eq('id', userId).maybeSingle();
      const { data } = await supabase
        .from('employees').select(EMP_COLS)
        .or(deptOrIds(me?.dept ?? '__none__', orphanIds)).neq('role', 'direksi').eq('is_external', false);
      return excludeCoordinated(belowManager(inputable(data)));
    }
    const { data: teamRows } = await supabase.from('spv_team_members').select('employee_id').eq('spv_id', userId);
    const memberIds = (teamRows ?? []).map((r) => r.employee_id);
    // SPV juga mencatat capaian KPI dirinya sendiri → selalu sertakan userId.
    const ids = [...new Set([userId, ...memberIds])];
    const { data } = await supabase.from('employees').select(EMP_COLS).in('id', ids);
    return excludeCoordinated(inputable(data));
  };
  const scopeMonths = async (): Promise<string[]> => {
    const { data: activePeriods } = await readClient.from('periods').select('id').eq('status', 'active');
    const periodIds = (activePeriods ?? []).map((p) => p.id);
    if (!periodIds.length) return [];
    const { data: monthRows } = await readClient.from('period_months').select('ym').in('period_id', periodIds).order('ym');
    return (monthRows ?? []).map((m) => m.ym);
  };
  const [emps, monthOptions] = await Promise.all([scopeEmps(), scopeMonths()]);
  // `leftOn` HANYA diisi untuk yang nonaktif — reaktivasi mengosongkan kolomnya, tapi jangan
  // bergantung pada itu: yang aktif selalu boleh diinput bulan apa pun dalam periode.
  const members = emps.map((e) => ({
    id: e.id, code: e.emp_code, name: e.name, dept: e.dept,
    leftOn: e.is_active ? null : e.left_on,
  }));

  if (members.length === 0) return <p className="text-[13px] text-ink-soft">Belum ada anggota tim yang ditugaskan kepada Anda.</p>;
  if (monthOptions.length === 0) return <p className="text-[13px] text-ink-soft">Tidak ada periode aktif. Hubungi HRD untuk mengaktifkan siklus.</p>;

  // Skor yang SUDAH ada (per pegawai+bulan dalam periode aktif) → dipakai pratinjau Excel
  // menandai baris yang "akan menimpa" input sebelumnya. Hanya petunjuk visual; revalidate
  // saat simpan menyegarkan map ini.
  const { data: scoreRows } = await readClient
    .from('kpi_scores').select('employee_id, ym, score')
    .in('employee_id', members.map((m) => m.id)).in('ym', monthOptions);
  const existing: Record<string, number> = {};
  for (const r of scoreRows ?? []) existing[`${r.employee_id}|${r.ym}`] = r.score;

  return <KpiForm members={members} months={monthOptions} existing={existing} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7`}>{children}</main>;
}
