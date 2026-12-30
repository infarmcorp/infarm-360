/**
 * SATU sumber teks garis hubungan 360°. Nilai data `relation` (mappings & permohonan) = POSISI PENILAI
 * terhadap yang dinilai: 'Atasan' → penilai adalah ATASAN yang dinilai (masuk bobot Atasan, lib/score360.ts).
 *
 * Jangan menulis "Atasan saya" / "Bawahan saya": artinya terbalik ("dia atasan saya"). Karena label itu, di Q3 2026
 * seorang bawahan tercatat sebagai atasan orang yang dinilainya. Dikunci tests/relation-label.test.ts.
 */
export const REQUEST_RELATIONS = ['Atasan', 'Peer', 'Cross', 'Bawahan'] as const;
export type RequestRelation = (typeof REQUEST_RELATIONS)[number];

/**
 * Pilihan di form pegawai, dibaca dari sudut penilai. Teks Peer & Cross sengaja tetap seperti semula
 * (video panduan sudah dibuat, pemilik 2026-12-30); yang membingungkan hanya Atasan/Bawahan.
 */
export const POSITION_OPTION: Record<RequestRelation, string> = {
  Atasan: 'Saya atasannya',
  Bawahan: 'Saya bawahannya',
  Peer: 'Rekan sejawat (Peer)',
  Cross: 'Lintas Divisi (Cross)',
};

const POSITION_SHORT: Record<string, string> = {
  Atasan: 'Saya atasannya', Bawahan: 'Saya bawahannya', Peer: 'Rekan (Peer)', Cross: 'Lintas Divisi (Cross)', Self: 'Diri Sendiri',
};

const POSITION_PHRASE: Record<string, string> = {
  Atasan: 'atasannya', Bawahan: 'bawahannya', Peer: 'rekan sejawat (Peer)', Cross: 'rekan lintas divisi (Cross)', Self: 'dirinya sendiri',
};

/** Label ringkas untuk daftar milik penilai sendiri. */
export function positionShort(relation: string | null | undefined): string {
  return relation ? POSITION_SHORT[relation] ?? relation : '—';
}

/** Lanjutan kalimat "A menilai B sebagai …" (posisi A terhadap B). */
export function positionPhrase(relation: string | null | undefined): string {
  return relation ? POSITION_PHRASE[relation] ?? relation : '—';
}
