import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { Sprout, Users } from 'lucide-react';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { CARD, CardTitle, Note, PageTitle, TABLE_HEAD } from '@/components/infarm-ui';
import { TabBar, Tab, TabPanel } from '@/components/tab-nav';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { StatusChip } from '@/components/status-chip';
import { colPercents } from '@/lib/table-cols';
import {
  canActAsSupervisor, ownerCanEdit, ownerCanWithdraw, inAdminView, planStatusLabel, planTitle, PLAN_STATUS_TONE, SUPERVISOR_KIND_LABEL,
  type HrdMode, type PlanItem, type PlanActor,
} from '@/lib/dev-plan';
import { finalizedPeriods, loadPlan, loadSupervisorResolver, loadPlanPeople } from '@/lib/dev-plan-server';
import { PlanCommentsView, PlanHeader, PlanItemsView, PlanSignatures, RevisionNotice } from './plan-view';
import { PlanEditor } from './plan-editor';
import { PlanProposalCard } from './plan-proposal';
import { loadPlanProposal } from '@/lib/plan-proposals';
import { mcpEnabled } from '@/lib/mcp/config';
import { PeriodPicker } from './period-picker';
import { WithdrawButton } from './withdraw-button';
import { SessionsSection } from './sessions-section';
import { sessionsPanelData } from './sessions-data';

type SB = Awaited<ReturnType<typeof createClient>>;

/**
 * Rencana Pengembangan (migrasi 0055, Tahap 1). Dua tab (`?tab=saya|tim`):
 *   Rencana Saya — isi rencana per periode LAPORAN Final (laporan Q3 → Rencana Q4), kirim ke atasan, lihat komentar
 *                  & persetujuan.
 *   Tim Saya     — rencana anggota yang Anda bimbing (Koordinator/SPV/HRD Mode SPV/Direksi) atau hanya Anda lihat
 *                  (SPV dari pegawai berkoordinator). Tab tampil bila ada anggota.
 * Semua baca via service_role SETELAH cek pemilik/atasan (lib/dev-plan.ts); tulis lewat ./actions.ts.
 * Tampilan: Design System Infarm (CLAUDE.md §8).
 */
export default async function PengembanganPage({ searchParams }: { searchParams: Promise<{ tab?: string; period?: string }> }) {
  const { tab: tabParam, period: periodParam } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees')
    .select('role, is_hrd_admin, is_coordinator, hrd_sections, name').eq('id', user.id).maybeSingle();
  const jar = await cookies();
  const mode: HrdMode = jar.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  const actor = { id: user.id, ...(me ?? {}) };
  // Pemisahan mode: halaman ini milik mode posisi asli. Di Mode Admin HRD memakai Pantauan.
  if (inAdminView(actor, mode)) redirect('/admin/pengembangan');
  const admin = createAdminClient() as unknown as SB;

  const probe = await loadPlan(admin, user.id, '00000000-0000-0000-0000-000000000000');
  if (probe.missing) {
    return <Shell><div className={CARD}><p className="text-[13px] text-ink-soft">Fitur Rencana Pengembangan belum aktif.</p></div></Shell>;
  }

  const [people, resolve] = await Promise.all([loadPlanPeople(admin), loadSupervisorResolver(admin)]);
  const team = people
    .filter((p) => p.id !== user.id && p.is_active) // anggota yang sudah keluar: dilihat HRD lewat Pantauan saja
    .map((p) => {
      const info = resolve(p);
      const act = canActAsSupervisor(info, actor, p.id, mode) && info.kind !== 'hrd'; // fallback HRD → halaman pantauan
      return { ...p, info, act, view: info.viewerIds.includes(user.id) };
    })
    .filter((p) => p.act || p.view);
  const tab = tabParam === 'tim' && team.length ? 'tim' : 'saya';

  return (
    <Shell>
      <TabBar>
        <Tab href="/pengembangan?tab=saya" active={tab === 'saya'} icon={Sprout}>Rencana Saya</Tab>
        {team.length > 0 && <Tab href="/pengembangan?tab=tim" active={tab === 'tim'} icon={Users}>Tim Saya</Tab>}
      </TabBar>
      <TabPanel>
        {tab === 'saya'
          ? await MyPlan({ admin, userId: user.id, role: me?.role ?? null, name: me?.name ?? '', periodParam, resolve, people, actor, mode })
          : await TeamPlans({ admin, team, periodParam })}
      </TabPanel>
    </Shell>
  );
}

async function MyPlan({ admin, userId, role, name, periodParam, resolve, people, actor, mode }: {
  admin: SB; userId: string; role: string | null; name: string; periodParam?: string; actor: PlanActor; mode: HrdMode;
  resolve: Awaited<ReturnType<typeof loadSupervisorResolver>>; people: Awaited<ReturnType<typeof loadPlanPeople>>;
}) {
  const periods = await finalizedPeriods(admin, userId);
  if (!periods.length) {
    return (
      <div className={CARD}>
        <p className="text-[13px] text-ink-soft">Rencana Pengembangan bisa diisi setelah laporan Anda <strong className="text-ink">Final</strong>. Belum ada laporan Final.</p>
      </div>
    );
  }
  const sel = periods.find((p) => p.id === periodParam) ?? periods[0];
  const { plan, items } = await loadPlan(admin, userId, sel.id);
  const closed = !!sel.dev_plan_closed_at;
  const status = plan?.status ?? null;
  const editable = !closed && ownerCanEdit(status, role);
  const info = resolve({ id: userId, role });
  const sessionsPanel = await sessionsPanelData(admin, { plan, items, ownerId: userId, ownerRole: role, info, actor, mode, closed });
  const nameById = new Map(people.map((p) => [p.id, p.name]));
  const supLabel = info.kind === 'none' ? null
    : info.ids.length ? `${info.ids.map((id) => nameById.get(id) ?? '—').join(', ')} (${SUPERVISOR_KIND_LABEL[info.kind]})`
    : SUPERVISOR_KIND_LABEL[info.kind];
  const plainItems: PlanItem[] = items.map(({ area, target, actions, due_text, companion, success_indicator }) =>
    ({ area, target, actions, due_text, companion, success_indicator }));
  // Usulan dari Claude (0071) hanya ada bila koneksi Claude aktif. Gagal baca = kartu tidak tampil (rencananya tetap utuh).
  const proposal = mcpEnabled() ? await loadPlanProposal(admin, { employeeId: userId, periodId: sel.id }).catch(() => null) : null;

  return (
    <div className="space-y-4">
      <PeriodPicker periods={periods} selected={sel.id} base="/pengembangan?tab=saya" />
      <PlanHeader title={planTitle(sel.label)} sourceLabel={sel.label} status={status} ownerRole={role}
        due={sel.dev_plan_due} closed={closed} supervisorLabel={supLabel} />
      {role !== 'direksi' && (
        <Note>
          Isi setelah sesi 1-on-1 dengan atasan. Prioritas 1 mengacu pada &quot;Prioritas utama&quot; di bagian Perlu
          Dikembangkan pada laporan Anda. Setelah dikirim, atasan memberi komentar lalu HRD menyetujui.
        </Note>
      )}
      {plan && <RevisionNotice plan={plan} />}
      {plan && !closed && ownerCanWithdraw(status, role) && <WithdrawButton periodId={sel.id} />}
      {proposal && <PlanProposalCard periodId={sel.id} items={proposal.items} at={proposal.at} editable={editable} currentCount={items.length} />}
      {editable
        ? <PlanEditor key={items.map((i) => i.id).join(',')} periodId={sel.id} initialItems={plainItems} canSubmit={role !== 'direksi'} />
        : <PlanItemsView items={plainItems} />}
      {plan && <PlanCommentsView plan={plan} />}
      {plan && role !== 'direksi' && <PlanSignatures plan={plan} ownerName={name} />}
      {sessionsPanel && <SessionsSection {...sessionsPanel} />}
    </div>
  );
}

async function TeamPlans({ admin, team, periodParam }: {
  admin: SB; team: { id: string; name: string; dept: string | null; role: string | null; act: boolean }[]; periodParam?: string;
}) {
  const periods = await finalizedPeriods(admin);
  if (!periods.length) return <div className={CARD}><p className="text-[13px] text-ink-soft">Belum ada laporan Final.</p></div>;
  const sel = periods.find((p) => p.id === periodParam) ?? periods[0];
  const ids = team.map((t) => t.id);
  const [{ data: finals }, { data: plans }] = await Promise.all([
    admin.from('final_reports').select('employee_id').eq('period_id', sel.id).eq('status', 'finalized').in('employee_id', ids),
    admin.from('development_plans').select('employee_id, status').eq('source_period_id', sel.id).in('employee_id', ids),
  ]);
  const finalSet = new Set((finals ?? []).map((f) => f.employee_id));
  const statusBy = new Map((plans ?? []).map((p) => [p.employee_id, p.status]));
  const rows = team.filter((t) => finalSet.has(t.id)).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-4">
      <PeriodPicker periods={periods} selected={sel.id} base="/pengembangan?tab=tim" />
      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle icon={Users}>{planTitle(sel.label)} · dari laporan {sel.label}</CardTitle>
          <span className="text-xs text-ink-soft font-mono">{rows.length} pegawai</span>
        </div>
        <p className="text-xs text-ink-soft mt-1 mb-4">Hanya pegawai yang laporannya sudah Final.</p>
        {rows.length === 0 ? (
          <p className="text-[13px] text-ink-soft">Belum ada anggota dengan laporan Final di periode ini.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed table-1line text-left text-[13px] min-w-[640px]">
              <colgroup>{colPercents([220, 150, 150, 140, 90]).map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="py-2.5 px-3 rounded-l-lg">Pegawai</th><th className="py-2.5 px-3">Divisi</th><th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Peran Anda</th><th className="py-2.5 px-3 text-right rounded-r-lg">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((r) => {
                  const st = statusBy.get(r.id) ?? null;
                  return (
                    <tr key={r.id} className="hover:bg-infarm-surface/60">
                      <td className="py-2.5 px-3 font-semibold text-ink" title={r.name}>{r.name}</td>
                      <td className="py-2.5 px-3 text-ink-soft">{r.dept ?? '—'}</td>
                      <td className="py-2.5 px-3"><StatusChip tone={PLAN_STATUS_TONE[st ?? 'none']}>{planStatusLabel(st, r.role)}</StatusChip></td>
                      <td className="py-2.5 px-3 text-ink-soft">{r.act ? 'Atasan' : 'Hanya melihat'}</td>
                      <td className="py-2.5 px-3 text-right">
                        <Link href={`/pengembangan/${r.id}?period=${sel.id}`} className="text-xs font-bold text-brand-ink hover:underline">Buka</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7`}>
      <PageTitle title="Rencana Pengembangan">Rencana pengembangan individu setelah laporan Final, disepakati bersama atasan dan HRD.</PageTitle>
      {children}
    </main>
  );
}
