import type { Connector } from '@/lib/mcp/config';

/** Teks izin yang dibaca pengguna — satu sumber untuk halaman persetujuan dan Akun Saya. */
const TEXT: Record<Connector, { read: string; write: string }> = {
  pegawai: {
    read: 'Laporan Final, perbandingan kuartal, rencana pengembangan, link PDF, dan daftar tugas milik Anda sendiri.',
    write: 'Mengisi draf rencana pengembangan milik Anda. Claude tidak bisa mengirimnya ke atasan.',
  },
  hrd: {
    read: 'Progress 360° per divisi, daftar laporan yang belum diringkas, serta skor dan komentar anonim pegawai di periode aktif.',
    write: 'Menyimpan usulan ringkasan. Usulan baru masuk laporan setelah HRD menekan Pakai di website.',
  },
};

/** Baca selalu aktif; Tulis dipilih pegawai (bawaan mati). */
export function PermissionPicker({ connector, write, onWrite, disabled }: { connector: Connector; write: boolean; onWrite: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-2">
      <Option title="Baca" text={TEXT[connector].read} checked disabled />
      <Option title="Tulis" text={TEXT[connector].write} checked={write} disabled={disabled} onChange={onWrite} />
    </div>
  );
}

function Option({ title, text, checked, disabled, onChange }: {
  title: string; text: string; checked: boolean; disabled?: boolean; onChange?: (v: boolean) => void;
}) {
  return (
    <label className={`flex items-start gap-2.5 rounded-control border px-3 py-2.5 ${checked ? 'border-brand bg-brand-tint' : 'border-line'} ${onChange && !disabled ? 'cursor-pointer' : ''}`}>
      <input type="checkbox" className="mt-0.5 accent-brand" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[13px] font-bold text-ink">{title}{!onChange && <span className="ml-1.5 text-xs font-normal text-ink-soft">selalu aktif</span>}</span>
        <span className="block text-xs text-ink-soft">{text}</span>
      </span>
    </label>
  );
}
