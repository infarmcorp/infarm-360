import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { BrandLogo } from '@/components/brand-logo';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { canWriteRole, mcpEligibility } from '@/lib/mcp/access';
import { mcpEnabled } from '@/lib/mcp/config';
import { isFreshLogin } from '@/lib/mcp/fresh-login';
import { ConsentForm } from './consent-form';

export const dynamic = 'force-dynamic';

/** Halaman persetujuan OAuth: Supabase mengarahkan ke sini saat pegawai menyambungkan Claude. */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  if (!mcpEnabled()) notFound();
  const { authorization_id: raw } = await searchParams;
  const authorizationId = typeof raw === 'string' ? raw : '';

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const back = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
  if (!user) redirect(`/login?next=${encodeURIComponent(back)}`);

  // Wajib login ulang tiap menyambungkan (lib/mcp/fresh-login.ts) — dicek SEBELUM persetujuan lama bisa langsung diteruskan.
  const { data: session } = await supabase.auth.getClaims();
  if (!isFreshLogin(session?.claims?.amr)) {
    return (
      <Shell title="Login Ulang Dulu">
        <Text>Untuk keamanan, setiap kali menyambungkan Claude Anda perlu login ulang dengan sandi, supaya Claude tersambung ke akun yang benar.</Text>
        <SwitchAccount back={back} label="Login ulang" primary />
      </Shell>
    );
  }

  const who = await mcpEligibility(user.id);
  if (!who.ok) {
    return (
      <Shell title="Koneksi Tidak Tersedia">
        <Text>{who.reason === 'no_access' ? 'Akun Anda belum diberi akses koneksi Claude. Minta HRD membukanya, lalu ulangi dari Claude.' : 'Akun Anda tidak dapat memakai koneksi ini. Hubungi HRD.'}</Text>
      </Shell>
    );
  }

  // Permintaan SENGAJA tidak dibaca di sini: Supabase mengunci permintaan ke akun pertama yang membacanya, sehingga "Ganti akun"
  // sesudahnya membuat permintaan tak berlaku. Dibaca & diperiksa (client, alamat balik, pemilik) saat tombol ditekan (actions.ts).
  if (!authorizationId) {
    return <Shell title="Permintaan Tidak Berlaku"><Text>{EXPIRED}</Text></Shell>;
  }
  return (
    <Shell title="Hubungkan Claude?">
      <Text>Anda login sebagai <strong className="text-ink">{who.actor.name}</strong>.</Text>
      <SwitchAccount back={back} label="Bukan Anda? Ganti akun" />
      <ConsentForm authorizationId={authorizationId} reach={ { team: who.actor.team !== null, hrd: who.actor.hrd, writable: canWriteRole(who.actor.role) }} />
    </Shell>
  );
}

const EXPIRED = 'Permintaan koneksi ini tidak dikenal atau sudah kedaluwarsa. Tutup halaman ini, lalu tekan Connect lagi di Claude.';

/** Keluar dari website lalu login lagi, kembali ke persetujuan yang sama (POST /auth/signout, `next` lewat safeNext). */
function SwitchAccount({ back, label, primary = false }: { back: string; label: string; primary?: boolean }) {
  return (
    <form action="/auth/signout" method="post" className={primary ? '' : '-mt-2 mb-3'}>
      <input type="hidden" name="next" value={back} />
      <button type="submit" className={primary
        ? 'w-full min-h-9 rounded-control bg-brand px-4 text-[13px] font-semibold text-white hover:bg-brand-ink'
        : 'text-xs font-semibold text-brand-ink hover:text-brand underline underline-offset-2'}>{label}</button>
    </form>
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
