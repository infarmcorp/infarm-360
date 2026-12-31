import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { isFullHrd } from '@/lib/auth/roles';
import { Note, PageTitle } from '@/components/infarm-ui';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { loadSummaryRules } from '@/lib/summary-rules';
import { RulesForm } from './rules-form';

/**
 * ATURAN PENULISAN RINGKASAN (migrasi 0077; pemilik 2026-12-30) — aturan yang dipakai Claude saat menyusun usulan
 * ringkasan laporan. Diatur HRD di sini, tidak ditanam di kode. Gerbang: HRD PENUH (isFullHrd, menu Administrasi) di Mode Admin
 * — pemilik 2026-12-31: tidak semua pemegang izin HRD boleh mengganti aturan.
 * Tidak masuk katalog grant.
 */
export default async function SummaryRulesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  const hrdMode = (await cookies()).get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';

  if (!(isFullHrd(me) && hrdMode === 'admin')) {
    return <Shell><PageTitle title="Aturan Penulisan Ringkasan" /><Note>Halaman ini hanya untuk HRD Admin dengan akses penuh, di Mode Admin.</Note></Shell>;
  }

  let load;
  try { load = await loadSummaryRules(createAdminClient()); }
  catch { return <Shell><PageTitle title="Aturan Penulisan Ringkasan" /><Note tone="warn">Aturan gagal dimuat. Muat ulang halaman.</Note></Shell>; }

  return (
    <Shell>
      <PageTitle title="Aturan Penulisan Ringkasan">
        Aturan ini dipakai Claude saat HRD meminta usulan ringkasan laporan lewat Koneksi Claude. Ubah di sini bila cara
        penulisan berubah; perubahan berlaku untuk permintaan berikutnya tanpa perlu mengubah aplikasi.
      </PageTitle>
      {load.state === 'missing'
        ? <Note tone="warn">Penyimpanan aturan belum disiapkan di database ini. Hubungi admin aplikasi.</Note>
        : <RulesForm initial={load.state === 'ok' ? load.rules : null} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7`}>{children}</main>;
}
