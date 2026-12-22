/**
 * Ukuran jawaban (audit MCP temuan 15): daftar pegawai dikirim per halaman dan jumlah seluruhnya selalu disebut, supaya
 * Claude tidak diam-diam memotong atau melewatkan sebagian. Rerata & sebaran tetap dihitung dari SEMUA baris.
 * Juga aturan kuartal (temuan 18): bila kuartal tidak disebut, jawaban menyebut kuartal mana yang dipakai dan kenapa.
 */
import { z } from 'zod';
import { McpUserError } from './answer';

export const PAGE_SIZE = 40;
export const halaman = z.number().int().min(1).max(200).optional()
  .describe(`Halaman daftar pegawai (${PAGE_SIZE} per halaman). Kosongkan untuk halaman 1; isi bila jawaban sebelumnya menyebut halaman_berikutnya.`);

export type PageInfo = { jumlah_seluruh: number; halaman: number; jumlah_halaman: number; halaman_berikutnya?: number; catatan_halaman?: string };

/** Potong `rows` ke satu halaman. Halaman di luar jangkauan = galat yang bisa dibaca. */
export function pageOf<T>(rows: T[], page = 1, size = PAGE_SIZE): { items: T[]; info: PageInfo } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  if (page > pages) throw new McpUserError(`Halaman ${page} tidak ada. Daftar ini hanya ${pages} halaman (${rows.length} pegawai).`);
  const items = rows.slice((page - 1) * size, page * size);
  const more = page < pages;
  return {
    items,
    info: {
      jumlah_seluruh: rows.length, halaman: page, jumlah_halaman: pages,
      ...(more ? {
        halaman_berikutnya: page + 1,
        catatan_halaman: `Daftar ini baru ${items.length} dari ${rows.length} pegawai. Rerata dan sebaran di atas sudah dari semua pegawai. Bila pengguna butuh sisanya, panggil lagi dengan halaman = ${page + 1}; jangan menyimpulkan tentang pegawai yang belum terlihat.`,
      } : {}),
    },
  };
}

/** Penjelasan kuartal bawaan. Alat pribadi = Final terbaru; alat tim/HRD = periode aktif (sama dengan halaman website). */
export const QUARTER_RULE = {
  personal: (label: string) => `Kuartal tidak disebut, jadi dipakai kuartal Final terbaru: ${label}. (Alat tim dan HRD memakai periode aktif bila kuartal tidak disebut.)`,
  team: (label: string) => `Kuartal tidak disebut, jadi dipakai periode aktif: ${label}, sama dengan halaman website. (Alat "saya" memakai kuartal Final terbaru.)`,
  plan: (label: string) => `Kuartal tidak disebut, jadi dipakai laporan Final terbaru: ${label}.`,
};

/** Tambahkan `catatan_kuartal` hanya bila pengguna tidak menyebut kuartal. */
export function withQuarterNote<T>(result: T, text: string | undefined, note: string): T {
  if (text?.trim() || !result || typeof result !== 'object' || Array.isArray(result)) return result;
  return { ...result, catatan_kuartal: note };
}
