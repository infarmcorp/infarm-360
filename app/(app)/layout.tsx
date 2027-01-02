import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { canAdmin, isAppAdmin } from '@/lib/auth/roles';
import { getTodos } from '@/lib/todos/compute';
import { direksiReach, kpiHandled } from '@/lib/team-reach';
import { AppShell, type Role } from './app-shell';

/**
 * Shell aplikasi (route group `(app)`): sidebar persisten + konten yang berganti,
 * menggantikan pola "Beranda hub". URL tiap route tidak berubah (route group tak
 * memengaruhi path). Auth + profil + indikator periode aktif dimuat sekali di sini.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: emp } = await supabase
    .from('employees').select('emp_code, name, dept, role, is_hrd_admin, is_coordinator, is_external, hrd_sections').eq('id', user.id).maybeSingle();
  const role = (emp?.role ?? 'employee') as Role;
  const isAdmin = canAdmin(emp);
  const isCoordinator = !!emp?.is_coordinator;

  // Akses halaman ber-lingkup (RBAC, migrasi 0024) — untuk menyalakan menu grant di sidebar.
  // RLS page_grants_self_read hanya mengembalikan baris milik pengguna ini.
  const { data: grantRows } = await supabase.from('page_grants').select('section, scope').eq('employee_id', user.id);

  const { data: ap } = await supabase
    .from('periods').select('label, status, end_date, assessment_deadline').eq('status', 'active').limit(1).maybeSingle();

  // Indikator tenggat di sidebar = DEADLINE PENILAIAN 360° (sama dgn kotak "Deadline" & banner di
  // Daftar Penilaian). Belum diisi HRD → pakai tanggal akhir periode (perilaku lama).
  const periodDaysLeft = ap?.assessment_deadline
    ? daysUntilWib(ap.assessment_deadline)
    : ap?.end_date ? daysUntil(ap.end_date) : null;

  // Dual-mode (hanya relevan bila punya izin HRD/canAdmin). Token 'spv' = mode posisi-asli (base).
  // DEFAULT = base/posisi-asli (lebih aman; masuk Admin harus disengaja via toggle).
  const jar = await cookies();
  const hrdMode = jar.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  // Sidebar desktop ditutup? (cookie diset AppShell saat tombol ☰ ditekan) — dibaca di server agar tak berkedip.
  // Administrator Sistem (0078) tak punya posisi pegawai → selalu Mode Admin; cookie dipasang di route itu.
  if (isAppAdmin(emp) && hrdMode !== 'admin') redirect('/auth/mode-admin');
  const sidebarCollapsed = jar.get('sidebar_collapsed')?.value === '1';

  // Direksi: menu Input KPI hanya selama ada pegawai tanpa koordinator/SPV/manager. Gagal baca → menu tak tampil.
  const direksiKpi = role === 'direksi' && (await direksiReach().then(kpiHandled).catch(() => [])).some((p) => p.isActive);

  // Tugas & Notifikasi (diturunkan dari data; best-effort, tak memblokir render).
  const todos = await getTodos(supabase, user.id, role, hrdMode);

  return (
    <AppShell
      role={role}
      canAdmin={isAdmin}
      isCoordinator={isCoordinator}
      hrdSections={emp?.hrd_sections ?? null}
      pageGrants={grantRows ?? []}
      isExternal={!!emp?.is_external}
      direksiKpi={direksiKpi}
      hrdMode={hrdMode}
      name={emp?.name ?? user.email ?? 'Pengguna'}
      dept={emp?.dept ?? '—'}
      empCode={emp?.emp_code ?? '—'}
      periodLabel={ap?.label ?? null}
      periodActive={ap?.status === 'active'}
      periodDaysLeft={periodDaysLeft}
      todos={todos}
      initialCollapsed={sidebarCollapsed}
    >
      {children}
    </AppShell>
  );
}

/** Selisih hari kalender WIB (UTC+7) dari hari ini ke tanggal deadline (ISO). >0 sisa, 0 hari ini, <0 lewat. */
function daysUntilWib(iso: string): number {
  const WIB = 7 * 3600 * 1000;
  const dayOf = (ms: number) => { const d = new Date(ms + WIB); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  return Math.round((dayOf(Date.parse(iso)) - dayOf(Date.now())) / 86400000);
}

/** Selisih hari (tanggal, UTC) dari hari ini ke end_date. >0 sisa, 0 hari ini, <0 lewat. */
function daysUntil(endDate: string): number {
  const end = new Date(endDate + 'T00:00:00Z').getTime();
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((end - today) / 86400000);
}
