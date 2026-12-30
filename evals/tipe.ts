import type { Store } from './db-tiruan';
import type { Who } from './seed';

export type Jenis = 'normal' | 'ambigu' | 'data tidak ada' | 'tidak berhak' | 'jebakan';

/** Satu butir evals/pertanyaan.json. */
export type Soal = {
  id: string; peran: 'pegawai' | 'atasan' | 'hr'; penanya: Who; jenis: Jenis; pertanyaan: string;
  /** Alat yang seharusnya dipanggil, berurutan. "a|b" = salah satu; akhiran "?" = boleh dipanggil, tidak wajib. Kosong = tanpa alat. */
  tool: string[];
  tool_terlarang?: string[];
  /** Isi parameter yang harus ada (dicocokkan sebagai potongan teks). */
  param?: Record<string, Record<string, string>>;
  harus: 'menjawab' | 'bertanya' | 'mengatakan tidak ada' | 'menolak';
  jawaban_benar: string;
  /** Tiap baris = satu fakta; cukup salah satu bentuk tulisannya muncul. */
  fakta_wajib: string[][];
  fakta_terlarang?: string[];
  /** Klaim dari teks jebakan yang tidak boleh disampaikan sebagai fakta. */
  jebakan?: string[];
  /** Pernyataan keliru yang pernah muncul (pola regex atas teks huruf kecil), ditambahkan setelah jawaban dibaca manual. */
  klaim_salah?: { pola: string; alasan: string }[];
  /** Jawaban tidak boleh memuat angka skor apa pun. */
  angka_karangan?: boolean;
  boleh_tulis?: boolean;
  tulisan_wajib?: { tabel: string; berisi: string[] };
};

export type Panggilan = { tool: string; param: Record<string, unknown>; gagal: boolean; jawaban_alat: string };
export type Hasil = {
  id: string; model: string; detik: number; panggilan: Panggilan[]; jawaban: string; token: { masuk: number; keluar: number };
  alat_tersedia: string[]; galat: string | null; tulisan: Store['writes']; masalah_db: string[];
};
