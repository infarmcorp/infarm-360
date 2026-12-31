/**
 * BAHAN ringkasan laporan (komentar & skor 360° tanpa nama) untuk Koneksi Claude (lib/mcp/hrd-data.ts) dan tombol
 * "Ringkas otomatis" di branch `fitur/ringkas-ai`. ATURAN penulisannya TIDAK di sini: diatur HRD di halaman Aturan
 * Penulisan Ringkasan (tabel summary_rules, lib/summary-rules.ts; pemilik 2026-12-30).
 *
 * PRIVASI: bahan TIDAK memuat nama/divisi pegawai yang dinilai maupun nama/jenis penilai. Ringkasan HRD yang ikut
 * dikirim (Kesimpulan) disaring dari nama pegawai (`maskName`).
 */
import type { AspectRaw, EssayGroup, ReportData } from '@/lib/report';
import { fmt2, perfLabelOf } from '@/lib/scoring';

const num = (v: number | null | undefined) => (v == null ? '—' : fmt2(v).replace('.', ','));
const WORDS = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh'];

/** "5 penilai; nilai 5×2, 4×3" — sebaran nilai satu indikator (hanya penilai yang memberi nilai/komentar). */
function spread(entries: { rating: number | null }[]): string {
  const ratings = entries.map((e) => e.rating).filter((r): r is number => r != null);
  const counts = [5, 4, 3, 2, 1].map((v) => [v, ratings.filter((r) => r === v).length] as const).filter(([, n]) => n > 0);
  return `${entries.length} penilai${counts.length ? `; nilai ${counts.map(([v, n]) => `${v}×${n}`).join(', ')}` : ''}`;
}

type AspectScoreLite = { name: string; score: number | null };

/** Penanda skor tertinggi/terendah (bila ada >1 aspek berskor). */
function extremes(scores: AspectScoreLite[]) {
  const xs = scores.filter((a) => a.score != null) as { name: string; score: number }[];
  if (xs.length < 2) return { hi: null as string | null, lo: null as string | null };
  const hi = xs.reduce((a, b) => (b.score > a.score ? b : a)).name;
  const lo = xs.reduce((a, b) => (b.score < a.score ? b : a)).name;
  return { hi, lo: lo === hi ? null : lo };
}

function aspectLines(a: AspectRaw): string[] {
  const lines: string[] = [];
  for (const ind of a.indicators) {
    const entries = ind.entries.filter((e) => e.rating != null || (e.comment ?? '').trim());
    if (!entries.length) continue;
    lines.push(`Indikator: ${ind.text} (${spread(entries)})`);
    for (const e of entries) lines.push(`- [nilai ${e.rating ?? '-'}] ${(e.comment ?? '').trim() || '(tanpa komentar)'}`);
  }
  return lines;
}

function scoreHeader(name: string, scores: AspectScoreLite[]): string {
  const s = scores.find((x) => x.name === name)?.score ?? null;
  const { hi, lo } = extremes(scores);
  const tag = name === hi ? ' · SKOR TERTINGGI' : name === lo ? ' · SKOR TERENDAH' : '';
  return `Skor aspek: ${num(s)} (${perfLabelOf(s)})${tag}`;
}

/** Bahan per aspek: skor + penanda + indikator (sebaran nilai) + pasangan nilai↔komentar (anonim). Aspek tanpa isi dilewati. */
export function buildAspectMaterial(byAspect: AspectRaw[], keys: string[], scores: AspectScoreLite[] = []): { text: string; keys: string[] } {
  const wanted = new Set(keys);
  const parts: string[] = [];
  const used: string[] = [];
  for (const a of byAspect) {
    if (!wanted.has(a.name)) continue;
    const lines = aspectLines(a);
    if (!lines.length) continue;
    used.push(a.name);
    parts.push(`### KUNCI: ${a.name}\n${scoreHeader(a.name, scores)}\n${lines.join('\n')}`);
  }
  return { text: parts.join('\n\n'), keys: used };
}

/**
 * Bahan per pertanyaan kualitatif: jawaban (anonim, dasar utama) + KONTEKS skor & komentar per aspek (bukti pendukung,
 * bukan kunci). Pertanyaan tanpa jawaban dilewati.
 */
export function buildQualMaterial(essays: EssayGroup[], keys: string[], byAspect: AspectRaw[] = [], scores: AspectScoreLite[] = []): { text: string; keys: string[] } {
  const wanted = new Set(keys);
  const parts: string[] = [];
  const used: string[] = [];
  for (const g of essays) {
    if (!wanted.has(g.question)) continue;
    const answers = g.answers.map((s) => s.trim()).filter(Boolean);
    if (!answers.length) continue;
    used.push(g.question);
    parts.push(`### KUNCI: ${g.question}\n(${answers.length} jawaban)\n${answers.map((s) => `- ${s}`).join('\n')}`);
  }
  const ctx = byAspect
    .map((a) => ({ a, lines: aspectLines(a) }))
    .filter((x) => x.lines.length)
    .map(({ a, lines }) => `#### Aspek: ${a.name} — ${scoreHeader(a.name, scores)}\n${lines.join('\n')}`);
  const text = parts.join('\n\n') + (ctx.length && parts.length ? `\n\n=== KONTEKS (bukan kunci): skor & komentar per aspek ===\n${ctx.join('\n\n')}` : '');
  return { text, keys: used };
}

/** Ganti nama pegawai (lengkap & kata pertama ≥ 3 huruf) sebagai kata utuh, sebelum teks dikirim ke AI. */
export function maskName(text: string, name: string): string {
  // Satu regex (terpanjang dulu), sekali lewat — hasil "[pegawai]" tak ikut terganti lagi.
  const tokens = [...new Set([name.trim(), name.trim().split(/\s+/)[0]])].filter((t) => t.length >= 3);
  if (!tokens.length) return text;
  // Kata utuh saja: nama "Adi" tak boleh merusak "menjadi".
  const re = new RegExp(`(?<![\\p{L}])(?:${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'giu');
  return text.replace(re, '[pegawai]');
}

/**
 * Bahan "Kesimpulan + Masukan Lain": skor keseluruhan & per aspek, ringkasan HRD yang sudah ada (nama disamarkan),
 * jawaban esai, dan semua komentar per indikator (untuk mendeteksi masukan di luar topik). Kosong bila tak ada komentar.
 */
export function buildNotesMaterial(d: Pick<ReportData, 'emp' | 'finalScore' | 'kpiAvg' | 's360' | 'latePenalty360' | 'aspects' | 'byAspect' | 'essays' | 'aspectSummaries' | 'qualSummaries'>): string {
  const comments = d.byAspect.map((a) => ({ a, lines: aspectLines(a) })).filter((x) => x.lines.length);
  const essays = d.essays.map((g) => ({ q: g.question, ans: g.answers.map((s) => s.trim()).filter(Boolean) })).filter((g) => g.ans.length);
  if (!comments.length && !essays.length) return '';
  const scores = d.aspects.map((a) => ({ name: a.name, score: a.score }));
  const out: string[] = ['=== SKOR ==='];
  out.push(`Skor Akhir: ${num(d.finalScore)} (${perfLabelOf(d.finalScore)})`);
  out.push(d.kpiAvg != null ? `Skor KPI: ${num(d.kpiAvg)} (${perfLabelOf(d.kpiAvg)})` : 'Skor KPI: belum ada');
  out.push(`Skor 360: ${num(d.s360)} (${perfLabelOf(d.s360)})${d.latePenalty360 > 0 ? ` — sudah termasuk potongan keterlambatan ${num(d.latePenalty360)} poin` : ''}`);
  for (const a of scores) out.push(`- ${a.name}: ${scoreHeader(a.name, scores).replace('Skor aspek: ', '')}`);
  const hrd = [
    ...Object.entries(d.aspectSummaries).filter(([, v]) => v.trim()).map(([k, v]) => `#### Aspek: ${k}\n${maskName(v, d.emp.name)}`),
    ...Object.entries(d.qualSummaries).filter(([, v]) => v.trim()).map(([k, v]) => `#### Pertanyaan: ${k}\n${maskName(v, d.emp.name)}`),
  ];
  if (hrd.length) out.push('', '=== RINGKASAN HRD (sudah ditulis) ===', ...hrd);
  if (essays.length) out.push('', '=== JAWABAN ESAI ===', ...essays.map((g) => `#### ${g.q} (${WORDS[g.ans.length] ?? g.ans.length} jawaban)\n${g.ans.map((s) => `- ${s}`).join('\n')}`));
  if (comments.length) out.push('', '=== KOMENTAR PER INDIKATOR ===', ...comments.map(({ a, lines }) => `#### Aspek: ${a.name}\n${lines.join('\n')}`));
  return out.join('\n');
}
