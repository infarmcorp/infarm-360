/**
 * Markdown sederhana untuk PRATINJAU Aturan Penulisan Ringkasan (pemilik 2026-12-31: HRD membaca versi rapi tanpa
 * membuka file). Hanya yang dipakai dokumen aturan: judul "#"–"###", poin "- "/"* "/"• ", daftar bernomor "1. ",
 * paragraf, dan **tebal**. Hasilnya data (bukan HTML) supaya dirender React tanpa HTML mentah.
 */
export type Inline = { text: string; bold: boolean };
export type MdBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: Inline[] }
  | { kind: 'bullets'; items: Inline[][] }
  | { kind: 'numbered'; items: { n: string; text: Inline[] }[] }
  | { kind: 'paragraph'; lines: Inline[][] };

export function parseInline(s: string): Inline[] {
  return s.split(/\*\*(.+?)\*\*/).map((text, i) => ({ text, bold: i % 2 === 1 })).filter((x) => x.text);
}

export function parseMarkdown(doc: string): MdBlock[] {
  const out: MdBlock[] = [];
  for (const raw of doc.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const last = out[out.length - 1];
    let m: RegExpExecArray | null;
    if (!line.trim()) { out.push({ kind: 'paragraph', lines: [] }); continue; } // pemisah, dibuang di akhir
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { out.push({ kind: 'heading', level: m[1].length as 1 | 2 | 3, text: parseInline(m[2]) }); continue; }
    if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) {
      if (last?.kind === 'bullets') last.items.push(parseInline(m[1])); else out.push({ kind: 'bullets', items: [parseInline(m[1])] });
      continue;
    }
    if ((m = /^\s*(\d+)[.)]\s+(.*)$/.exec(line))) {
      const item = { n: m[1], text: parseInline(m[2]) };
      if (last?.kind === 'numbered') last.items.push(item); else out.push({ kind: 'numbered', items: [item] });
      continue;
    }
    // Baris biasa: lanjutkan paragraf yang sedang berjalan, atau penjelasan poin terakhir (tanpa "- ").
    if (last?.kind === 'paragraph' && last.lines.length) last.lines.push(parseInline(line));
    else out.push({ kind: 'paragraph', lines: [parseInline(line)] });
  }
  return out.filter((b) => b.kind !== 'paragraph' || b.lines.length);
}
