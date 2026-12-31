'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Download, Eye, FileText, PencilLine, RotateCcw, Upload, X } from 'lucide-react';
import { CARD, CardTitle, Note, pillCls } from '@/components/infarm-ui';
import { Button } from '@/components/button';
import { callAction } from '@/lib/call-action';
import { DocxError, textFromRulesFile, textToDocx } from '@/lib/docx-text';
import { RULES_MAX_LEN, RULES_MIN_LEN, rulesFileName, type SummaryRules } from '@/lib/summary-rules';
import { saveSummaryRules } from './actions';
import { RulesPreview } from './rules-preview';

const fmtDate = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function RulesForm({ initial }: { initial: SummaryRules | null }) {
  const router = useRouter();
  const saved = initial?.doc ?? '';
  const [doc, setDoc] = useState(saved);
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Pratinjau rapi lebih dulu; teks mentah hanya saat Edit (pemilik 2026-12-31).
  const [view, setView] = useState<'preview' | 'edit'>(saved ? 'preview' : 'edit');
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty = doc !== saved;
  const len = doc.trim().length;
  const valid = len >= RULES_MIN_LEN && doc.length <= RULES_MAX_LEN;

  async function upload(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    if (file.size > MAX_FILE_BYTES) { setMsg({ ok: false, text: 'File terlalu besar (maksimal 5 MB).' }); return; }
    try {
      const text = textFromRulesFile(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!text.trim()) { setMsg({ ok: false, text: 'File ini tidak berisi teks.' }); return; }
      setDoc(text); setFileName(file.name); setView('preview');
      setMsg({ ok: true, text: 'Isi file sudah dimuat. Periksa pratinjaunya, lalu tekan Simpan aturan.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof DocxError ? e.message : 'File tidak bisa dibaca. Pakai file Word (.docx) atau .md.' });
    }
  }

  function download(ext: 'docx' | 'md') {
    // Selalu versi yang tersimpan (yang dipakai Claude), bukan isi kotak yang belum disimpan.
    const blob = ext === 'docx'
      ? new Blob([textToDocx(saved) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
      : new Blob([saved + '\n'], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = rulesFileName(initial?.version ?? 0, ext);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function save() {
    setBusy(true); setMsg(null);
    const res = await callAction(() => saveSummaryRules({ doc, version: initial?.version ?? 0 }));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
    setFileName(null); setDoc(doc.trim());
    setMsg({ ok: true, text: res.changed ? `Tersimpan (versi ${res.version}). Berlaku untuk permintaan ringkasan berikutnya.` : 'Tidak ada perubahan.' });
    router.refresh();
  }

  return (
    <div className="space-y-4 w-full">
      <p className="text-xs text-ink-soft">
        {initial?.updatedAt
          ? <>Versi <span className="data-value">{initial.version}</span> · terakhir diubah {initial.updatedByName ?? 'isi awal'} pada <span className="data-value">{fmtDate(initial.updatedAt)}</span></>
          : <>Aturan belum diisi. Unggah file aturan (Word atau .md), periksa isinya, lalu simpan. Selama kosong, Claude tidak akan menyusun usulan ringkasan.</>}
      </p>

      <section className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle icon={FileText}>Dokumen aturan</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" type="button" onClick={() => download('docx')} disabled={!saved}>
              <Download className="w-3.5 h-3.5" aria-hidden />Unduh Word
            </Button>
            <Button variant="ghost" size="sm" type="button" onClick={() => download('md')} disabled={!saved}>
              <Download className="w-3.5 h-3.5" aria-hidden />Unduh .md
            </Button>
            <Button variant="ghost" size="sm" type="button" onClick={() => fileRef.current?.click()}>
              <Upload className="w-3.5 h-3.5" aria-hidden />Unggah Word / .md
            </Button>
            <Button variant="ghost" size="sm" type="button" disabled={!dirty} onClick={() => { setDoc(saved); setFileName(null); setMsg(null); }}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden />Batalkan perubahan
            </Button>
            <input
              ref={fileRef} type="file" className="hidden"
              accept=".docx,.md,.markdown,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/markdown,text/plain"
              onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }}
            />
          </div>
        </div>
        <p className="text-xs text-ink-soft mt-1.5">
          Cara termudah: <strong className="text-ink">Unduh Word</strong>, ubah di Word, lalu <strong className="text-ink">Unggah Word / .md</strong> dan simpan.
          Bisa juga meminta Claude mengubah file .md-nya lalu mengunggah hasilnya, atau mengubah teks lewat <strong className="text-ink">Edit teks</strong>. Pakai judul (Judul 1/Judul 2 di Word, atau baris &quot;#&quot;/&quot;##&quot; di .md) untuk memisahkan aturan umum dan
          aturan tiap jenis ringkasan: <em>aspek</em>, <em>pertanyaan</em>, <em>kesimpulan</em>.
        </p>
        {fileName && <p className="text-xs text-brand-ink mt-1.5">Dari file: <span className="data-value">{fileName}</span> (belum disimpan)</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={pillCls(view === 'preview')} onClick={() => setView('preview')}><Eye className="w-3.5 h-3.5" aria-hidden />Pratinjau</button>
          <button type="button" className={pillCls(view === 'edit')} onClick={() => setView('edit')}><PencilLine className="w-3.5 h-3.5" aria-hidden />Edit teks</button>
        </div>
        {view === 'preview' ? (
          <div className="mt-3 max-h-[70vh] overflow-y-auto rounded-control border border-line bg-surface p-4">
            <RulesPreview doc={doc} />
          </div>
        ) : (
          <>
            <textarea
              value={doc} maxLength={RULES_MAX_LEN}
              onChange={(e) => { setDoc(e.target.value); setMsg(null); }}
              rows={Math.min(30, Math.max(10, doc.split('\n').length + 1))}
              className="mt-3 block w-full text-[13px] p-3 border border-line rounded-control bg-surface text-ink leading-relaxed outline-none focus:border-brand focus:ring-2 focus:ring-brand-tint resize-y"
            />
            <p className="text-xs text-ink-soft mt-1">Judul: baris diawali <span className="data-value">#</span> atau <span className="data-value">##</span>. Poin: <span className="data-value">- </span>. Tebal: <span className="data-value">**teks**</span>.</p>
          </>
        )}
        <p className="text-xs text-ink-soft mt-1 text-right data-value">{doc.length.toLocaleString('id-ID')} / {RULES_MAX_LEN.toLocaleString('id-ID')}</p>
      </section>

      <Note>
        Claude menerima seluruh dokumen ini setiap kali menyusun usulan ringkasan, lalu mengikuti aturan umum dan bagian yang
        sesuai jenis ringkasannya. Penyamaran nama, pembagian per aspek/pertanyaan, dan batas panjang diatur aplikasi. Usulan
        dari Claude baru masuk laporan setelah HRD memeriksanya dan menekan Pakai.
      </Note>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => { void save(); }} disabled={busy || !dirty || !valid}>{busy ? 'Menyimpan…' : 'Simpan aturan'}</Button>
        {!valid && <span className="text-xs text-warn-ink">Aturan wajib diisi, minimal {RULES_MIN_LEN} karakter.</span>}
        {msg && (
          <span className={`flex items-center gap-1 text-xs font-semibold ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>
            {msg.ok ? <Check className="w-3.5 h-3.5" aria-hidden /> : <X className="w-3.5 h-3.5" aria-hidden />}{msg.text}
          </span>
        )}
      </div>
    </div>
  );
}
