const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const ALIAS: Record<string, string> = { may: 'mei', aug: 'agu', agt: 'agu', oct: 'okt', dec: 'des' };

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Semua tanggal yang disebut di teks tenggat ("30 September 2026", "Maret 2027", "Q3 2026", 2026-09-30, 30/9/2026). */
function datesIn(text: string): string[] {
  const t = text.toLowerCase(), out: string[] = [];
  for (const [, y, m, d] of t.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) out.push(iso(+y, +m, +d));
  for (const [, d, m, y] of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/g)) out.push(iso(+y, +m, +d));
  for (const [, q, y] of t.matchAll(/\b(?:q|kuartal |triwulan )([1-4])\s+(20\d{2})\b/g)) out.push(iso(+y, +q * 3, lastDay(+y, +q * 3)));
  for (const [, d, name, y] of t.matchAll(/(?:\b(\d{1,2})\s+)?\b([a-z]{3,9})\.?\s+(20\d{2})\b/g)) {
    const key = name.slice(0, 3), m = MONTHS.indexOf(ALIAS[key] ?? key) + 1;
    if (m) out.push(iso(+y, m, d ? +d : lastDay(+y, m)));
  }
  return out;
}

/** Tenggat menyebut tanggal dan SEMUANYA sudah lewat. Teks tanpa tanggal ("tiap minggu") = tidak dinilai. */
export function dueIsPast(text: string, today: string): boolean {
  const all = datesIn(text);
  return all.length > 0 && all.every((d) => d < today);
}
