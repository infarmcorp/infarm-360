import Link from 'next/link';
import { pillCls } from '@/components/infarm-ui';
import { splitPeriodPills } from '@/lib/dev-plan';
import { PeriodMore } from './period-more';

/**
 * Pemilih periode laporan (hanya tampil bila lebih dari satu) — pil Design System Infarm. Hanya `PERIOD_PILL_MAX`
 * periode terbaru berupa kapsul; periode lebih lama lewat daftar "Periode lain" agar deret tak memanjang tiap
 * kuartal. `base` boleh sudah berisi query (mis. ?tab=saya). Dipakai juga Pantauan Rencana Pengembangan (admin) dan
 * Laporan Pelanggaran — jaga API. `openCounts` = jumlah belum selesai per periode; yang ada di daftar ikut ditandai di
 * tombol daftarnya agar periode lama tak terlewat.
 */
export function PeriodPicker({ periods, selected, base, label = 'Periode laporan:', openCounts }: {
  periods: { id: string; label: string }[]; selected: string; base: string; label?: string; openCounts?: Map<string, number>;
}) {
  if (periods.length < 2) return null;
  const { pills, more } = splitPeriodPills(periods);
  const text = (p: { id: string; label: string }) => {
    const n = openCounts?.get(p.id) ?? 0;
    return n ? `${p.label} · ${n} belum selesai` : p.label;
  };
  const moreOpen = more.reduce((sum, p) => sum + (openCounts?.get(p.id) ?? 0), 0);
  const sep = base.includes('?') ? '&' : '?';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] font-semibold text-ink-soft mr-1">{label}</span>
      {pills.map((p) => (
        <Link key={p.id} prefetch={false} href={`${base}${sep}period=${p.id}`} className={`${pillCls(p.id === selected)} shrink-0`}>
          {text(p)}
        </Link>
      ))}
      {more.length > 0 && (
        <PeriodMore periods={more.map((p) => ({ id: p.id, label: text(p) }))} selected={selected} base={base}
          placeholder={moreOpen ? `Periode lain · ${moreOpen} belum selesai` : undefined} />
      )}
    </div>
  );
}
