/**
 * RESTORE PENUH dari folder backup → memasukkan kembali data ke database.
 *
 * ⚠️ BERISIKO — skrip ini MENULIS ke database di SUPABASE_DB_URL (.env.local). Jalankan HANYA saat benar-benar
 * perlu memulihkan (data hilang/rusak). Salah pakai bisa menimpa data yang ada.
 *
 * Yang dipulihkan = SEMUA tabel di `_manifest.json` (tanpa daftar tetap, jadi tabel baru otomatis ikut).
 * Baris dengan Primary Key sama di-UPDATE, baris yang hilang dimunculkan lagi, baris yang ADA di database tapi
 * TIDAK ada di backup dibiarkan. Semuanya SATU transaksi:
 *   1. Periksa dulu, belum menulis apa pun: berkas hilang/rusak, jumlah baris beda dari manifest, tabel atau kolom
 *      yang tak ada di database tujuan → berhenti.
 *   2. Muat data. Trigger & relasi dimatikan sementara (session_replication_role); bila tak diizinkan, urutan
 *      induk → anak dari relasi database + trigger tabel dimatikan satu per satu.
 *   3. Cocokkan: setiap baris backup harus ada di database dengan isi yang sama. Kurang satu pun → rollback.
 *
 * Cara pakai:
 *   npm install --no-save pg
 *   node scripts/restore.mjs backups/backup-<timestamp> PULIHKAN
 *   npm uninstall --no-save pg
 *
 * Argumen:
 *   <folder>     wajib — folder hasil backup
 *   PULIHKAN     wajib — konfirmasi (cegah jalan tak sengaja)
 *   --no-auth    opsional — lewati akun login (auth.users/identities); hanya data app
 *   --abaikan-kolom-hilang   opsional — tetap jalan walau ada kolom backup yang sudah tak ada di database tujuan
 *
 * Kode keluar: 0 = berhasil & cocok, 1 = gagal (database tak berubah).
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import pg from 'pg';
import {
  checkBackup, describeTarget, fixDate, orderTables, qualify, quoteIdent, quoteTable, splitColumns,
} from './lib/restore-plan.mjs';

const BATCH = 500;
const fail = (title, lines = []) => {
  console.error(`\n❌ ${title}`);
  lines.forEach((l) => console.error(`   - ${l}`));
  process.exit(1);
};

const [, , dir, confirm, ...flags] = process.argv;
const KNOWN_FLAGS = ['--no-auth', '--abaikan-kolom-hilang'];
const skipAuth = flags.includes('--no-auth');
const ignoreLostColumns = flags.includes('--abaikan-kolom-hilang');

if (!dir) fail('Sebutkan folder backup. Contoh:\n   node scripts/restore.mjs backups/backup-2026-06-25T... PULIHKAN');
if (confirm !== 'PULIHKAN') fail('Tambahkan kata konfirmasi PULIHKAN setelah nama folder (cegah jalan tak sengaja).');
const unknownFlag = flags.find((f) => !KNOWN_FLAGS.includes(f));
if (unknownFlag) fail(`Pilihan "${unknownFlag}" tak dikenal. Yang ada: ${KNOWN_FLAGS.join(', ')}.`);
if (!existsSync(`${dir}/_manifest.json`)) fail(`${dir}/_manifest.json tak ditemukan — pastikan folder backup benar.`);

// ── 1a. Periksa folder backup ────────────────────────────────────────────────
let manifest;
try { manifest = JSON.parse(readFileSync(`${dir}/_manifest.json`, 'utf8')); } catch { fail('_manifest.json rusak.'); }
const { errors, data } = checkBackup({
  manifest, skipAuth,
  files: readdirSync(dir).filter((f) => f.endsWith('.json')),
  read: (label) => (existsSync(`${dir}/${label}.json`) ? readFileSync(`${dir}/${label}.json`, 'utf8') : null),
});
if (errors.length) fail('Backup tidak lengkap — restore dibatalkan, database tidak disentuh.', errors);

const env = readFileSync('.env.local', 'utf8');
const url = env.split(/\r?\n/).find((l) => l.startsWith('SUPABASE_DB_URL='))
  ?.slice('SUPABASE_DB_URL='.length).trim().replace(/^["']|["']$/g, '');
if (!url) fail('SUPABASE_DB_URL tidak ditemukan di .env.local');
let target;
try { target = describeTarget(url); } catch { fail('SUPABASE_DB_URL di .env.local bukan alamat database yang benar.'); }

const total = [...data.values()].reduce((s, r) => s + r.length, 0);
console.log(`\n♻️  RESTORE dari ${dir}${skipAuth ? ' (TANPA akun login)' : ''}`);
console.log(`   Backup dibuat : ${manifest.createdAt ?? '(tak tercatat)'} — ${data.size} tabel, ${total} baris`);
console.log(`   Tujuan        : ${target.production ? '⚠️  PRODUCTION' : 'bukan production'}${target.ref ? ` — project ${target.ref}` : ''}`);
console.log(`   Alamat        : ${target.host} / database ${target.database}\n`);

const client = new pg.Client({ connectionString: url });
try { await client.connect(); } catch (e) { fail(`Tidak bisa tersambung ke database tujuan: ${e.message}`); }
const q = async (sql, params) => (await client.query(sql, params)).rows;

/** Hitung baris backup yang benar-benar ada di tabel dengan isi yang sama (dicocokkan lewat Primary Key). */
async function countMatching(t, rows) {
  const same = t.use.filter((c) => t.types[c] !== 'json').map((c) => `d.${quoteIdent(c)} is not distinct from s.${quoteIdent(c)}`);
  let n = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const [r] = await q(
      `select count(*)::int as n from jsonb_populate_recordset(null::${t.sql}, $1::jsonb) s
         join ${t.sql} d on ${t.pk.map((c) => `d.${quoteIdent(c)} = s.${quoteIdent(c)}`).join(' and ')}
        where ${same.join(' and ')}`, [JSON.stringify(rows.slice(i, i + BATCH))]);
    n += r.n;
  }
  return n;
}

class Problem extends Error { constructor(title, lines = []) { super(title); this.lines = lines; } }

try {
  await client.query('begin');

  // ── 1b. Periksa database tujuan ────────────────────────────────────────────
  const problems = [];
  const tables = new Map();
  for (const [label, rows] of data) {
    const name = qualify(label);
    const sql = quoteTable(name);
    const [{ oid }] = await q('select to_regclass($1)::oid as oid', [sql]);
    if (!oid) { problems.push(`Tabel ${label} tidak ada di database tujuan — jalankan dulu semua migrasi di sana.`); continue; }
    const cols = await q(
      `select a.attname as name, format_type(a.atttypid, null) as type, a.attgenerated <> '' as generated, a.attidentity as identity
         from pg_attribute a where a.attrelid = $1 and a.attnum > 0 and not a.attisdropped`, [oid]);
    const pk = (await q(
      `select a.attname as name from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indrelid = $1 and i.indisprimary`, [oid])).map((r) => r.name);
    if (rows.length && !pk.length) problems.push(`Tabel ${label} tidak punya Primary Key — hasilnya tak bisa dicocokkan.`);
    const { use, lost } = splitColumns(rows, cols);
    if (lost.length) {
      const text = `Kolom ${label}.${lost.join(', ')} berisi data di backup tetapi tidak ada di database tujuan.`;
      if (ignoreLostColumns) console.log(`  ⚠ ${text} Diabaikan atas permintaan.`);
      else problems.push(`${text} Jalankan migrasi yang kurang, atau tambahkan --abaikan-kolom-hilang.`);
    }
    for (const c of cols) if (c.type === 'date') rows.forEach((r) => { if (c.name in r) r[c.name] = fixDate(r[c.name]); });
    tables.set(name, { label, sql, oid, pk, use, rows, cols, types: Object.fromEntries(cols.map((c) => [c.name, c.type])) });
  }
  if (problems.length) throw new Problem('Database tujuan tidak cocok dengan backup.', problems);

  const extra = (await q(`select tablename from pg_tables where schemaname = 'public' order by 1`))
    .map((r) => r.tablename).filter((t) => !tables.has(`public.${t}`));
  if (extra.length) console.log(`  ℹ️  Ada di database tetapi tidak di backup (tidak disentuh): ${extra.join(', ')}\n`);

  const fks = await q(
    `select k.conname, cn.nspname || '.' || c.relname as child, pn.nspname || '.' || p.relname as parent,
            (select array_agg(a.attname::text order by x.i) from unnest(k.conkey) with ordinality x(n, i) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = x.n) as child_cols,
            (select array_agg(a.attname::text order by x.i) from unnest(k.confkey) with ordinality x(n, i) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = x.n) as parent_cols
       from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace cn on cn.oid = c.relnamespace
       join pg_class p on p.oid = k.confrelid join pg_namespace pn on pn.oid = p.relnamespace
      where k.contype = 'f'`);
  const { order, cyclic } = orderTables([...tables.keys()], fks);

  // ── 2. Muat data ───────────────────────────────────────────────────────────
  // SAVEPOINT: di PostgreSQL satu perintah yang ditolak membatalkan seluruh transaksi, jadi percobaan ini dipagari.
  const paused = [];
  await client.query('savepoint replica');
  try {
    await client.query(`set local session_replication_role = 'replica'`);
  } catch {
    await client.query('rollback to savepoint replica');
    console.log('  ⚠ session_replication_role tidak diizinkan — memakai urutan induk → anak dan mematikan trigger per tabel.');
    if (cyclic.length) throw new Problem('Tabel berikut saling merujuk sehingga tak bisa diurutkan tanpa session_replication_role.', cyclic);
    // Tanpa ini trigger ikut menulis (mis. riwayat laporan) dan mengubah nilai yang sedang dipulihkan.
    for (const t of tables.values()) {
      const trg = await q(`select tgname, tgenabled from pg_trigger where tgrelid = $1 and not tgisinternal and tgenabled in ('O', 'A')`, [t.oid]);
      for (const { tgname, tgenabled } of trg) {
        await client.query(`alter table ${t.sql} disable trigger ${quoteIdent(tgname)}`);
        paused.push([t.sql, tgname, tgenabled === 'A' ? 'always ' : '']);
      }
    }
  }

  for (const name of order) {
    const t = tables.get(name);
    if (!t.rows.length) { console.log(`  · ${t.label.padEnd(34)} 0 baris`); continue; }
    const cols = t.use.map(quoteIdent).join(', ');
    const updatable = t.use.filter((c) => !t.pk.includes(c)).map(quoteIdent);
    const overriding = t.cols.some((c) => c.identity === 'a') ? 'overriding system value' : '';
    const onConflict = updatable.length ? `do update set ${updatable.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'do nothing';
    for (let i = 0; i < t.rows.length; i += BATCH) {
      try {
        await client.query(
          `insert into ${t.sql} (${cols}) ${overriding} select ${cols} from jsonb_populate_recordset(null::${t.sql}, $1::jsonb)
             on conflict (${t.pk.map(quoteIdent).join(', ')}) ${onConflict}`, [JSON.stringify(t.rows.slice(i, i + BATCH))]);
      } catch (e) { throw new Problem(`Gagal memuat ${t.label}: ${e.message}`); }
    }
    console.log(`  ✓ ${t.label.padEnd(34)} ${t.rows.length} baris dimuat`);
  }
  // Setiap trigger dikembalikan ke keadaan semula.
  for (const [sql, tg, always] of paused) await client.query(`alter table ${sql} enable ${always}trigger ${quoteIdent(tg)}`);

  // ── 3. Cocokkan ────────────────────────────────────────────────────────────
  const short = [];
  for (const name of order) {
    const t = tables.get(name);
    if (!t.rows.length) continue;
    const found = await countMatching(t, t.rows);
    if (found !== t.rows.length) short.push(`${t.label}: ${t.rows.length} baris di backup, hanya ${found} yang cocok di database.`);
  }
  if (short.length) throw new Problem('Hasil restore tidak lengkap.', short);

  // Relasi yang menggantung (induknya tak ada) tak dihitung gagal: bisa memang begitu di backup, atau akibat --no-auth.
  for (const fk of fks) {
    const t = tables.get(fk.child);
    if (!t?.rows.length) continue;
    const on = fk.child_cols.map((c, i) => `p.${quoteIdent(fk.parent_cols[i])} = d.${quoteIdent(c)}`).join(' and ');
    const filled = fk.child_cols.map((c) => `d.${quoteIdent(c)} is not null`).join(' and ');
    const [{ n }] = await q(`select count(*)::int as n from ${t.sql} d where ${filled} and not exists (select 1 from ${quoteTable(fk.parent)} p where ${on})`);
    if (n) console.log(`  ⚠ ${n} baris ${t.label} merujuk ${fk.parent} yang tidak ada. Periksa setelah restore.`);
  }

  // Nomor urut otomatis dilanjutkan dari nomor terbesar, supaya baris baru tidak bentrok. Hanya pernah dinaikkan.
  for (const t of tables.values()) {
    for (const c of t.cols) {
      const [{ seq }] = await q('select pg_get_serial_sequence($1, $2) as seq', [t.sql, c.name]);
      if (!seq) continue;
      const [{ top }] = await q(`select max(${quoteIdent(c.name)})::text as top from ${t.sql}`);
      if (top == null) continue;
      const [{ now }] = await q(`select setval($1::regclass, greatest($2::bigint, (select last_value from ${seq})))::text as now`, [seq, top]);
      console.log(`  ↻ nomor urut ${t.label}.${c.name} dilanjutkan dari ${now}`);
    }
  }

  await client.query('commit');
  console.log(`\n✅ Restore selesai — ${total} baris dari ${tables.size} tabel dipulihkan dan sudah dicocokkan.`);
} catch (e) {
  await client.query('rollback').catch(() => {});
  console.error(`\n❌ GAGAL — ${e.message}`);
  (e.lines ?? []).forEach((l) => console.error(`   - ${l}`));
  console.error('   Semua perubahan dibatalkan (rollback). Database tak berubah.');
  process.exitCode = 1;
} finally {
  await client.end();
}
