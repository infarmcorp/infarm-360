import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandLogo } from '@/components/brand-logo';
import { INFARM_PAGE } from '@/app/infarm-fonts';

export const metadata: Metadata = { title: 'Kebijakan Privasi — Infarm 360°' };

const SECTIONS: { title: string; items: string[] }[] = [
  {
    title: 'Data yang kami terima dari Google',
    items: [
      'Nama, alamat email, foto profil, dan nomor pengenal akun Google Anda.',
      'Kami tidak menerima sandi Google Anda, dan tidak meminta akses ke Gmail, Drive, Kalender, atau kontak.',
    ],
  },
  {
    title: 'Untuk apa data itu dipakai',
    items: [
      'Hanya untuk login: memastikan email Google Anda sama dengan email pegawai yang terdaftar.',
      'Data itu tidak dipakai untuk penilaian kinerja, tidak dipakai untuk iklan, dan tidak dijual.',
    ],
  },
  {
    title: 'Penyimpanan',
    items: [
      'Data login disimpan di Supabase, penyedia database dan layanan login aplikasi ini.',
      'Sambungan ke akun Google lama dihapus saat HRD mengganti email Anda.',
    ],
  },
  {
    title: 'Pilihan Anda',
    items: [
      'Login dengan Google tidak wajib. Anda tetap bisa masuk dengan sandi.',
      'Anda bisa mencabut izin aplikasi ini kapan saja di pengaturan Akun Google, bagian koneksi ke aplikasi pihak ketiga.',
      'Untuk pertanyaan atau permintaan penghapusan data login Google, hubungi HRD Infarm.',
    ],
  },
];

/** Kebijakan privasi login Google. Publik & statis (tanpa Supabase): alamatnya dipasang di Google Cloud Console → Branding. */
export default function PrivacyPage() {
  return (
    <main className={`${INFARM_PAGE} min-h-[100dvh] px-5 py-7`}>
      <article className="mx-auto w-full max-w-2xl bg-surface border border-line rounded-card shadow-card p-5 sm:p-6">
        <BrandLogo className="w-12 h-12 mb-3" />
        <h1 className="text-[22px] leading-tight font-bold text-ink">Kebijakan Privasi</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
          Infarm Performance Appraisal (Infarm 360) adalah aplikasi penilaian kinerja internal untuk pegawai Infarm.
          Halaman ini menjelaskan data yang dipakai saat Anda memilih Masuk dengan Google.
        </p>
        {SECTIONS.map((s) => (
          <section key={s.title} className="mt-5">
            <h2 className="text-base font-bold text-ink">{s.title}</h2>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-ink">
              {s.items.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </section>
        ))}
        <p className="mt-6 border-t border-line pt-3 text-xs text-ink-soft">
          Berlaku sejak 24 Desember 2026 · <Link href="/login" prefetch={false} className="font-semibold text-brand-ink underline">Ke halaman login</Link>
        </p>
      </article>
    </main>
  );
}
