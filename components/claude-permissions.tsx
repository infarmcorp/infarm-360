/** Teks izin yang dibaca pegawai — satu sumber untuk halaman persetujuan dan Akun Saya. */
export const READ_TEXT = 'Laporan Final, perbandingan kuartal, rencana pengembangan, link PDF, dan daftar tugas milik Anda sendiri.';
export const WRITE_TEXT = 'Mengisi draf rencana pengembangan milik Anda. Claude tidak bisa mengirimnya ke atasan.';

/** Baca selalu aktif; Tulis dipilih pegawai (bawaan mati). */
export function PermissionPicker({ write, onWrite, disabled }: { write: boolean; onWrite: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-2">
      <Option title="Baca" text={READ_TEXT} checked disabled />
      <Option title="Tulis" text={WRITE_TEXT} checked={write} disabled={disabled} onChange={onWrite} />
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
