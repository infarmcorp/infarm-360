/**
 * Penyamar nama untuk teks tulisan penilai yang keluar lewat koneksi Claude (audit MCP temuan 4). Dulu hanya nama lengkap
 * dan nama depan pegawai yang dinilai yang disamarkan, sehingga "Pak Santoso" atau "saya, Rina, sering membantunya" tetap
 * terbaca — padahal nama rekan bisa membuka siapa penilainya. Sekarang SEMUA pegawai yang dikenal: nama lengkap, tiap kata
 * namanya (≥ 3 huruf), dan nama panggilan.
 *
 * Sengaja lebih baik kelebihan menyamarkan: kata umum yang kebetulan juga nama (mis. "Indah") ikut tersamar.
 */
export type NamedPerson = { name: string; nickname?: string | null };

export const TARGET_MASK = '[pegawai]';
export const OTHER_MASK = '[nama]';
const MIN_LEN = 3;

const tokensOf = (p: NamedPerson): string[] => {
  const name = p.name.trim(), nick = (p.nickname ?? '').trim();
  return [name, ...name.split(/\s+/), nick, ...nick.split(/\s+/)].filter((t) => t.length >= MIN_LEN);
};
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Fungsi penyamar: nama pegawai yang dinilai → "[pegawai]", nama orang lain → "[nama]". Kata utuh saja ("Adi" tidak
 * merusak "menjadi"), tanpa membedakan huruf besar, satu kali lewat (hasil samaran tak ikut terganti lagi).
 */
export function nameMasker(people: NamedPerson[], target: NamedPerson): (text: string) => string {
  const mask = new Map<string, string>();
  for (const p of people) for (const t of tokensOf(p)) mask.set(t.toLowerCase(), OTHER_MASK);
  for (const t of tokensOf(target)) mask.set(t.toLowerCase(), TARGET_MASK); // nama orang yang dinilai menang
  if (!mask.size) return (text) => text;
  const alt = [...mask.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, 'giu');
  return (text) => text.replace(re, (m) => mask.get(m.toLowerCase()) ?? OTHER_MASK);
}
