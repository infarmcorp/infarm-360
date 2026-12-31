'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, MessageSquareText, RotateCcw, X } from 'lucide-react';
import { CARD, CardTitle, Note } from '@/components/infarm-ui';
import { Button } from '@/components/button';
import { callAction } from '@/lib/call-action';
import { RULES_MAX_LEN, RULES_MIN_LEN, type SummaryRules } from '@/lib/summary-rules';
import { saveSummaryRules } from './actions';

type Key = 'rules' | 'aspect' | 'qual' | 'notes';
const PARTS: { key: Key; title: string; hint: string }[] = [
  { key: 'rules', title: 'Aturan umum (berlaku untuk semua ringkasan)', hint: 'Sumber data, aturan angka, cara memproses komentar, anonimitas, komentar sensitif, gaya bahasa, dan format teks. Selalu dipakai bersama salah satu aturan di bawah.' },
  { key: 'aspect', title: 'Evaluasi Aspek Budaya & Perilaku 360°', hint: 'Dipakai untuk ringkasan per aspek. Skor aspek, sebaran nilai, dan komentar per indikator (tanpa nama) disiapkan aplikasi.' },
  { key: 'qual', title: 'Umpan Balik Kualitatif 360°', hint: 'Dipakai untuk Kekuatan Utama / Perlu Dikembangkan (per pertanyaan esai). Jawaban penilai dan komentar per aspek disiapkan aplikasi.' },
  { key: 'notes', title: 'Kesimpulan & Masukan Lain dari Penilai', hint: 'Dipakai untuk dua isian PDF Pegawai. Skor, ringkasan HRD yang sudah ditulis, jawaban esai, dan komentar disiapkan aplikasi.' },
];

const fmtDate = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export function RulesForm({ initial }: { initial: SummaryRules | null }) {
  const router = useRouter();
  const saved: Record<Key, string> = { rules: initial?.rules ?? '', aspect: initial?.aspect ?? '', qual: initial?.qual ?? '', notes: initial?.notes ?? '' };
  const [vals, setVals] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = PARTS.some((p) => vals[p.key] !== saved[p.key]);
  const valid = PARTS.every((p) => vals[p.key].trim().length >= RULES_MIN_LEN && vals[p.key].length <= RULES_MAX_LEN);

  async function save() {
    setBusy(true); setMsg(null);
    const res = await callAction(() => saveSummaryRules({ ...vals, version: initial?.version ?? 0 }));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
    setMsg({ ok: true, text: res.changed ? `Tersimpan (versi ${res.version}). Berlaku untuk permintaan ringkasan berikutnya.` : 'Tidak ada perubahan.' });
    router.refresh();
  }

  return (
    <div className="space-y-4 w-full">
      <p className="text-xs text-ink-soft">
        {initial?.updatedAt
          ? <>Versi <span className="data-value">{initial.version}</span> · terakhir diubah {initial.updatedByName ?? 'isi awal'} pada <span className="data-value">{fmtDate(initial.updatedAt)}</span></>
          : <>Aturan belum diisi. Selama kosong, Claude tidak akan menyusun usulan ringkasan.</>}
      </p>

      {PARTS.map((p) => (
        <section key={p.key} className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle icon={MessageSquareText}>{p.title}</CardTitle>
            <Button variant="ghost" size="sm" type="button" disabled={vals[p.key] === saved[p.key]}
              onClick={() => { setVals((s) => ({ ...s, [p.key]: saved[p.key] })); setMsg(null); }}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden />Batalkan perubahan
            </Button>
          </div>
          <p className="text-xs text-ink-soft mt-1.5">{p.hint}</p>
          <textarea
            value={vals[p.key]} maxLength={RULES_MAX_LEN}
            onChange={(e) => { const t = e.target.value; setVals((s) => ({ ...s, [p.key]: t })); setMsg(null); }}
            rows={Math.min(24, Math.max(6, vals[p.key].split('\n').length + 1))}
            className="mt-3 block w-full text-[13px] p-3 border border-line rounded-control bg-surface text-ink leading-relaxed outline-none focus:border-brand focus:ring-2 focus:ring-brand-tint resize-y"
          />
          <p className="text-xs text-ink-soft mt-1 text-right data-value">{vals[p.key].length.toLocaleString('id-ID')} / {RULES_MAX_LEN.toLocaleString('id-ID')}</p>
        </section>
      ))}

      <Note>
        Cukup atur isi dan gaya ringkasan. Pembagian hasil per aspek/pertanyaan, penyamaran nama, dan batas panjang diatur
        aplikasi. Usulan dari Claude baru masuk laporan setelah HRD memeriksanya dan menekan Pakai.
      </Note>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => { void save(); }} disabled={busy || !dirty || !valid}>{busy ? 'Menyimpan…' : 'Simpan aturan'}</Button>
        {!valid && <span className="text-xs text-warn-ink">Tiap bagian wajib diisi, minimal {RULES_MIN_LEN} karakter.</span>}
        {msg && (
          <span className={`flex items-center gap-1 text-xs font-semibold ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>
            {msg.ok ? <Check className="w-3.5 h-3.5" aria-hidden /> : <X className="w-3.5 h-3.5" aria-hidden />}{msg.text}
          </span>
        )}
      </div>
    </div>
  );
}
