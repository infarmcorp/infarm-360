'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, Lock, Star, Check, X, WandSparkles } from 'lucide-react';
import { CARD, CardTitle } from '@/components/infarm-ui';
import { dropSummaryProposal, saveAspectSummaries, type SaveSummaryResult } from '@/app/(app)/admin/laporan/actions';
import { Button } from '@/components/button';
import { callAction } from '@/lib/call-action';
import { hasSummaryMarkup } from '@/lib/summary-format';
import { formatDateTimeWib } from '@/lib/datetime';
import type { Proposal } from '@/lib/summary-proposals';
import { adopt, keepMine, openEditor, settle, takeLatest, typeInto, unsaved, type EditorState, type SummaryChanges } from '@/lib/summary-merge';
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
 *
 * PER ISIAN (0080): yang dikirim hanya isian yang berubah beserta isi lama yang terakhir dilihat. Isian yang sudah
 * diubah orang lain tidak ditimpa — ketikan pengguna tetap di layar, isi terbarunya tampil, dan ia memilih salah satu.
 */
type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';
type SaveFn = (employeeId: string, changes: SummaryChanges) => Promise<SaveSummaryResult>;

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
  const [state, setState] = useState<EditorState>(() => openEditor(aspects, initial));
  const { vals, conflicts } = state;
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const router = useRouter();
  // Salinan keadaan terkini untuk simpan otomatis yang berjalan di luar render (timer, jawaban server).
  const live = useRef(state);
  function update(fn: (s: EditorState) => EditorState) {
    live.current = fn(live.current);
    setState(live.current);
  }

  // Usulan Claude: kunci yang sudah dipakai/dibuang langsung hilang tanpa menunggu muat ulang.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [propBusy, setPropBusy] = useState(false);
  const [propError, setPropError] = useState<string | null>(null);
  const markOf = (k: string) => `${proposal?.at}|${k}`;
  const proposed = locked || !proposal ? [] : aspects.filter((a) => proposal.items[a] && !gone.has(markOf(a)));

  // Simpanan berjalan satu per satu: yang berikutnya menunggu jawaban sebelumnya, jadi dasarnya selalu terbaru.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function save(): Promise<SaveSummaryResult> {
    const run = queue.current.then(async (): Promise<SaveSummaryResult> => {
      const sent = unsaved(live.current);
      if (Object.keys(sent).length === 0) return { ok: true };
      setSaveState('saving'); setSaveError(null);
      const res = await callAction(() => saveAction(employeeId, sent));
      if (!res.ok) { setSaveState('error'); setSaveError(res.error); return res; }
      update((s) => settle(s, sent, res.conflicts));
      setSaveState('saved');
      router.refresh(); // sinkronkan tampilan dgn isi DB
      return res;
    });
    queue.current = run;
    return run;
  }

  async function settleProposal(keys: string[], use: boolean) {
    if (!proposal || propBusy) return;
    setPropBusy(true); setPropError(null);
    let done = keys;
    if (use) {
      update((s) => keys.reduce((acc, k) => typeInto(acc, k, proposal.items[k]), s));
      // Simpan DULU; usulan baru dihapus setelah ringkasannya benar-benar tersimpan.
      const saved = await save();
      if (!saved.ok) { setPropBusy(false); setPropError(saved.error); return; }
      done = keys.filter((k) => !(k in live.current.conflicts));
      if (done.length < keys.length) setPropError('Sebagian usulan belum masuk laporan karena isiannya baru diubah orang lain. Pilih dulu isi yang dipakai di bawah.');
      if (!done.length) { setPropBusy(false); return; }
    }
    const res = await callAction(() => dropSummaryProposal({ employeeId, kind: proposal.kind, keys: done }));
    setPropBusy(false);
    if (!res.ok) { setPropError(res.error); return; }
    setGone((g) => new Set([...g, ...done.map(markOf)]));
    router.refresh();
  }

  // Isi terbaru dari server (muat ulang, simpanan orang lain): isian yang tak sedang diubah ikut diperbarui.
  const storedKey = JSON.stringify(aspects.map((a) => [a, initial[a] ?? '']));
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    // Disengaja di effect: menyelaraskan salinan simpan otomatis (ref di luar render) dengan data server yang baru datang.
    update((s) => adopt(s, aspects, initial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedKey]);

  // AUTO-SIMPAN: debounce 5s setelah perubahan terakhir.
  const pendingKey = locked ? '{}' : JSON.stringify(unsaved(state));
  useEffect(() => {
    if (pendingKey === '{}') return;
    // Disengaja: status "menunggu simpan" menyertai timer simpan otomatis (sistem luar = timer + server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaveState('pending');
    const t = setTimeout(() => { void save(); }, 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  const clash = aspects.filter((a) => a in conflicts);

  if (aspects.length === 0) return null;

  const STATUS_TEXT: Record<SaveState, string> = {
    idle: '', pending: 'Perubahan belum disimpan…', saving: 'Menyimpan…',
    saved: 'Tersimpan otomatis', error: `Belum tersimpan. ${saveError ?? 'Coba ubah lagi.'}`,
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
              onChange={(e) => { const text = e.target.value; update((s) => typeInto(s, a, text)); }}
              onBlur={() => { if (!locked) void save(); }} // simpan segera saat pindah fokus
              rows={Math.min(14, Math.max(3, (vals[a] ?? '').split('\n').length + 1))}
              placeholder={`Ringkasan kalibrasi HRD untuk ${noun} "${a}"…`}
              className="block w-full text-[13px] p-3 bg-surface outline-none focus:ring-2 focus:ring-inset focus:ring-brand-tint resize-y text-ink leading-relaxed placeholder:text-ink-soft disabled:bg-neutral-tint disabled:text-ink-soft no-print"
            />
            {!locked && a in conflicts && (
              <div className="border-t border-line bg-warn-tint px-3 py-2.5 no-print">
                <p className="text-xs font-semibold text-warn-ink">
                  Isian ini baru diubah orang lain. Tulisan Anda di atas belum disimpan. Pilih isi yang dipakai.
                </p>
                <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.05em] text-warn-ink">Isi terbaru di laporan</p>
                {conflicts[a]
                  ? <SummaryText text={conflicts[a]} className="mt-1 text-[13px] text-ink leading-relaxed" />
                  : <p className="mt-1 text-[13px] text-ink-soft">Kosong (baru dihapus).</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => { update((s) => takeLatest(s, a)); }}>Pakai isi terbaru</Button>
                  <Button variant="ghost" size="sm" onClick={() => { update((s) => keepMine(s, a)); void save(); }}>Pakai tulisan saya</Button>
                </div>
              </div>
            )}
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
        {!locked && clash.length > 0 && (
          <p className="text-xs font-semibold text-warn-ink no-print">
            {clash.length} isian belum disimpan karena baru diubah orang lain. Pilih isi yang dipakai di kotak kuning.
          </p>
        )}
        {!locked && saveState !== 'idle' && !(saveState === 'saved' && clash.length > 0) && !(saveState === 'pending' && pendingKey === '{}') && (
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
