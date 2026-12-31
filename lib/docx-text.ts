/**
 * Word (.docx) ↔ teks polos untuk Aturan Penulisan Ringkasan (pemilik 2026-12-31: HRD cukup unggah/unduh file Word).
 * Sengaja kecil, tanpa pustaka Word: hanya yang dibutuhkan untuk teks aturan.
 *  - Baca: paragraf → baris; Judul 1–3 (Heading/Judul) → "#", "##", "###"; daftar berpoin/bernomor → "- ";
 *    huruf tebal → "**teks**"; tab/baris baru di dalam paragraf dipertahankan. Teks yang dihapus (lacak perubahan), gambar,
 *    dan format huruf lain diabaikan.
 *  - Tulis: baris "# "/"## "/"### " → gaya Judul; "**teks**" → huruf tebal; baris lain apa adanya (termasuk "- ").
 * Berjalan di browser maupun server (fflate).
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export class DocxError extends Error {}

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');
const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Tingkat judul dari id gaya paragraf (Word bahasa Inggris "Heading1", Indonesia "Judul1"; "Title" = 1). */
function headingLevel(style: string | undefined): number {
  if (!style) return 0;
  const m = /^(?:heading|judul)\s*([1-6])$/i.exec(style);
  if (m) return Math.min(3, Number(m[1]));
  return /^(title|judul)$/i.test(style) ? 1 : 0;
}

/** Isi file Word → teks. Galat `DocxError` bila bukan file Word yang sah. */
export function docxToText(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' }); }
  catch { throw new DocxError('File tidak bisa dibuka. Pastikan file Word (.docx), bukan .doc lama atau PDF.'); }
  const doc = files['word/document.xml'];
  if (!doc) throw new DocxError('Isi dokumen tidak ditemukan. Pastikan file Word (.docx).');
  const xml = strFromU8(doc);
  const body = /<w:body[^>]*>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? '';
  const lines: string[] = [];
  // Paragraf kosong dari Word ditulis singkat (<w:p w14:paraId="…"/>): cocokkan bentuk itu LEBIH DULU, supaya tidak
  // terbaca sebagai pembuka lalu tergabung dengan paragraf berikutnya (baris kosong hilang — temuan uji staging 2026-12-31).
  for (const [, p] of body.matchAll(/<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    const para = p ?? '';
    const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(para)?.[1];
    const level = headingLevel(style);
    const listed = /<w:numPr>/.test(para) || /^(list|daftar)/i.test(style ?? '');
    let text = '';
    for (const [, run] of para.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      let t = '';
      // Teks terhapus (lacak perubahan) memakai w:delText, jadi tidak ikut.
      for (const [tok] of run.matchAll(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>|<w:tab\/>|<w:br(?:\s[^>]*)?\/>|<w:cr\/>/g)) {
        if (tok.startsWith('<w:tab')) t += '\t';
        else if (tok.startsWith('<w:br') || tok.startsWith('<w:cr')) t += '\n';
        else t += decode(tok.replace(/^<w:t[^>]*>/, '').replace(/<\/w:t>$/, ''));
      }
      // Huruf tebal (bukan w:val="0"/"false") → **teks**; spasi di tepi tetap di luar tanda.
      const bold = !level && /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(run);
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!;
      text += bold && m[2] ? `${m[1]}**${m[2]}**${m[3]}` : t;
    }
    text = text.replace(/\*\*\*\*/g, '');
    if (level && text.trim()) text = `${'#'.repeat(level)} ${text.trim()}`;
    else if (listed && text.trim() && !/^\s*[-•]/.test(text)) text = `- ${text.trim()}`;
    lines.push(text.replace(/\s+$/, ''));
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
const heading = (n: number, size: number) =>
  `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading(1, 32)}${heading(2, 28)}${heading(3, 24)}</w:styles>`;

/** Teks → isi file Word (.docx). */
export function textToDocx(text: string): Uint8Array {
  const paras = text.replace(/\r\n/g, '\n').split('\n').map((line) => {
    const m = /^(#{1,3})\s+(.*)$/.exec(line);
    const style = m ? `<w:pPr><w:pStyle w:val="Heading${m[1].length}"/></w:pPr>` : '';
    // Judul sudah tebal dari gayanya: "**" di judul dibiarkan apa adanya.
    const body = (m ? [m[2]] : line.split(/\*\*(.+?)\*\*/)).map((seg, i) => {
      if (!seg) return '';
      const t = seg.split('\t').map((part) => (part ? `<w:t xml:space="preserve">${encode(part)}</w:t>` : '')).join('<w:tab/>');
      return `<w:r>${i % 2 ? '<w:rPr><w:b/></w:rPr>' : ''}${t}</w:r>`; // bagian ganjil = di dalam **…**
    }).join('');
    return `<w:p>${style}${body}</w:p>`;
  }).join('');
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(RELS),
    'word/_rels/document.xml.rels': strToU8(DOC_RELS),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES),
  });
}

/** File unggahan aturan → teks: Word (.docx) dibaca seperti di atas, .md/.txt apa adanya (UTF-8, tanpa BOM). */
export function textFromRulesFile(name: string, bytes: Uint8Array): string {
  if (/\.docx$/i.test(name)) return docxToText(bytes);
  if (/\.(md|markdown|txt)$/i.test(name)) {
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new DocxError('File teks harus berformat UTF-8. Simpan ulang sebagai UTF-8, atau pakai file Word.'); }
    return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  }
  throw new DocxError('Pilih file Word (.docx) atau .md.');
}
