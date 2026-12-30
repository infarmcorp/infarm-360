/**
 * Pesan isian salah dari SDK MCP (bahasa Inggris, bawaan Zod) → bahasa Indonesia (audit MCP temuan 18). Claude meneruskan
 * pesan ini ke pengguna, jadi harus bisa dibaca orang awam. Pesan yang sudah kita tulis sendiri (Indonesia) diteruskan apa adanya.
 */
const TYPE: Record<string, string> = { string: 'teks', number: 'angka', boolean: 'ya/tidak (true/false)', array: 'daftar', object: 'isian bertingkat' };

const RULES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Required$/, () => 'wajib diisi'],
  [/^Expected (\w+), received (\w+)$/, (m) => `harus berupa ${TYPE[m[1]] ?? m[1]}`],
  [/^String must contain at most (\d+) character/, (m) => `maksimal ${m[1]} karakter`],
  [/^String must contain at least (\d+) character/, (m) => (m[1] === '1' ? 'tidak boleh kosong' : `minimal ${m[1]} karakter`)],
  [/^Array must contain at most (\d+) element/, (m) => `maksimal ${m[1]} isian`],
  [/^Array must contain at least (\d+) element/, (m) => (m[1] === '1' ? 'minimal satu isian' : `minimal ${m[1]} isian`)],
  [/^Number must be less than or equal to (\d+)/, (m) => `maksimal ${m[1]}`],
  [/^Number must be greater than or equal to (\d+)/, (m) => `minimal ${m[1]}`],
  [/^Expected integer, received float$/, () => 'harus bilangan bulat'],
  [/^Invalid enum value\. Expected (.+), received/, (m) => `harus salah satu dari ${m[1].replace(/'/g, '"').replace(/ \| /g, ', ')}`],
];

const ZOD_DEFAULT = /^(Invalid|Expected|String|Array|Number|Required|Unrecognized|Too|Unknown)\b/;

/** "prioritas.0.area" → "prioritas ke-1, area". */
const fieldOf = (path: string) => path.split('.').map((p) => (/^\d+$/.test(p) ? `ke-${Number(p) + 1}` : p)).join(' ').replace(/ (ke-\d+) /g, ' $1, ');

function issue(line: string): string {
  const at = / at ([\w.]+)$/.exec(line);
  const msg = at ? line.slice(0, at.index) : line;
  const hit = RULES.map(([re, f]) => { const m = re.exec(msg); return m && f(m); }).find(Boolean);
  // Pesan bawaan Zod lain (Inggris) = 'tidak sesuai'; pesan yang kita tulis sendiri diteruskan.
  const text = hit ?? (ZOD_DEFAULT.test(msg) ? 'tidak sesuai' : msg);
  return at ? `${fieldOf(at[1])}: ${text}` : text;
}

const INVALID = /^(?:MCP error -32602: )?Input validation error: Invalid arguments for tool (\w+): ([\s\S]*)$/;
const NOT_FOUND = /^(?:MCP error -32602: )?Tool (\w+) (?:not found|disabled)$/;

/** Ubah pesan galat alat dari SDK. Pesan lain (milik kita) tidak diubah. */
export function toolErrorText(message: string): string {
  const bad = INVALID.exec(message);
  if (bad) return `Isian untuk ${bad[1]} belum sesuai: ${bad[2].split('\n').filter(Boolean).map(issue).join('; ')}. Perbaiki isiannya lalu coba lagi.`;
  const gone = NOT_FOUND.exec(message);
  if (gone) return `Alat ${gone[1]} tidak tersedia untuk akun ini. Alat mengikuti hak akses di website dan izin Tulis di Akun Saya.`;
  return message;
}
