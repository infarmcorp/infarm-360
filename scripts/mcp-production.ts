/**
 * KONEKSI CLAUDE DI PRODUCTION — pendaftaran client & pemeriksaan pagar token (rencana uji coba di website live, pemilik 2026-12-30).
 * Berbeda dengan scripts/mcp-staging.ts: TIDAK menyentuh data pegawai, laporan, atau rencana. Satu-satunya yang dibuat = akun uji
 * sementara (Auth + baris employees, divisi MCPTEST, peran Pegawai) dan client OAuth uji, keduanya dihapus di akhir (juga bila gagal).
 *
 *   npx tsx scripts/mcp-production.ts daftar --env <file>        daftarkan client "Claude" (sekali), cetak isi env Vercel
 *   npx tsx scripts/mcp-production.ts cek --env <file> --ya      alur OAuth + pagar database dengan akun uji sementara
 *
 * <file> = berkas env berisi NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY project tujuan
 * (jangan di-commit). Prasyarat: migrasi 0067–0072 + 0076 dan OAuth Server menyala (Authorization Path /oauth/consent, DCR mati).
 * Pembatas uji coba = blokir per pegawai (0076): sebelum MCP_ENABLED dinyalakan, jalankan mcp-production-cek.sql bagian C.
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { CLAUDE_CALLBACKS } from '../lib/mcp/config';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const envFile = arg('--env');
if (!envFile) throw new Error('Sebutkan berkas env: --env <file>');
for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*?)"?\s*$/);
  if (m && ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'].includes(m[1])) process.env[m[1]] = m[2];
}
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
if (!URL_ || !ANON || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error(`${envFile} belum berisi alamat & kunci Supabase.`);
console.log(`Project: ${new URL(URL_).hostname}`);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);

let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) fail++;
  console.log(`${ok ? 'LULUS' : 'GAGAL'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`);
}

async function daftar() {
  const { data, error } = await admin.auth.admin.oauth.listClients();
  if (error) throw new Error(`OAuth Server belum menyala? ${error.message}`);
  let c = (data?.clients ?? []).find((x) => x.client_name === 'Claude');
  if (!c) {
    const made = await admin.auth.admin.oauth.createClient({ client_name: 'Claude', redirect_uris: CLAUDE_CALLBACKS, token_endpoint_auth_method: 'none' });
    if (made.error || !made.data) throw new Error(made.error?.message ?? 'gagal membuat client');
    c = made.data;
  }
  console.log('\nIsi di Vercel (scope Production), lalu redeploy:');
  console.log('MCP_ENABLED=true');
  console.log(`MCP_CLIENT_IDS=${c.client_id}`);
  console.log('\nSEBELUM redeploy: jalankan scripts/mcp-production-cek.sql bagian C (blokir semua kecuali peserta).');
}

async function cek() {
  if (!process.argv.includes('--ya')) throw new Error('Tambahkan --ya: pemeriksaan membuat akun uji sementara (dihapus di akhir).');
  const stamp = Date.now(), code = `MCPTEST-${stamp}`, email = `mcptest.${stamp}@infarm.test`;
  const password = randomBytes(18).toString('base64url') + 'aA1!';
  let userId = '', clientId = '';
  try {
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const ins = await admin.from('employees').upsert({ id: userId, emp_code: code, name: 'MCP Uji Sementara', dept: 'MCPTEST', role: 'employee', is_active: true });
    if (ins.error) throw ins.error;
    const c = await admin.auth.admin.oauth.createClient({ client_name: 'MCPTEST', redirect_uris: [CLAUDE_CALLBACKS[0]], token_endpoint_auth_method: 'none' });
    if (c.error || !c.data) throw c.error ?? new Error('client uji gagal dibuat — OAuth Server sudah menyala?');
    clientId = c.data.client_id;

    const sess = createClient(URL_, ANON, opts);
    const login = await sess.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;

    const verifier = randomBytes(32).toString('base64url');
    const q = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: CLAUDE_CALLBACKS[0], state: 's', scope: 'email',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    });
    const a = await fetch(`${URL_}/auth/v1/oauth/authorize?${q}`, { redirect: 'manual' });
    const loc = a.headers.get('location') ?? '';
    check('Supabase mengarahkan ke /oauth/consent', /\/oauth\/consent\?/.test(loc), `${a.status} ${loc || (await a.text())}`);
    const authId = loc ? new URL(loc).searchParams.get('authorization_id') : null;
    if (!authId) throw new Error('authorization_id tidak ada');
    const det = await sess.auth.oauth.getAuthorizationDetails(authId);
    if (det.error) throw det.error;
    const ok = await sess.auth.oauth.approveAuthorization(authId, { skipBrowserRedirect: true });
    if (ok.error || !ok.data) throw ok.error ?? new Error('persetujuan gagal');
    const authCode = new URL(ok.data.redirect_url).searchParams.get('code')!;
    const t = await fetch(`${URL_}/auth/v1/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: authCode, redirect_uri: CLAUDE_CALLBACKS[0], client_id: clientId, code_verifier: verifier }),
    });
    const tok = await t.json() as { access_token?: string; refresh_token?: string };
    check('Kode ditukar menjadi token', !!tok.access_token && !!tok.refresh_token, String(t.status));
    if (!tok.access_token) return;

    // --- Pagar database (0067): token yang sama langsung ke Supabase harus ditolak di SEMUA tabel ---
    const direct = createClient(URL_, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${tok.access_token}` } } });
    const spec = await fetch(`${URL_}/rest/v1/`, { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` } });
    const defs = Object.keys(((await spec.json()) as { definitions?: object }).definitions ?? {});
    const readable = async (db: typeof direct) => (await Promise.all(defs.map(async (n) => ((await db.from(n).select('*').limit(1)).data?.length ? n : '')))).filter(Boolean);
    const [leaked, normal] = await Promise.all([readable(direct), readable(sess)]);
    check(`Token DITOLAK membaca ${defs.length} tabel`, defs.length > 0 && leaked.length === 0, leaked.join(', ') || 'daftar tabel kosong');
    check(`Sesi login biasa akun yang sama tetap membaca ${normal.length} tabel (kontrol)`, normal.length > 3, normal.join(', '));
    const upd = await direct.from('employees').update({ name: 'DIUBAH' }).eq('id', userId).select('id');
    check('Token DITOLAK menulis', !!upd.error || upd.data.length === 0);
    const rpc = await direct.rpc('period_activate', { p_period: userId });
    check('Token DITOLAK memanggil fungsi database', !!rpc.error);
    const H = { apikey: ANON, Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' };
    const pw = await fetch(`${URL_}/auth/v1/user`, { method: 'PUT', headers: H, body: JSON.stringify({ password: password + 'x' }) });
    check('Token DITOLAK mengganti sandi', !pw.ok, String(pw.status));

    // --- Alat MCP lewat handler yang sama dengan build; pembatas uji coba = blokir (0076) ---
    Object.assign(process.env, { MCP_ENABLED: 'true', MCP_CLIENT_IDS: clientId });
    const { POST } = await import('../app/api/mcp/route');
    const call = (token: string) => POST(new Request('http://localhost/api/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'daftar_kuartal', arguments: {} } }),
    }));
    const b = await admin.from('mcp_access').upsert({ employee_id: userId, blocked_at: new Date().toISOString(), can_write: false });
    if (b.error) throw new Error(`Gagal memblokir akun uji: ${b.error.message} — migrasi 0076 sudah dijalankan?`);
    check('Pegawai yang diblokir ditolak (403)', (await call(tok.access_token)).status === 403);
    await admin.from('mcp_access').update({ blocked_at: null }).eq('employee_id', userId);
    const r = await call(tok.access_token);
    check('Pegawai yang tidak diblokir: alat menjawab', r.status === 200, `${r.status} ${(await r.text()).slice(0, 200)} — 503 berarti migrasi 0068/0076 belum dijalankan`);
    check('Token login website biasa DITOLAK alat MCP', (await call(login.data.session!.access_token)).status === 401);

    // --- Putus akses ---
    const rv = await sess.auth.oauth.revokeGrant({ clientId });
    check('Akses bisa diputus', !rv.error, rv.error?.message);
    check('Sesudah diputus alat MCP menolak', (await call(tok.access_token)).status === 401);
    const rf = await fetch(`${URL_}/auth/v1/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token ?? '', client_id: clientId }),
    });
    check('Sesudah diputus token tak bisa diperpanjang', !rf.ok, String(rf.status));
  } finally {
    if (clientId) await admin.auth.admin.oauth.deleteClient(clientId);
    if (userId) {
      await admin.from('mcp_usage').delete().eq('employee_id', userId);
      await admin.from('mcp_access').delete().eq('employee_id', userId);
      await admin.from('employees').delete().eq('id', userId);
      await admin.auth.admin.deleteUser(userId);
    }
    const left = await admin.from('employees').select('id').like('emp_code', 'MCPTEST-%');
    console.log(left.data?.length ? `PERHATIAN: masih ada ${left.data.length} akun MCPTEST — hapus manual.` : '(akun & client uji dihapus)');
  }
}

const cmd = process.argv[2];
(cmd === 'daftar' ? daftar() : cmd === 'cek' ? cek() : Promise.reject(new Error('Pakai: daftar | cek')))
  .then(() => { if (fail) { console.log(`${fail} GAGAL — jangan nyalakan konektor.`); process.exitCode = 1; } else if (cmd === 'cek') console.log('Semua LULUS.'); })
  .catch((e) => { console.error('BERHENTI:', e?.message ?? e); process.exitCode = 1; });
