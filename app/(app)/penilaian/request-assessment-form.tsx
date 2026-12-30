'use client';

import { useState, useTransition } from 'react';
import { Send } from 'lucide-react';
import { requestNewAssessment } from './request-actions';
import { SearchableSelect } from '@/components/searchable-select';
import { Modal, ModalActions } from './modal';
import { FIELD, FIELD_LABEL } from '@/components/infarm-ui';
import { BTN_PRIMARY, FIELD_AREA } from './penilaian-ui';
import { POSITION_OPTION, REQUEST_RELATIONS, positionPhrase } from '@/lib/relation-label';

type Candidate = { id: string; name: string; dept: string };

// BR-04 (Q3 2026, keputusan HRD): pilihan alasan pengajuan lewat dropdown, bukan teks bebas.
// 'Lainnya' tetap butuh keterangan bebas agar tak menyempitkan kasus yang belum tercakup.
const REASON_OPTS = [
  'Sering bekerja sama dengan ratee selama periode ini',
  'Terlibat dalam project/tugas yang sama selama periode ini',
  'Sering berkoordinasi dalam pekerjaan selama periode ini',
  'Memiliki hubungan kerja lintas divisi selama periode ini',
  'Lainnya',
] as const;
const REASON_LAINNYA = 'Lainnya';

/**
 * "Ajukan Penilaian": pegawai mengusulkan menilai rekan yang belum ada di daftarnya, LENGKAP
 * dengan hubungan kerja yang menurutnya benar. Berbeda dari Ad-Hoc (instan, relasi dikunci
 * 'Cross'): usulan di sini menunggu persetujuan HRD — karena relasi menentukan BOBOT skor 360°,
 * jadi tak boleh ditetapkan sepihak.
 *
 * Bentuk pop-up (bukan panel permanen): pengajuan adalah aksi sesekali, sedangkan panel
 * berisi form penuh mendorong halaman turun dan menyaingi daftar penilaian sebagai fokus.
 */
export function RequestAssessmentButton({ candidates }: { candidates: Candidate[] }) {
  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [relation, setRelation] = useState(''); // sengaja kosong: wajib dipilih, menentukan bobot
  const [reasonOpt, setReasonOpt] = useState<string>(REASON_OPTS[0]);
  const [reasonOther, setReasonOther] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function close() { setOpen(false); setErr(null); }
  const targetName = candidates.find((c) => c.id === targetId)?.name;
  const isOther = reasonOpt === REASON_LAINNYA;
  const finalReason = isOther ? reasonOther.trim() : reasonOpt;

  function submit() {
    setErr(null);
    if (!targetId) { setErr('Pilih rekan yang ingin Anda nilai.'); return; }
    if (!relation) { setErr('Pilih posisi Anda terhadap rekan yang dinilai.'); return; }
    if (isOther && reasonOther.trim().length < 5) { setErr('Isi keterangan alasan (minimal 5 karakter) untuk pilihan "Lainnya".'); return; }
    start(async () => {
      const res = await requestNewAssessment(targetId, relation, finalReason);
      // Sukses → tutup; konfirmasinya = baris baru "Menunggu" di panel Permohonan Saya
      // (disegarkan revalidatePath), jadi tak perlu toast terpisah.
      if (res.ok) { setOpen(false); setTargetId(''); setReasonOpt(REASON_OPTS[0]); setReasonOther(''); setRelation(''); }
      else setErr(res.error);
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={BTN_PRIMARY}>
        <Send className="w-4 h-4" /> Ajukan Penilaian atas Rekan Lain
      </button>

      <Modal open={open} title="Ajukan Penilaian atas Rekan Lain" size="lg" busy={busy} onClose={close}>
        <p className="text-[13px] text-ink-soft leading-relaxed">
          Perlu menilai rekan yang belum ada di daftar? Ajukan di sini beserta hubungan kerjanya. Setelah disetujui HRD,
          penilaian ini <strong>wajib Anda kirim sebelum deadline</strong>. Bila terlambat, Skor 360° Anda dipotong (mulai Q3 2026).
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={FIELD_LABEL}>Rekan yang Dinilai</label>
            <SearchableSelect
              value={targetId}
              onChange={setTargetId}
              disabled={busy || candidates.length === 0}
              options={candidates.map((c) => ({ value: c.id, label: `${c.name} — ${c.dept}` }))}
              placeholder={candidates.length ? '— Pilih Rekan Kerja —' : 'Semua rekan sudah ada di daftar Anda'}
              searchPlaceholder="Cari rekan…"
              className={FIELD}
            />
          </div>
          <div>
            <label className={FIELD_LABEL}>Posisi Anda terhadap {targetName ?? 'Rekan yang Dinilai'}</label>
            <select value={relation} onChange={(e) => setRelation(e.target.value)} disabled={busy}
              className={`${FIELD} w-full`}>
              <option value="">— Pilih Posisi Anda —</option>
              {REQUEST_RELATIONS.map((r) => <option key={r} value={r}>{POSITION_OPTION[r]}</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-ink-soft">
          {targetName && relation && <>Anda akan menilai <strong className="text-ink">{targetName}</strong> sebagai <strong className="text-ink">{positionPhrase(relation)}</strong>. </>}
          Posisi ini menentukan bobot penilaian Anda.
        </p>

        <div>
          <label className={FIELD_LABEL}>Alasan Pengajuan</label>
          <select value={reasonOpt} onChange={(e) => setReasonOpt(e.target.value)} disabled={busy}
            className={`${FIELD} w-full`}>
            {REASON_OPTS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {isOther && (
            <>
              <textarea value={reasonOther} onChange={(e) => setReasonOther(e.target.value)} disabled={busy} rows={3}
                placeholder="Jelaskan alasan Anda mengajukan penilaian ini."
                className={`${FIELD_AREA} mt-1.5`} />
              <p className="text-xs text-ink-soft mt-1">Wajib diisi (minimal 5 karakter) untuk pilihan &quot;Lainnya&quot;.</p>
            </>
          )}
          <p className="text-xs text-ink-soft mt-1">Alasan ini yang dibaca HRD saat memutuskan.</p>
        </div>

        {err && <p className="text-xs text-danger-ink font-semibold">{err}</p>}
        <ModalActions busy={busy} disabled={candidates.length === 0} confirmLabel="Kirim Permohonan"
          onCancel={close} onConfirm={submit} />
      </Modal>
    </>
  );
}
