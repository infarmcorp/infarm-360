/**
 * ATURAN PENULISAN RINGKASAN (tabel summary_rules, migrasi 0077; pemilik 2026-12-30 & 2026-12-31) — SATU dokumen aturan
 * yang dipakai Claude saat menyusun usulan ringkasan laporan (alat bahan_ringkasan). Diatur HRD di website (halaman Aturan
 * Penulisan Ringkasan, unggah/unduh file Word), TIDAK ditanam di kode: tak ada isi cadangan di sini. Belum diisi / tabel
 * belum ada → alat menolak dengan arahan ke halaman itu. Gagal membaca = galat (bukan aturan kosong).
 * Hanya service_role (tabel tanpa policy baca/tulis).
 */

export const RULES_MIN_LEN = 20;
export const RULES_MAX_LEN = 30000;
export const SUMMARY_RULES_PATH = '/admin/aturan-ringkasan';

export type SummaryRules = {
  doc: string;
  version: number;
  updatedByName: string | null;
  updatedAt: string | null;
};

export type RulesLoad =
  | { state: 'ok'; rules: SummaryRules }
  /** Baris belum ada atau dokumennya kosong. */
  | { state: 'empty' }
  /** Tabel belum ada (migrasi 0077 belum dijalankan). */
  | { state: 'missing' };

/** Tabel belum ada di database ini (migrasi belum diterapkan). */
export const tableMissing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /could not find the table|relation .* does not exist/i.test(e.message ?? ''));

type Row = { rules_doc: string | null; version: number; updated_by_name: string | null; updated_at: string | null };
// Tipe longgar: summary_rules belum ada di database.types.
type AnyClient = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function loadSummaryRules(admin: AnyClient): Promise<RulesLoad> {
  const { data, error } = await admin.from('summary_rules')
    .select('rules_doc, version, updated_by_name, updated_at').eq('id', 1).maybeSingle();
  if (error) {
    if (tableMissing(error)) return { state: 'missing' };
    throw new Error(error.message);
  }
  const r = data as Row | null;
  if (!r || !(r.rules_doc ?? '').trim()) return { state: 'empty' };
  return { state: 'ok', rules: { doc: r.rules_doc!, version: r.version, updatedByName: r.updated_by_name, updatedAt: r.updated_at } };
}

/** Nama file unduhan, mis. "Aturan Penulisan Ringkasan v3.docx". */
export const rulesFileName = (version: number, ext: 'docx' | 'md' = 'docx') => `Aturan Penulisan Ringkasan v${version}.${ext}`;
