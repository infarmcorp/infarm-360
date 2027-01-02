/**
 * BACKUP PENUH (non-destruktif) — salin SELURUH database ke file JSON.
 *
 * AMAN: skrip ini HANYA MEMBACA. Tidak mengubah/menghapus apa pun di database.
 * Boleh dijalankan kapan saja, sesering apa pun.
 *
 * Cara pakai:
 *   npm install --no-save pg
 *   node scripts/backup.mjs
 *   npm uninstall --no-save pg
 *
 * Hasil → backups/backup-<timestamp>/
 *   ├── _manifest.json              (ringkasan: tanggal + jumlah baris per tabel)
 *   ├── <tabel>.json                (semua tabel publik)
 *   ├── auth.users.json             (akun login + sandi TER-HASH)
 *   └── auth.identities.json        (kaitan akun ↔ email/provider)
 *
 * Folder backups/ sudah di-gitignore → dump berisi data pegawai mentah TIDAK
 * akan ter-commit ke GitHub. Pulihkan dengan: node scripts/restore.mjs <folder>
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import pg from 'pg';

// Tabel sistem Auth (akun login). Disertakan agar restore memulihkan login + sandi.
const AUTH_TABLES = ['users', 'identities'];

// Sumber koneksi: env proses (GitHub Actions — workflow backup terjadwal) → fallback .env.local (laptop).
// Tanda kutip pembungkus dibuang: nilai yang disalin dari .env.local ("postgresql://…") ke GitHub
// Secrets ikut membawa kutipnya → host terbaca salah (ENOTFOUND).
let url = process.env.SUPABASE_DB_URL?.trim().replace(/^["']|["']$/g, '');
if (!url) {
  let env = '';
  try { env = readFileSync('.env.local', 'utf8'); } catch { /* tak ada .env.local */ }
  url = env.split(/\r?\n/).find((l) => l.startsWith('SUPABASE_DB_URL='))
    ?.slice('SUPABASE_DB_URL='.length).trim().replace(/^["']|["']$/g, '');
}
if (!url) { console.error('❌ SUPABASE_DB_URL tidak ditemukan (env proses / .env.local)'); process.exit(1); }

// Tanggal & waktu disimpan persis seperti di database. Bawaan `pg` mengubahnya menjadi jam komputer: tanggal mundur
// sehari bila backup dibuat di laptop WIB, dan pecahan detiknya terpotong.
const { DATE, TIMESTAMP, TIMESTAMPTZ } = pg.types.builtins;
for (const t of [DATE, TIMESTAMP, TIMESTAMPTZ]) pg.types.setTypeParser(t, (v) => v);

const client = new pg.Client({ connectionString: url });
await client.connect();
// Satu potret: semua tabel dibaca pada keadaan yang sama walau pegawai sedang mengisi. Hanya baca.
await client.query('begin isolation level repeatable read read only');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = `backups/backup-${stamp}`;
mkdirSync(dir, { recursive: true });
console.log(`\n📦 BACKUP → ${dir}\n`);

const manifest = { createdAt: new Date().toISOString(), tables: {} };
let total = 0;

async function dump(label, sql) {
  const { rows } = await client.query(sql);
  writeFileSync(`${dir}/${label}.json`, JSON.stringify(rows, null, 2));
  manifest.tables[label] = rows.length;
  total += rows.length;
  console.log(`  ✓ ${label.padEnd(34)} ${rows.length} baris`);
}

// Tabel publik ditemukan otomatis dari DB — tabel dari migrasi baru (page_grants, dll.)
// ikut ter-backup tanpa perlu memperbarui skrip ini.
const { rows: found } = await client.query(
  `select table_name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`);
const tables = found.map((r) => r.table_name);

console.log('Tabel aplikasi:');
for (const t of tables) await dump(t, `select * from public."${t}"`);

console.log('\nAkun login (Auth):');
for (const t of AUTH_TABLES) await dump(`auth.${t}`, `select * from auth.${t}`);

writeFileSync(`${dir}/_manifest.json`, JSON.stringify(manifest, null, 2));
await client.query('commit');
await client.end();

console.log(`\n✅ Backup selesai — ${total} baris dari ${Object.keys(manifest.tables).length} tabel.`);
console.log(`   Tersimpan di: ${dir}`);
console.log(`   Pulihkan (bila perlu): node scripts/restore.mjs ${dir} PULIHKAN\n`);
