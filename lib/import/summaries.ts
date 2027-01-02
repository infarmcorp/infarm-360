/**
 * Impor Ringkasan Naratif (Aspek 360°, Pertanyaan Kualitatif, Isian PDF Pegawai) dari Excel — logika MURNI (tanpa
 * React/DOM/xlsx), diuji di tests/import-summaries.test.ts. Format = lembar "Ringkasan Naratif" hasil
 * Ekspor (kolom periode · kode · nama · divisi · status_laporan · jenis · aspek_atau_pertanyaan ·
 * ringkasan) agar HRD bisa unduh → sunting di Excel → unggah lagi.
 *
 * Aturan (keputusan pengguna 2026-10-13):
 *  - Hanya item yang tercantum, berisi, dan berbeda dari isi saat ini yang diubah. Item yang tak tercantum TETAP
 *    (pemilik 2027-01-02; dulu terhapus). Impor tidak pernah menghapus ringkasan.
 *  - SEL KOSONG dilewati: item tercantum dgn ringkasan kosong TIDAK menghapus isi lama.
 *  - Satu baris bermasalah (item tak dikenal, terlalu panjang, duplikat) MEMBLOKIR seluruh grup
 *    (pegawai × jenis), supaya ringkasan seseorang tidak masuk separuh tanpa disadari.
 *  - Tiap item membawa isi lama yang terlihat di pratinjau (`base`): bila sudah diubah orang lain, server tak menimpanya.
 */
import { pickField } from './parse';
import { PDF_NOTE_KEYS } from '@/lib/pa-pdf';
import { cleanSummary, type SummaryChanges } from '@/lib/summary-merge';

export const SUMMARY_SHEET = 'Ringkasan Naratif';
export const SUMMARY_MAX_LEN = 2000; // selaras SummariesInput di admin/laporan/actions.ts

/** notes = Isian PDF Pegawai (Kesimpulan, Masukan Lain dari Penilai) → content.pdfNotes. */
export type SummaryKind = 'aspect' | 'qual' | 'notes';
export const SUMMARY_KINDS: SummaryKind[] = ['aspect', 'qual', 'notes'];
export const SUMMARY_KIND_LABEL: Record<SummaryKind, string> = { aspect: 'Aspek', qual: 'Pertanyaan Kualitatif', notes: 'Isian PDF Pegawai' };
const ITEM_NOUN: Record<SummaryKind, string> = { aspect: 'aspek', qual: 'pertanyaan', notes: 'isian' };

export type SummaryEmp = {
  id: string; code: string; name: string;
  /** Status laporan periode aktif (null = belum ada laporan). */
  status: string | null;
  /** Ringkasan tersimpan saat halaman dibuka (kosong = belum ada). */
  aspectSummaries?: Record<string, string>;
  qualSummaries?: Record<string, string>;
  /** Isian PDF Pegawai (Kesimpulan, Masukan Lain dari Penilai). */
  pdfNotes?: Record<string, string>;
};

/** Isi tersimpan satu item menurut halaman yang sedang dibuka. */
const storedText = (e: SummaryEmp, kind: SummaryKind, item: string) =>
  ({ aspect: e.aspectSummaries, qual: e.qualSummaries, notes: e.pdfNotes })[kind]?.[item] ?? '';

export type SummaryContext = {
  employees: SummaryEmp[];
  aspects: string[];       // nama aspek periode aktif (kunci aspectSummaries)
  questions: string[];     // teks pertanyaan kualitatif periode aktif (kunci qualSummaries)
  periodLabel: string;
  /** Id pengimpor bila ia pemegang grant (tak boleh meringkas laporannya sendiri); null untuk HRD penuh. */
  selfId: string | null;
};

export type SummaryRowStatus = 'ok' | 'empty' | 'same' | 'skip' | 'invalid' | 'blocked';
export type SummaryRow = {
  line: number;            // nomor baris Excel (header = baris 1)
  code: string;
  emp: SummaryEmp | null;
  kind: SummaryKind | null;
  item: string;            // kunci kanonik (nama aspek / teks pertanyaan) bila cocok; teks mentah bila tidak
  text: string;
  status: SummaryRowStatus;
  reason: string;
};

const CODE_KEYS = ['kode', 'emp_code', 'kode pegawai', 'kode_pegawai'];
const KIND_KEYS = ['jenis'];
const ITEM_KEYS = ['aspek_atau_pertanyaan', 'aspek atau pertanyaan', 'aspek/pertanyaan', 'item'];
const TEXT_KEYS = ['ringkasan', 'rangkuman'];
const PERIOD_KEYS = ['periode'];

/** Normalisasi untuk pencocokan: huruf kecil + spasi dirapatkan. */
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export function normKind(s: string): SummaryKind | null {
  const v = norm(s);
  if (v === 'aspek' || v === 'aspek 360' || v === 'aspek 360°') return 'aspect';
  if (v === 'pertanyaan kualitatif' || v === 'kualitatif' || v === 'pertanyaan' || v === 'esai') return 'qual';
  if (v === 'isian pdf pegawai' || v === 'isian pdf' || v === 'pdf pegawai' || v === 'kesimpulan & masukan lain' || v === 'kesimpulan dan masukan lain') return 'notes';
  return null;
}

/**
 * Parse + klasifikasi baris impor ringkasan. Baris tanpa kode, jenis, item & ringkasan (baris kosong)
 * dibuang. Urutan status per baris: invalid (data salah) → skip (sengaja dilewati: periode lain /
 * Final / laporan sendiri) → empty (ringkasan kosong) → same (sama dengan isi saat ini) → ok; lalu grup yang memuat baris invalid
 * di-`blocked`.
 */
export function classifySummaryRows(raw: Record<string, unknown>[], ctx: SummaryContext): SummaryRow[] {
  const byCode = new Map(ctx.employees.map((e) => [e.code.toUpperCase(), e]));
  const aspectBy = new Map(ctx.aspects.map((a) => [norm(a), a]));
  const qualBy = new Map(ctx.questions.map((q) => [norm(q), q]));
  const notesBy = new Map(PDF_NOTE_KEYS.map((k): [string, string] => [norm(k), k]));
  const byKind: Record<SummaryKind, Map<string, string>> = { aspect: aspectBy, qual: qualBy, notes: notesBy };
  const seen = new Map<string, number>(); // `${empId}|${kind}|${item}` → baris pertama

  const rows: SummaryRow[] = [];
  raw.forEach((r, i) => {
    const code = pickField(r, CODE_KEYS).toUpperCase();
    const kindRaw = pickField(r, KIND_KEYS);
    const itemRaw = pickField(r, ITEM_KEYS);
    const text = pickField(r, TEXT_KEYS);
    const period = pickField(r, PERIOD_KEYS);
    if (!code && !kindRaw && !itemRaw && !text) return;

    const line = i + 2;
    const emp = code ? byCode.get(code) ?? null : null;
    const kind = normKind(kindRaw);
    const canon = kind ? byKind[kind].get(norm(itemRaw)) : undefined;
    const row: SummaryRow = { line, code, emp, kind, item: canon ?? itemRaw, text, status: 'ok', reason: '' };
    const set = (status: SummaryRowStatus, reason: string) => { row.status = status; row.reason = reason; };

    if (!code) set('invalid', 'Kode pegawai kosong');
    else if (!emp) set('invalid', `Kode "${code}" tak dikenal atau di luar lingkup Anda`);
    else if (!kind) set('invalid', `Jenis "${kindRaw || '?'}" tak valid (Aspek / Pertanyaan Kualitatif / Isian PDF Pegawai)`);
    else if (!itemRaw) set('invalid', `Nama ${ITEM_NOUN[kind]} kosong`);
    else if (!canon) set('invalid', kind === 'notes'
      ? `Isian "${itemRaw}" tak dikenal (${PDF_NOTE_KEYS.join(' / ')})`
      : `${kind === 'aspect' ? 'Aspek' : 'Pertanyaan'} tidak ada di periode ${ctx.periodLabel}`);
    else if (text.length > SUMMARY_MAX_LEN) set('invalid', `Ringkasan ${text.length} karakter (maks ${SUMMARY_MAX_LEN})`);
    else if (period && norm(period) !== norm(ctx.periodLabel)) set('skip', `Periode "${period}" bukan periode aktif`);
    else if (emp.status === 'finalized') set('skip', 'Laporan sudah Final — Buka Kembali (ke Draf) dulu');
    else if (ctx.selfId && emp.id === ctx.selfId) set('skip', 'Tidak dapat meringkas laporan Anda sendiri');
    else {
      const key = `${emp.id}|${kind}|${canon}`;
      if (seen.has(key)) set('invalid', `Duplikat — item sama dengan baris ${seen.get(key)}`);
      else {
        seen.set(key, line);
        if (!text) set('empty', 'Ringkasan kosong — isi lama dipertahankan');
        else if (cleanSummary(text) === cleanSummary(storedText(emp, kind, canon))) set('same', 'Sama dengan isi saat ini');
      }
    }
    rows.push(row);
  });

  // Blokir grup (pegawai × jenis) yang memuat baris invalid — lihat catatan di atas.
  const badGroups = new Map<string, number>();
  for (const r of rows) {
    if (r.status === 'invalid' && r.emp && r.kind) badGroups.set(`${r.emp.id}|${r.kind}`, r.line);
  }
  for (const r of rows) {
    if ((r.status === 'ok' || r.status === 'empty' || r.status === 'same') && r.emp && r.kind) {
      const bad = badGroups.get(`${r.emp.id}|${r.kind}`);
      if (bad != null) { r.status = 'blocked'; r.reason = `Tidak diimpor — ada masalah di baris ${bad} untuk pegawai & jenis yang sama`; }
    }
  }
  return rows;
}

/** Payload per pegawai: kunci → teks baru + isi lama yang terlihat di pratinjau. */
export type SummaryImportItem = {
  employeeId: string;
  aspect?: SummaryChanges;
  qual?: SummaryChanges;
  notes?: SummaryChanges;
};

/** Kelompokkan baris 'ok' menjadi payload server; baris lain tak dikirim (isinya tetap). */
export function buildSummaryPayload(rows: SummaryRow[]): SummaryImportItem[] {
  const by = new Map<string, SummaryImportItem>();
  for (const r of rows) {
    if (r.status !== 'ok' || !r.emp || !r.kind) continue;
    const it = by.get(r.emp.id) ?? { employeeId: r.emp.id };
    (it[r.kind] ??= {})[r.item] = { base: storedText(r.emp, r.kind, r.item), value: r.text };
    by.set(r.emp.id, it);
  }
  return [...by.values()];
}
