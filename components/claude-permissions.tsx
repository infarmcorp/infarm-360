import { Eye, PencilLine, type LucideIcon } from 'lucide-react';
import type { Connector } from '@/lib/mcp/config';

/** Teks izin yang dibaca pengguna — satu sumber untuk halaman persetujuan dan Akun Saya. */
const TEXT: Record<Connector, { read: string; write: string }> = {
  pegawai: {
    read: 'Laporan Final, perbandingan kuartal, rencana pengembangan, link PDF, dan tugas milik Anda.',
    write: 'Mengisi draf rencana pengembangan Anda. Tidak bisa mengirimnya ke atasan.',
  },
  hrd: {
    read: 'Progress 360° per divisi, laporan yang belum diringkas, serta skor dan komentar anonim pegawai di periode aktif.',
    write: 'Menyimpan usulan ringkasan. Baru masuk laporan setelah HRD menekan Pakai.',
  },
};

/** Baca selalu aktif; Tulis dipilih pegawai (bawaan mati). */
export function PermissionPicker({ connector, write, onWrite, disabled }: { connector: Connector; write: boolean; onWrite: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="divide-y divide-line rounded-xl border border-line">
      <Option icon={Eye} title="Baca" text={TEXT[connector].read}>
        <span className="shrink-0 text-xs text-ink-soft">Selalu aktif</span>
      </Option>
      <label className={`block ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
        <Option icon={PencilLine} title="Tulis" text={TEXT[connector].write}>
          <input type="checkbox" className="peer sr-only" checked={write} disabled={disabled} onChange={(e) => onWrite(e.target.checked)} />
          <span className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-surface after:transition-transform peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-tint" />
        </Option>
      </label>
    </div>
  );
}

function Option({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children: React.ReactNode }) {
  return (
    <span className="relative flex items-center gap-3 px-3 py-2.5">
      <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-bold text-ink">{title}</span>
        <span className="block text-xs text-ink-soft">{text}</span>
      </span>
      {children}
    </span>
  );
}
