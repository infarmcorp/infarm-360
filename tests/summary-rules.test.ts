import { describe, it, expect, vi, beforeEach } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { makeClient, type MockClient } from './helpers/mock-supabase';

/**
 * Aturan Penulisan Ringkasan (migrasi 0077, pemilik 2026-12-30 & 2026-12-31): SATU dokumen aturan untuk Claude, diatur HRD
 * di website lewat file Word, TIDAK ditanam di kode. Diuji: tak ada aturan cadangan saat kosong/tabel belum ada, gagal baca =
 * galat, simpan hanya HRD Mode Admin bagian Laporan tanpa menimpa perubahan HRD lain, dan Word ↔ teks tidak merusak isi.
 */
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(async () => {}) }));
const mode = { value: 'admin' };
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => mode })) }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logHrdAction } from '@/lib/audit/log';
import { loadSummaryRules } from '@/lib/summary-rules';
import { DocxError, docxToText, textFromRulesFile, textToDocx } from '@/lib/docx-text';
import { saveSummaryRules } from '@/app/(app)/admin/aturan-ringkasan/actions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const setUser = (c: MockClient) => { vi.mocked(createClient).mockResolvedValue(c as any); return c; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const setAdmin = (c: MockClient) => { vi.mocked(createAdminClient).mockReturnValue(c as any); return c; };

const ROW = { rules_doc: '# Aturan\n\n## Aturan umum\nSapa dengan "Anda".', version: 2, updated_by_name: 'HRD', updated_at: '2026-12-30T00:00:00Z' };
const INPUT = { doc: ROW.rules_doc + '\n\n## aspek\nTiga sampai lima poin.', version: 2 };
const HRD = { data: { role: 'hrd', is_hrd_admin: false, hrd_sections: null, name: 'Rina', is_active: true } };

describe('loadSummaryRules — tanpa aturan cadangan di kode', () => {
  it('tersimpan → dipakai apa adanya', async () => {
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ data: ROW }] } })))
      .toEqual({ state: 'ok', rules: { doc: ROW.rules_doc, version: 2, updatedByName: 'HRD', updatedAt: ROW.updated_at } });
  });
  it('belum ada baris atau dokumen kosong → empty', async () => {
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ data: null }] } }))).toEqual({ state: 'empty' });
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ data: { ...ROW, rules_doc: '  ' } }] } }))).toEqual({ state: 'empty' });
  });
  it('tabel belum ada → missing; galat lain dilempar', async () => {
    expect(await loadSummaryRules(makeClient({ tables: { summary_rules: [{ error: { code: 'PGRST205', message: "Could not find the table 'public.summary_rules'" } }] } }))).toEqual({ state: 'missing' });
    await expect(loadSummaryRules(makeClient({ tables: { summary_rules: [{ error: { code: '57014', message: 'timeout' } }] } }))).rejects.toThrow('timeout');
  });
});

describe('saveSummaryRules', () => {
  beforeEach(() => { vi.clearAllMocks(); mode.value = 'admin'; });

  it('HRD Mode Admin: versi naik, hanya menimpa versi yang dibuka, tercatat di Log Aktivitas', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: ROW }, { data: [{ version: 3 }] }] } }));
    expect(await saveSummaryRules(INPUT)).toEqual({ ok: true, version: 3, changed: true });
    const w = admin.calls.find((c) => c.op === 'update')!;
    expect(w.payload).toMatchObject({ rules_doc: INPUT.doc, version: 3, updated_by: 'u1', updated_by_name: 'Rina' });
    expect(w.filters).toEqual(expect.arrayContaining([['eq', 'id', 1], ['eq', 'version', 2]]));
    expect(vi.mocked(logHrdAction)).toHaveBeenCalledWith(expect.objectContaining({ action: 'summary_rules.save', category: 'laporan' }));
  });
  it('ditolak: Mode Supervisor, HRD terbatas (walau memegang Laporan), bukan HRD', async () => {
    for (const [me, m] of [[HRD.data, 'spv'], [{ ...HRD.data, is_hrd_admin: true, role: 'employee', hrd_sections: ['laporan'] }, 'admin'], [{ ...HRD.data, role: 'spv' }, 'admin']] as const) {
      mode.value = m;
      setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [{ data: me }] } }));
      const admin = setAdmin(makeClient({ tables: {} }));
      expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: expect.stringContaining('Hanya HRD') });
      expect(admin.calls).toEqual([]);
    }
  });
  it('HRD lain sudah menyimpan sesudah halaman dibuka → ditolak, tidak menimpa', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: { ...ROW, version: 5 } }] } }));
    expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: expect.stringContaining('HRD lain') });
    expect(admin.calls.filter((c) => c.op !== 'select')).toEqual([]);
  });
  it('bersamaan: update tidak mengenai baris → ditolak', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    setAdmin(makeClient({ tables: { summary_rules: [{ data: ROW }, { data: [] }] } }));
    expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: expect.stringContaining('HRD lain') });
    expect(vi.mocked(logHrdAction)).not.toHaveBeenCalled();
  });
  it('kosong/pendek/terlalu panjang ditolak; tanpa perubahan tidak menulis', async () => {
    expect(await saveSummaryRules({ ...INPUT, doc: 'pendek' })).toMatchObject({ ok: false, error: expect.stringContaining('minimal') });
    expect(await saveSummaryRules({ ...INPUT, doc: 'x'.repeat(30001) })).toMatchObject({ ok: false, error: expect.stringContaining('maksimal') });
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: ROW }] } }));
    expect(await saveSummaryRules({ ...INPUT, doc: ROW.rules_doc + '\n' })).toEqual({ ok: true, version: 2, changed: false });
    expect(admin.calls.filter((c) => c.op !== 'select')).toEqual([]);
  });
  it('belum ada baris → versi 1; tabel belum ada → pesan tanpa istilah teknis', async () => {
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    const admin = setAdmin(makeClient({ tables: { summary_rules: [{ data: null }, { data: null }] } }));
    expect(await saveSummaryRules({ ...INPUT, version: 0 })).toEqual({ ok: true, version: 1, changed: true });
    expect(admin.calls.find((c) => c.op === 'upsert')?.payload).toMatchObject({ id: 1, version: 1 });
    setUser(makeClient({ user: { id: 'u1' }, tables: { employees: [HRD] } }));
    setAdmin(makeClient({ tables: { summary_rules: [{ error: { code: '42P01', message: 'relation "summary_rules" does not exist' } }] } }));
    expect(await saveSummaryRules(INPUT)).toMatchObject({ ok: false, error: 'Penyimpanan aturan belum disiapkan di database ini. Hubungi admin aplikasi.' });
  });
});

/** File Word buatan "Word" sendiri: gaya Judul berbahasa Indonesia, daftar berpoin, tab, baris baru, teks terhapus. */
function wordFile(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}<w:sectPr/></w:body></w:document>`),
  });
}

describe('Word ↔ teks', () => {
  it('unduh lalu unggah ulang = teks sama persis (judul, poin "- ", "**", tab, karakter khusus)', () => {
    const doc = '# Aturan Penulisan Ringkasan\n\n## Aturan umum\nSapa dengan "Anda" & <jangan> ubah.\n- Poin satu\n- Teks tebal ditulis **seperti ini**.\n\n### Contoh\nkolom\tnilai\n70–79,99 · Perlu Peningkatan →';
    expect(docxToText(textToDocx(doc))).toBe(doc);
  });
  it('file dari Word: Judul1/Heading2 → "#"/"##", daftar → "- ", teks terhapus diabaikan', () => {
    const body = [
      '<w:p><w:pPr><w:pStyle w:val="Judul1"/></w:pPr><w:r><w:t>Aturan</w:t></w:r></w:p>',
      '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">aspek </w:t></w:r></w:p>',
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Kekuatan lebih dulu</w:t></w:r></w:p>',
      '<w:p><w:r><w:t>Satu</w:t></w:r><w:del><w:r><w:delText>HAPUS</w:delText></w:r></w:del><w:r><w:br/><w:t>Dua &amp; tiga</w:t></w:r></w:p>',
      '<w:p/>',
      // Bentuk paragraf kosong dari Word sungguhan (beratribut) — dulu menelan paragraf berikutnya.
      '<w:p w14:paraId="1A2B" w:rsidR="00C1"/>',
      '<w:p w14:paraId="3C4D"><w:r><w:t>Sesudah kosong</w:t></w:r></w:p>',
      '<w:p><w:r><w:t>Akhir</w:t></w:r></w:p>',
    ].join('');
    expect(docxToText(wordFile(body))).toBe('# Aturan\n## aspek\n- Kekuatan lebih dulu\nSatu\nDua & tiga\n\nSesudah kosong\nAkhir');
  });
  it('teks tebal: **x** ↔ huruf tebal Word; w:val="0" bukan tebal; potongan tebal yang bersebelahan digabung', () => {
    const bytes = textToDocx('Tulis **seperti ini** lalu **dua** kata.');
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">seperti ini</w:t></w:r>');
    expect(docxToText(bytes)).toBe('Tulis **seperti ini** lalu **dua** kata.');
    const run = (t: string, b = '') => `<w:r>${b ? `<w:rPr>${b}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
    expect(docxToText(wordFile(`<w:p>${run('A ')}${run('te', '<w:b/>')}${run('bal ', '<w:b/><w:bCs/>')}${run('biasa', '<w:b w:val="0"/>')}</w:p>`)))
      .toBe('A **tebal** biasa');
  });
  it('baris kosong dari Word sungguhan (paragraf kosong beratribut) tidak hilang', () => {
    const p = (t: string) => `<w:p w14:paraId="9" w:rsidR="1"><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const empty = '<w:p w14:paraId="1A2B" w:rsidR="00C1" w:rsidRDefault="00C1"/>';
    expect(docxToText(wordFile(p('Satu') + empty + p('Dua') + empty + p('Tiga')))).toBe('Satu\n\nDua\n\nTiga');
  });
  it('unggah .md/.txt apa adanya (BOM & CRLF dibuang); Word lewat pembaca Word; jenis lain ditolak', () => {
    const md = '# Aturan\r\n\r\n## aspek\r\n- 70–79,99 **Perlu Peningkatan** → "Anda"\r\n';
    expect(textFromRulesFile('aturan.MD', new TextEncoder().encode('\uFEFF' + md))).toBe('# Aturan\n\n## aspek\n- 70–79,99 **Perlu Peningkatan** → "Anda"');
    expect(textFromRulesFile('a.txt', strToU8('teks biasa'))).toBe('teks biasa');
    expect(textFromRulesFile('a.docx', textToDocx('## Umum\nIsi'))).toBe('## Umum\nIsi');
    expect(() => textFromRulesFile('a.pdf', strToU8('%PDF'))).toThrow('Word (.docx) atau .md');
    expect(() => textFromRulesFile('a.md', new Uint8Array([0xff, 0xfe, 0x00]))).toThrow('UTF-8');
  });
  it('bukan file Word → pesan yang jelas', () => {
    expect(() => docxToText(strToU8('%PDF-1.7 bukan zip'))).toThrow(DocxError);
    expect(() => docxToText(zipSync({ 'a.txt': strToU8('x') }))).toThrow('Isi dokumen tidak ditemukan');
  });
});

describe('pratinjau rapi (parseMarkdown)', () => {
  it('judul, poin, nomor, paragraf, penjelasan poin, dan **tebal**; baris kosong memisahkan paragraf', async () => {
    const { parseMarkdown } = await import('@/lib/simple-markdown');
    const doc = '# Aturan\n\n## Aturan umum\nBaris satu\nbaris dua\n\n- Poin **tebal** di sini\n- Poin dua\n1. Satu\n2. Dua\n\nAkhir';
    expect(parseMarkdown(doc)).toEqual([
      { kind: 'heading', level: 1, text: [{ text: 'Aturan', bold: false }] },
      { kind: 'heading', level: 2, text: [{ text: 'Aturan umum', bold: false }] },
      { kind: 'paragraph', lines: [[{ text: 'Baris satu', bold: false }], [{ text: 'baris dua', bold: false }]] },
      { kind: 'bullets', items: [[{ text: 'Poin ', bold: false }, { text: 'tebal', bold: true }, { text: ' di sini', bold: false }], [{ text: 'Poin dua', bold: false }]] },
      { kind: 'numbered', items: [{ n: '1', text: [{ text: 'Satu', bold: false }] }, { n: '2', text: [{ text: 'Dua', bold: false }] }] },
      { kind: 'paragraph', lines: [[{ text: 'Akhir', bold: false }]] },
    ]);
  });
  it('tanda bintang tanpa pasangan dan teks mirip HTML tetap teks biasa', async () => {
    const { parseInline } = await import('@/lib/simple-markdown');
    expect(parseInline('a ** b <script>x</script>')).toEqual([{ text: 'a ** b <script>x</script>', bold: false }]);
  });
});
