'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, Lock, Star, Check, X, WandSparkles } from 'lucide-react';
import { CARD, CardTitle } from '@/components/infarm-ui';
import { dropSummaryProposal, saveAspectSummaries } from '@/app/(app)/admin/laporan/actions';
import { Button } from '@/components/button';
import { callAction } from '@/lib/call-action';
import { hasSummaryMarkup } from '@/lib/summary-format';
import { formatDateTimeWib } from '@/lib/datetime';
import type { Proposal } from '@/lib/summary-proposals';
import { SummaryText } from './summary-text';

/**
 * Section 4 — EVALUASI ASPEK BUDAYA & PERILAKU 360° (HRD).
 * HRD meringkas/mengkalibrasi hasil 360° per aspek (naratif), tersimpan di
 * final_reports.content.aspectSummaries. Anonim — tak menyebut nama penilai.
 *
 * AUTO-SIMPAN (debounce 5s + saat blur) — tak ada tombol "Simpan" manual, kerja
 * tak hilang (pola sama dengan form penilaian). TERKUNCI bila laporan sudah
 * `finalized`: harus "Buka Kembali (ke Draf)" dulu untuk mengedit (cegah ubah diam-diam
 * isi yang sudah dilihat pegawai).
 */
type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';
type SaveResult = { ok: true } | { ok: false; error: string };
type SaveFn = (employeeId: string, vals: Record<string, string>) => Promise<SaveResult>;

export function AspectSummaryEditor({
  employeeId, aspects, initial, locked = false, saveAction = saveAspectSummaries,
  title = 'Evaluasi Aspek Budaya & Perilaku 360°',
  intro = 'Rangkuman evaluasi 360° pelaku budaya perusahaan dari seluruh komentar penilai. Pihak manajemen (HRD) melakukan kalibrasi atas aspek ini secara adil & transparan — tanpa menyebut identitas penilai.',
  noun = 'aspek',
  proposal,
}: {
  employeeId: string; aspects: string[]; initial: Record<string, string>; locked?: boolean;
  // Jalur HRD memakai saveAspectSummaries (default); jalur Peninjau Lintas Divisi
  // memasukkan saveCrossAspectSummaries (service_role + cek divisi). Signature sama.
  saveAction?: SaveFn;
  // Label dapat di-override agar editor yang sama dipakai untuk Ringkasan Aspek (default)
  // maupun Ringkasan Pertanyaan Kualitatif. `aspects` = daftar kunci (nama aspek / teks pertanyaan).
  title?: string;
  intro?: string;
  noun?: string;
  /** Usulan dari konektor Claude HRD (0070): baru masuk ringkasan setelah HRD menekan Pakai. */
  proposal?: Proposal & { kind: 'aspect' | 'qual' | 'notes' };
}) {
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    aspects.forEach((a) => { o[a] = initial[a] ?? ''; });
    return o;
  });
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const router = useRouter();
  const hydratedRef = useRef(false); // lewati render awal (mount)
  const savingRef = useRef(false);

  // Usulan Claude: kunci yang sudah dipakai/dibuang langsung hilang tanpa menunggu muat ulang.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [propBusy, setPropBusy] = useState(false);
  const [propError, setPropError] = useState<string | null>(null);
  const markOf = (k: string) => `${proposal?.at}|${k}`;
  const proposed = locked || !proposal ? [] : aspects.filter((a) => proposal.items[a] && !gone.has(markOf(a)));

  async function settleProposal(keys: string[], use: boolean) {
    if (!proposal || propBusy || savingRef.current) return;
    setPropBusy(true); setPropError(null);
    if (use) {
      const next = { ...vals };
      for (const k of keys) next[k] = proposal.items[k];
      setVals(next);
      // Simpan DULU; usulan baru dihapus setelah ringkasannya benar-benar tersimpan.
      savingRef.current = true;
      const saved = await callAction(() => saveAction(employeeId, next));
      savingRef.current = false;
      if (!saved.ok) { setPropBusy(false); setSaveState('error'); setPropError(saved.error); return; }
      setSaveState('saved');
    }
    const res = await callAction(() => dropSummaryProposal({ employeeId, kind: proposal.kind, keys }));
    setPropBusy(false);
    if (!res.ok) { setPropError(res.error); return; }
    setGone((g) => new Set([...g, ...keys.map(markOf)]));
    router.refresh();
  }

  const changed = aspects.some((a) => (vals[a] ?? '') !== (initial[a] ?? ''));

  async function flush() {
    if (locked || savingRef.current) return;
    savingRef.current = true; setSaveState('saving');
    const res = await saveAction(employeeId, vals);
    savingRef.current = false;
    setSaveState(res.ok ? 'saved' : 'error');
    if (res.ok) router.refresh(); // sinkronkan tampilan dgn isi DB
  }

  // AUTO-SIMPAN: debounce 5s setelah perubahan terakhir.
  useEffect(() => {
    if (!hydratedRef.current) { hydratedRef.current = true; return; }
    if (locked || !changed) return;
    // Disengaja: status "menunggu simpan" menyertai timer simpan otomatis (sistem luar = timer + server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaveState('pending');
    const t = setTimeout(() => { void flush(); }, 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vals]);

  if (aspects.length === 0) return null;

  const STATUS_TEXT: Record<SaveState, string> = {
    idle: '', pending: 'Perubahan belum disimpan…', saving: 'Menyimpan…',
    saved: 'Tersimpan otomatis', error: 'Gagal menyimpan — coba ubah lagi',
  };

  return (
    <section className={`${CARD} print:shadow-none mt-4 break-inside-avoid`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle icon={Sparkles}>{title}</CardTitle>
        {locked && (
          <span className="text-xs font-semibold bg-brand-tint text-brand-ink px-2 py-0.5 rounded-full inline-flex items-center gap-1">
            <Lock className="w-3 h-3" /> Terkunci (Final)
          </span>
        )}
      </div>
      <p className="text-xs text-ink-soft mt-1.5">
        {intro}
        {!locked && <> Tersimpan <strong>otomatis</strong> — tak perlu tombol Simpan.</>}
      </p>
      {(proposed.length > 0 || propError) && (
        <div className="mt-3 rounded-xl bg-warn-tint px-3.5 py-2.5 text-xs leading-relaxed text-warn-ink no-print">
          {proposed.length > 0 && proposal && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                <strong>{proposed.length} usulan dari Claude menunggu ditinjau</strong>
                {proposal.by && <> · disimpan {proposal.by}</>} · <span className="data-value">{formatDateTimeWib(proposal.at)}</span>.
                Belum masuk laporan sampai dipakai.
              </p>
              <Button variant="ghost" size="sm" disabled={propBusy} onClick={() => { void settleProposal(proposed, true); }}>Pakai semua</Button>
            </div>
          )}
          {propError && <p className="font-semibold text-danger-ink">{propError}</p>}
        </div>
      )}
      <div className="mt-3 space-y-3">
        {locked && (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-ink bg-brand-tint rounded-xl px-3.5 py-2.5 no-print">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              Laporan sudah <strong>final</strong> dan terlihat oleh pegawai. Untuk mengubah ringkasan,
              klik <strong>&quot;Buka Kembali (ke Draf)&quot;</strong> di panel atas.
            </span>
          </p>
        )}
        {aspects.map((a) => (
          <div key={a} className="border border-line rounded-control bg-infarm-surface print:bg-white overflow-hidden">
            <div className="px-3 py-2 border-b border-line">
              <span className="text-[13px] font-bold text-brand-ink flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 shrink-0" aria-hidden /> {a}
              </span>
            </div>
            <textarea
              value={vals[a] ?? ''}
              disabled={locked}
              onChange={(e) => { setVals((v) => ({ ...v, [a]: e.target.value })); }}
              onBlur={() => { if (!locked && changed) void flush(); }} // simpan segera saat pindah fokus
              rows={Math.min(14, Math.max(3, (vals[a] ?? '').split('\n').length + 1))}
              placeholder={`Ringkasan kalibrasi HRD untuk ${noun} "${a}"…`}
              className="block w-full text-[13px] p-3 bg-surface outline-none focus:ring-2 focus:ring-inset focus:ring-brand-tint resize-y text-ink leading-relaxed placeholder:text-ink-soft disabled:bg-neutral-tint disabled:text-ink-soft no-print"
            />
            {/* Pratinjau berformat (tebal/poin) — selalu dipakai saat cetak/Unduh PDF. */}
            {(vals[a] ?? '').trim() && (
              <div className={`border-t border-line bg-infarm-surface ${hasSummaryMarkup(vals[a] ?? '') ? '' : 'hidden print:block'} print:border-0 print:bg-transparent`}>
                <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-ink-soft px-3 pt-2 no-print">Pratinjau</p>
                <SummaryText text={vals[a] ?? ''} className="text-[13px] p-3 text-ink leading-relaxed" />
              </div>
            )}
            {proposal && proposed.includes(a) && (
              <div className="border-t border-line bg-warn-tint/40 no-print">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-warn-ink flex items-center gap-1">
                    <WandSparkles className="w-3 h-3" aria-hidden /> Usulan dari Claude{(vals[a] ?? '').trim() && ' — mengganti isi di atas'}
                  </p>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" disabled={propBusy} onClick={() => { void settleProposal([a], false); }}>Buang</Button>
                    <Button variant="ghost" size="sm" disabled={propBusy} onClick={() => { void settleProposal([a], true); }}>Pakai</Button>
                  </div>
                </div>
                <SummaryText text={proposal.items[a]} className="text-[13px] p-3 text-ink leading-relaxed" />
              </div>
            )}
          </div>
        ))}
        {!locked && (
          <p className="text-xs text-ink-soft no-print">
            Format: <code className="data-value bg-neutral-tint px-1 rounded">**teks**</code> = tebal ·
            baris diawali <code className="data-value bg-neutral-tint px-1 rounded">- </code> = poin (baris berikutnya tanpa “- ” = lanjutan poin) ·
            baris kosong = paragraf baru.
          </p>
        )}
        {!locked && saveState !== 'idle' && (
          <p className={`flex items-center gap-1 text-xs font-semibold no-print ${
            saveState === 'error' ? 'text-danger-ink' : saveState === 'saved' ? 'text-brand-ink' : 'text-warn-ink'
          }`}>
            {saveState === 'saved' && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}
            {saveState === 'error' && <X className="w-3.5 h-3.5 shrink-0" aria-hidden />}
            {STATUS_TEXT[saveState]}
          </p>
        )}
      </div>
    </section>
  );
}
