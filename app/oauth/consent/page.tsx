import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { BrandLogo } from '@/components/brand-logo';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { activeEmployee } from '@/lib/mcp/auth';
import { mcpEnabled } from '@/lib/mcp/config';
import { readConsent } from '@/lib/mcp/consent';
import { ConsentForm } from './consent-form';

export const dynamic = 'force-dynamic';

/** Halaman persetujuan OAuth: Supabase mengarahkan ke sini saat pegawai menyambungkan Claude. */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  if (!mcpEnabled()) notFound();
  const { authorization_id: raw } = await searchParams;
  const authorizationId = typeof raw === 'string' ? raw : '';

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`)}`);

  const emp = await activeEmployee(user.id);
  if (!emp || emp === 'error') return <Shell title="Koneksi Tidak Tersedia"><Text>Akun Anda tidak dapat memakai koneksi ini. Hubungi HRD.</Text></Shell>;

  const request = authorizationId ? await readConsent(supabase, user.id, authorizationId) : { kind: 'invalid' as const };
  if (request.kind === 'redirect') redirect(request.url);
  if (request.kind === 'invalid') {
    return <Shell title="Permintaan Tidak Berlaku"><Text>Permintaan koneksi ini tidak dikenal atau sudah kedaluwarsa. Ulangi dari Claude.</Text></Shell>;
  }
  return (
    <Shell title={`Hubungkan ${request.clientName}?`}>
      <Text>Anda login sebagai <strong className="text-ink">{emp.name}</strong>.</Text>
      <ul className="list-disc pl-5 mb-4 space-y-1 text-[13px] text-ink-soft">
        <li>Claude dapat membaca laporan kinerja <strong className="text-ink">Anda sendiri</strong> yang sudah Final.</li>
        <li>Claude tidak dapat mengubah data, melihat nama penilai, atau membuka laporan orang lain.</li>
        <li>Jawaban tersimpan di riwayat chat akun Claude Anda.</li>
      </ul>
      <ConsentForm authorizationId={authorizationId} />
    </Shell>
  );
}

function Text({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-ink-soft mb-3">{children}</p>;
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className={`${INFARM_PAGE} min-h-[100dvh] flex items-center justify-center p-4 sm:p-6`}>
      <div className="w-full max-w-sm bg-surface border border-line rounded-card shadow-card p-5 sm:p-6">
        <div className="flex justify-center mb-4"><BrandLogo className="w-12 h-12" /></div>
        <h1 className="text-[22px] leading-tight font-bold text-ink text-center mb-4">{title}</h1>
        {children}
      </div>
    </main>
  );
}
