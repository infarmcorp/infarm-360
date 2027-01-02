/**
 * Bagian restore yang tak menyentuh database (diuji di tests/restore-plan.test.ts): memeriksa isi folder backup,
 * memilih & mengurutkan tabel, dan mengenali database tujuan. Dipakai scripts/restore.mjs.
 *
 * TIDAK ADA daftar tabel di sini. Daftarnya selalu dari `_manifest.json`, jadi tabel dari migrasi baru otomatis ikut.
 */
const PROD_REF = 'beajoczjpywozavatzmf';
const LABEL = /^(auth\.)?[A-Za-z_][A-Za-z0-9_]*$/;

/** Nama di manifest → nama lengkap; tabel publik ditulis tanpa skema. */
export const qualify = (label) => (label.includes('.') ? label : `public.${label}`);
export const quoteIdent = (s) => `"${String(s).replace(/"/g, '""')}"`;
export const quoteTable = (qualified) => qualified.split('.').map(quoteIdent).join('.');

/** Tabel yang dipulihkan = SEMUA isi manifest (kecuali akun login bila --no-auth). */
export function tablesToRestore(manifest, { skipAuth = false } = {}) {
  return Object.keys(manifest?.tables ?? {}).filter((t) => !(skipAuth && t.startsWith('auth.')));
}

/**
 * Periksa folder backup SEBELUM menyentuh database. `read(label)` mengembalikan isi <label>.json (teks) atau null
 * bila tak ada; `files` = nama semua berkas .json di folder. Semua masalah dikumpulkan, bukan hanya yang pertama.
 */
export function checkBackup({ manifest, files, read, skipAuth = false }) {
  const errors = [];
  const data = new Map();
  const labels = tablesToRestore(manifest, { skipAuth });
  if (!labels.length) errors.push('_manifest.json tidak memuat daftar tabel.');
  if (!skipAuth) {
    for (const t of ['auth.users', 'auth.identities']) {
      if (!labels.includes(t)) errors.push(`${t} tidak ada di manifest. Pakai --no-auth bila akun login memang tidak dipulihkan.`);
    }
  }
  for (const label of labels) {
    if (!LABEL.test(label)) { errors.push(`Nama tabel tidak wajar di manifest: "${label}"`); continue; }
    const text = read(label);
    if (text == null) { errors.push(`${label}.json hilang dari folder backup.`); continue; }
    let rows;
    try { rows = JSON.parse(text); } catch { errors.push(`${label}.json rusak (bukan JSON yang utuh).`); continue; }
    if (!Array.isArray(rows)) { errors.push(`${label}.json tidak berisi daftar baris.`); continue; }
    const want = manifest.tables[label];
    if (rows.length !== want) { errors.push(`${label}.json berisi ${rows.length} baris, manifest mencatat ${want}.`); continue; }
    data.set(label, rows);
  }
  const known = new Set([...Object.keys(manifest?.tables ?? {}), '_manifest']);
  for (const f of files) {
    const name = f.replace(/\.json$/, '');
    if (!known.has(name)) errors.push(`${f} ada di folder tetapi tidak tercatat di manifest.`);
  }
  return { errors, data };
}

/**
 * Urutkan induk → anak dari relasi database tujuan (`fks`: { child, parent } bernama lengkap). Relasi ke tabel
 * sendiri atau ke tabel di luar daftar diabaikan. `cyclic` = tabel yang saling merujuk sehingga tak bisa diurutkan.
 */
export function orderTables(tables, fks) {
  const inSet = new Set(tables);
  const parents = new Map(tables.map((t) => [t, new Set()]));
  for (const { child, parent } of fks) {
    if (child !== parent && inSet.has(child) && inSet.has(parent)) parents.get(child).add(parent);
  }
  const order = [];
  const done = new Set();
  let left = [...tables].sort();
  while (left.length) {
    const ready = left.filter((t) => [...parents.get(t)].every((p) => done.has(p)));
    if (!ready.length) return { order: [...order, ...left], cyclic: left };
    ready.forEach((t) => { order.push(t); done.add(t); });
    left = left.filter((t) => !done.has(t));
  }
  return { order, cyclic: [] };
}

/** Kolom yang ada di baris mana pun (bukan hanya baris pertama), dan kolom berisi yang tak dikenal database tujuan. */
export function splitColumns(rows, targetCols) {
  const seen = new Set();
  const filled = new Set();
  for (const r of rows) for (const [k, v] of Object.entries(r)) { seen.add(k); if (v !== null) filled.add(k); }
  const known = new Set(targetCols.map((c) => c.name));
  const writable = new Set(targetCols.filter((c) => !c.generated).map((c) => c.name));
  return {
    use: [...seen].filter((k) => writable.has(k)),
    lost: [...filled].filter((k) => !known.has(k)),
  };
}

/**
 * Backup lama menyimpan kolom tanggal (tanpa jam) sebagai waktu UTC: 1 Juli di laptop WIB tertulis
 * "2026-06-30T17:00:00.000Z". Kembalikan ke tanggal kalender aslinya; nilai lain apa adanya.
 */
export function fixDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return new Date(d.getTime() + 12 * 3600_000).toISOString().slice(0, 10);
}

/** Keterangan database tujuan untuk ditampilkan. Sandi TIDAK PERNAH ikut. */
export function describeTarget(url) {
  const u = new URL(url);
  const ref = /^db\.([a-z0-9]+)\.supabase\./.exec(u.hostname)?.[1]
    ?? /^postgres\.([a-z0-9]+)$/.exec(decodeURIComponent(u.username))?.[1] ?? null;
  return {
    host: `${u.hostname}:${u.port || 5432}`, database: u.pathname.slice(1) || 'postgres', ref,
    production: ref === PROD_REF || url.includes(PROD_REF),
  };
}
