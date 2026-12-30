import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { BrandLogo } from '@/components/brand-logo';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { mcpEligibility } from '@/lib/mcp/access';
import { claudeReach } from '@/components/claude-permissions';
import { mcpEnabled, PILOT_MESSAGE } from '@/lib/mcp/config';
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
        <Text>Untuk keamanan, setiap kali menyambungkan Claude Anda perlu login ulang (dengan sandi atau Google), supaya Claude tersambung ke akun yang benar.</Text>
        <SwitchAccount back={back} label="Login ulang" primary />
      </Shell>
    );
  }

  const who = await mcpEligibility(user.id);
  if (!who.ok) {
    return (
      <Shell title="Koneksi Tidak Tersedia">
        <Text>{who.reason === 'blocked' ? 'Koneksi Claude untuk akun Anda sedang dimatikan HRD. Hubungi HRD bila perlu dibuka kembali.' : who.reason === 'pilot' ? `${PILOT_MESSAGE}.` : 'Akun Anda tidak dapat memakai koneksi ini. Hubungi HRD.'}</Text>
      </Shell>
    );
  }

  // Permintaan SENGAJA tidak dibaca di sini: Supabase mengunci permintaan ke akun pertama yang membacanya, sehingga "Ganti akun"
  // sesudahnya membuat permintaan tak berlaku. Dibaca & diperiksa (client, alamat balik, pemilik) saat tombol ditekan (actions.ts).
  if (!authorizationId) {
    return <Shell title="Permintaan Tidak Berlaku"><Text>{EXPIRED}</Text></Shell>;
  }
  return (
    <Shell title="Hubungkan Claude?" wide>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-[13px] text-ink-soft">Login sebagai <strong className="text-ink">{who.actor.name}</strong></p>
        <SwitchAccount back={back} label="Bukan Anda? Ganti akun" />
      </div>
      <ConsentForm authorizationId={authorizationId} reach={claudeReach(who.actor)} />
    </Shell>
  );
}

const EXPIRED = 'Permintaan koneksi ini tidak dikenal atau sudah kedaluwarsa. Tutup halaman ini, lalu tekan Connect lagi di Claude.';

/** Keluar dari website lalu login lagi, kembali ke persetujuan yang sama (POST /auth/signout, `next` lewat safeNext). */
function SwitchAccount({ back, label, primary = false }: { back: string; label: string; primary?: boolean }) {
  return (
    <form action="/auth/signout" method="post">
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

/** `wide` = halaman persetujuan: kartu lebar, logo & judul sebaris agar isi izin tidak memanjang ke bawah (pemilik 2026-12-29). */
function Shell({ title, wide = false, children }: { title: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <main className={`${INFARM_PAGE} min-h-[100dvh] flex items-center justify-center p-4 sm:p-6`}>
      <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-sm'} bg-surface border border-line rounded-card shadow-card p-5 sm:p-6`}>
        {wide ? (
          <div className="mb-3 flex items-center gap-3">
            <BrandLogo className="w-9 h-9 shrink-0" />
            <h1 className="text-[22px] leading-tight font-bold text-ink">{title}</h1>
          </div>
        ) : <>
          <div className="flex justify-center mb-4"><BrandLogo className="w-12 h-12" /></div>
          <h1 className="text-[22px] leading-tight font-bold text-ink text-center mb-4">{title}</h1>
        </>}
        {children}
      </div>
    </main>
  );
}
