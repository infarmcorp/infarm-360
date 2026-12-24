import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { CircleCheck, Flag, Hourglass, Inbox } from 'lucide-react';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { CARD, Note, PageTitle, StatCard, pillCls } from '@/components/infarm-ui';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { loadViolationCategories, sortViolations, violationCategoryLabel, OTHER_CATEGORY_LABEL } from '@/lib/outside-notes';
import { loadVisibleViolations, violationPageAllowed, type ViolationHandler } from '@/lib/violation-access';
import { ViolationBoard, type BoardPerson } from './violation-board';

const KIND_LABEL: Record<ViolationHandler['kind'], string> = { coordinator: 'Koordinator', spv: 'SPV', direksi: 'Direksi' };

/**
 * LAPORAN PELANGGARAN — halaman atasan (koordinator / SPV / HRD Mode SPV: laporan tentang timnya) dan Direksi (semua
 * laporan + sudah ditangani atau belum). HRD Mode Admin tidak punya akses (pemilik 2026-12-24). Siapa melihat dan
 * menindaklanjuti apa = lib/violation-access.ts; laporan di luar haknya dibuang di server.
 * Anonim: tanpa pelapor & waktu kirim. Urutan = tanggal kejadian terbaru, lalu abjad isi (`sortViolations`).
 */
export default async function LaporanPelanggaranPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, is_coordinator').eq('id', user.id).maybeSingle();
  const hrdMode = (await cookies()).get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  if (!me || !violationPageAllowed(me, hrdMode)) {
    return <Shell><p className="text-[13px] text-ink-soft">Halaman ini untuk Koordinator, SPV, dan Direksi. Laporan ditangani atasan langsung pegawai yang dilaporkan.</p></Shell>;
  }
  const isDireksi = me.role === 'direksi';

  const admin = createAdminClient();
  const db = admin as unknown as Parameters<typeof loadVisibleViolations>[0];
  const { period: periodParam } = await searchParams;
  const { data: periodRows } = await admin.from('periods').select('id, label, status, start_date').order('start_date', { ascending: false });
  const periods = periodRows ?? [];
  const sel = periods.find((p) => p.id === periodParam) ?? periods.find((p) => p.status === 'active') ?? periods[0];
  if (!sel) return <Shell><p className="text-[13px] text-ink-soft">Belum ada periode.</p></Shell>;

  const [{ reports: all, people: empById }, { data: aspects }, baseCategories] = await Promise.all([
    loadVisibleViolations(db, { ...me, id: user.id }),
    admin.from('culture_aspects').select('id, name, order_idx').eq('period_id', sel.id).order('order_idx'),
    loadViolationCategories(db),
  ]);
  // Laporan belum selesai di tiap periode, agar yang tertinggal di periode lama tidak terlewat.
  const openByPeriod = new Map<string, number>();
  all.filter((r) => r.status !== 'done').forEach((r) => openByPeriod.set(r.period_id, (openByPeriod.get(r.period_id) ?? 0) + 1));
  const reports = sortViolations(all.filter((r) => r.period_id === sel.id));
  const aspectName = new Map((aspects ?? []).map((a) => [a.id, a.name]));
  const handlerLabel = (h: ViolationHandler) =>
    h.ids.length ? `${h.ids.map((id) => empById.get(id)?.name ?? '—').join(', ')} (${KIND_LABEL[h.kind]})` : KIND_LABEL[h.kind];

  const byTarget = new Map<string, BoardPerson>();
  for (const r of reports) {
    const e = empById.get(r.target_id);
    let p = byTarget.get(r.target_id);
    if (!p) {
      p = { id: r.target_id, name: e?.name ?? '—', dept: e?.dept ?? '—', isActive: e?.is_active ?? true, reports: [] };
      byTarget.set(r.target_id, p);
    }
    p.reports.push({
      id: r.id,
      status: r.status,
      response: r.hrd_response,
      respondedAt: r.responded_at,
      date: r.incident_date,
      category: violationCategoryLabel(r, aspectName),
      isOther: r.is_other,
      body: r.body,
      note: r.note,
      handler: handlerLabel(r.handler),
      canEdit: r.access === 'handle',
    });
  }
  const people = [...byTarget.values()];
  // Filter kategori: nama aspek baku + kategori yang muncul di laporan periode ini (laporan lama / nama lama), lalu Lainnya.
  const categories = [...new Set([
    ...baseCategories,
    ...(aspects ?? []).map((a) => a.name),
    ...people.flatMap((p) => p.reports.filter((r) => !r.isOther).map((r) => r.category)),
  ])].filter((c) => c !== '—' && c !== OTHER_CATEGORY_LABEL).concat(OTHER_CATEGORY_LABEL);
  const count = (s: (typeof reports)[number]['status']) => String(reports.filter((r) => r.status === s).length);

  return (
    <Shell>
      <PageTitle title={isDireksi ? 'Laporan Pelanggaran' : 'Laporan Pelanggaran Tim'}>
        {isDireksi
          ? 'Semua laporan pegawai tentang rekan kerja dan tindak lanjut atasannya.'
          : 'Laporan pegawai tentang anggota tim Anda.'}
        {' '}Pelapor tidak ditampilkan dan waktu kirim tidak disimpan.
      </PageTitle>

      <div className="space-y-4">
        {periods.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-ink-soft mr-1">Periode:</span>
            {periods.map((p) => (
              <Link key={p.id} prefetch={false} href={`/admin/pelanggaran?period=${p.id}`} className={`${pillCls(p.id === sel.id)} shrink-0`}>
                {p.label}{openByPeriod.get(p.id) ? ` · ${openByPeriod.get(p.id)} belum selesai` : ''}
              </Link>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard item={{ icon: Flag, tone: 'brand', value: String(reports.length), label: 'Total laporan' }} />
          <StatCard item={{ icon: Inbox, tone: 'danger', value: count('received'), label: 'Belum ditangani' }} />
          <StatCard item={{ icon: Hourglass, tone: 'warn', value: count('in_progress'), label: 'Sedang ditindaklanjuti' }} />
          <StatCard item={{ icon: CircleCheck, tone: 'neutral', value: count('done'), label: 'Selesai' }} />
        </div>

        {people.length === 0 ? (
          <div className={CARD}><p className="text-[13px] text-ink-soft">Belum ada laporan di {sel.label}.</p></div>
        ) : (
          <ViolationBoard people={people} categories={categories} />
        )}

        <Note>
          Laporan tidak memengaruhi skor. Status dan tanggapan dibaca pelapor di menu Laporkan Pelanggaran → Laporan Saya;
          tulis seperlunya karena pelapor bisa menunjukkannya ke orang lain.
          {isDireksi
            ? ' Laporan tentang SPV, pegawai tanpa atasan aktif, dan laporan yang masuk sebelum perubahan alur ditindaklanjuti Direksi.'
            : ' Jaga kerahasiaan isi laporan dan jangan mencari tahu siapa pelapornya. Direksi melihat semua laporan beserta statusnya.'}
        </Note>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7`}>{children}</main>;
}
