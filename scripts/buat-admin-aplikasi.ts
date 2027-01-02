/**
 * Akun Administrator Sistem (0078): login Google saja, tanpa sandi, tidak tampil di daftar pegawai. Jalankan SESUDAH migrasi 0078.
 *   npx tsx scripts/buat-admin-aplikasi.ts --env .env.staging --email <gmail>               buat / perbaiki akun
 *   npx tsx scripts/buat-admin-aplikasi.ts --env <berkas> --email <gmail> --production      wajib untuk website live
 *   npx tsx scripts/buat-admin-aplikasi.ts --env .env.staging --email <gmail> --nonaktif    kunci akun (mis. Gmail dibobol)
 * Repo publik: jangan tulis email atau kunci di berkas ini. Aman dijalankan ulang.
 */
import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';
import { APP_ADMIN_NAME, APP_ADMIN_SECTION } from '../lib/auth/roles';

const PRODUCTION_REF = 'beajoczjpywozavatzmf';
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (k: string) => process.argv.includes(k);

async function main() {
  const file = arg('--env'), email = arg('--email')?.trim().toLowerCase();
  if (!file || !email || !/^[^@\s]+@gmail\.com$/.test(email)) throw new Error('Pakai: --env <berkas> --email <alamat Gmail>');
  const env = Object.fromEntries(readFileSync(file, 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter((m) => m !== null).map((m) => [m[1], m[2]]));
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const ref = new URL(url).hostname.split('.')[0];
  if ((ref === PRODUCTION_REF) !== has('--production')) throw new Error(`BATAL: ${file} mengarah ke ${ref}; --production hanya dan wajib untuk website live.`);
  const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  const { error: mig } = await db.rpc('is_app_admin');
  if (mig) throw new Error('BATAL: migrasi 0078 belum dijalankan di database ini.');

  let userId: string | undefined;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    userId ??= data.users.find((u) => u.email?.toLowerCase() === email)?.id;
    if (userId || data.users.length < 200) break;
  }
  if (userId) {
    const { data: e, error } = await db.from('employees').select('hrd_sections').eq('id', userId).maybeSingle();
    if (error) throw error;
    if (e && !e.hrd_sections?.includes(APP_ADMIN_SECTION)) throw new Error('BATAL: Gmail ini dipakai akun pegawai. Ganti email pegawai itu di Kelola Pegawai dulu.');
  }

  if (has('--nonaktif')) {
    if (!userId) throw new Error('Akun tidak ditemukan.');
    const off = await db.from('employees').update({ is_active: false }).eq('id', userId);
    if (off.error) throw off.error;
    const ban = await db.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
    if (ban.error) throw ban.error;
    console.log(`Administrator Sistem dikunci di ${ref}.`);
    return;
  }

  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true }); // tanpa sandi
    if (error) throw error;
    userId = data.user.id;
  } else {
    const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: 'none' });
    if (error) throw error;
  }
  // Divisi HRD-GA: syarat pemegang izin HRD (isHrdDept). is_external: dikecualikan dari penilaian, KPI, dashboard, Claude.
  const { error: eErr } = await db.from('employees').upsert({
    id: userId, emp_code: 'ADMIN-SISTEM', name: APP_ADMIN_NAME, dept: 'HRD-GA', role: 'employee',
    is_hrd_admin: true, is_external: true, is_active: true, hrd_sections: [APP_ADMIN_SECTION],
  }, { onConflict: 'id' });
  if (eErr) throw eErr;
  // Review & Finalisasi: lihat saja, semua pegawai.
  const del = await db.from('page_grants').delete().eq('employee_id', userId);
  if (del.error) throw del.error;
  const grant = await db.from('page_grants').insert({ employee_id: userId, section: 'review', scope: 'all', scopes: ['all'], can_edit: false, can_finalize: false });
  if (grant.error) throw grant.error;
  console.log(`Administrator Sistem siap di ${ref}. Masuk lewat tombol Google di halaman login.`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
