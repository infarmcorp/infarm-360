/**
 * Ganti sandi akun contoh (lib/auth/demo-users.ts) yang sudah ada — STAGING SAJA.
 *   npx tsx scripts/ganti-sandi-contoh.ts           tampilkan akun yang akan diganti, tanpa mengubah apa pun
 *   npx tsx scripts/ganti-sandi-contoh.ts --apply   ganti sandinya menjadi SEED_DEMO_PASSWORD
 * Membaca .env.staging (bila ada) atau .env.local. Akun di luar daftar contoh tidak disentuh. Sandi tidak dicetak.
 */
import { existsSync, readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';
import { DEMO_USERS } from '../lib/auth/demo-users';
import { demoPassword, envFrom, stagingOnly } from './lib/demo-accounts';

async function main() {
  const file = existsSync('.env.staging') ? '.env.staging' : '.env.local';
  const env = envFrom(readFileSync(file, 'utf8'));
  const url = stagingOnly(env.NEXT_PUBLIC_SUPABASE_URL);
  const password = demoPassword({ SEED_DEMO_PASSWORD: env.SEED_DEMO_PASSWORD ?? process.env.SEED_DEMO_PASSWORD });
  const apply = process.argv.includes('--apply');
  const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  const demo = new Set(DEMO_USERS.map((u) => u.email));
  const found: { id: string; email: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) if (u.email && demo.has(u.email.toLowerCase())) found.push({ id: u.id, email: u.email });
    if (data.users.length < 200) break;
  }
  console.log(`Staging (${file}): ${found.length} dari ${demo.size} akun contoh ditemukan.`);
  let failed = 0;
  for (const u of found) {
    if (!apply) { console.log(`  · ${u.email}`); continue; }
    const { error } = await db.auth.admin.updateUserById(u.id, { password });
    if (error) failed++;
    console.log(`  ${error ? '✗' : '✓'} ${u.email}${error ? ' — ' + error.message : ''}`);
  }
  if (!apply && found.length) console.log('Belum ada yang diubah. Tambahkan --apply untuk mengganti sandinya.');
  if (failed) throw new Error(`${failed} akun gagal diganti. Jalankan lagi.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
