import { redirect } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { isAppAdmin } from '@/lib/auth/roles';
import { reachOf } from '@/lib/mcp/access';
import { mcpEnabled } from '@/lib/mcp/config';
import { tableMissing } from '@/lib/report-folder';
import { fetchAllPaged } from '@/lib/supabase/paginate';
import { CARD, Note, PageTitle } from '@/components/infarm-ui';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { ClaudeAccess, type ClaudeAccessData } from './claude-access';

/**
 * Pengaturan Aplikasi — HANYA Admin Aplikasi (0078): saklar fitur yang bukan pekerjaan HRD. Saklar fitur baru ditaruh di sini,
 * bukan di menu HRD. Aksinya memeriksa `isAppAdmin` sendiri (claude-actions.ts).
 */
export default async function AdminAplikasiPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isAppAdmin(me)) {
    return <Shell><div className={CARD}><p className="text-[13px] text-ink-soft">Halaman ini hanya untuk Admin Aplikasi.</p></div></Shell>;
  }
  return (
    <Shell>
      <div className="mb-4 max-w-3xl">
        <PageTitle title="Pengaturan Aplikasi">
          Menyalakan, mematikan, dan membatasi fitur aplikasi. Setiap perubahan tercatat di Log Aktivitas atas nama Admin Aplikasi.
        </PageTitle>
      </div>
      {mcpEnabled()
        ? <ClaudeAccess data={await loadClaudeAccess(createAdminClient())} />
        : <Note>Koneksi Claude tidak dipasang di website ini, jadi belum ada yang perlu diatur.</Note>}
    </Shell>
  );
}

/**
 * Pemakaian koneksi Claude per pegawai aktif (akses otomatis sejak 2026-12-29) + blokir (0076), saklar darurat &
 * pegawai yang dibuka (0071). Tabel 0068 belum ada / gagal baca → `ready: false`. Bagian 0071 belum ada → saklar `null`, daftar dibuka kosong.
 */
async function loadClaudeAccess(admin: ReturnType<typeof createAdminClient>): Promise<ClaudeAccessData> {
  try {
    const [access, people, usage, sw, opened] = await Promise.all([
      fetchAllPaged((from, to) => admin.from('mcp_access').select('*').order('employee_id').range(from, to)),
      fetchAllPaged((from, to) => admin.from('employees').select('id, name, dept, role, is_active, is_hrd_admin, is_coordinator, hrd_sections').eq('is_external', false).order('name').order('id').range(from, to)),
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
    return {
      ready: true,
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
    return { ready: false, rows: [], switchOn: null, opened: [] };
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

function Shell({ children }: { children: React.ReactNode }) {
  return <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7`}>{children}</main>;
}
