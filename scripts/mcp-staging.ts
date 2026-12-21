/**
 * UJI KONEKSI CLAUDE (MCP) DI STAGING. Menolak dijalankan ke production.
 *   npx tsx scripts/mcp-staging.ts daftar   → daftarkan client "Claude" & "Claude HRD" (sekali), cetak isi env
 *   npx tsx scripts/mcp-staging.ts uji      → alur OAuth penuh dengan akun uji sementara + pagar database
 * Prasyarat: OAuth Server menyala (jalur /oauth/consent) dan migrasi 0067–0070. Akun & client uji dihapus di akhir.
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { CLAUDE_CALLBACKS } from '../lib/mcp/config';

for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*?)"?\s*$/);
  if (m) process.env[m[1]] = m[2];
}
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
if (!URL_ || URL_.includes('beajoczjpywozavatzmf')) throw new Error('Hanya untuk staging.');
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY!, opts);

let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) fail++;
  console.log(`${ok ? 'LULUS' : 'GAGAL'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`);
}

async function daftar() {
  const { data, error } = await admin.auth.admin.oauth.listClients();
  if (error) throw new Error(`OAuth Server belum menyala? ${error.message}`);
  console.log('MCP_ENABLED=true');
  for (const [env, client_name] of [['MCP_CLIENT_IDS', 'Claude'], ['MCP_HRD_CLIENT_IDS', 'Claude HRD']]) {
    let c = (data?.clients ?? []).find((x) => x.client_name === client_name);
    if (!c) {
      const made = await admin.auth.admin.oauth.createClient({ client_name, redirect_uris: CLAUDE_CALLBACKS, token_endpoint_auth_method: 'none' });
      if (made.error || !made.data) throw new Error(made.error?.message ?? 'gagal membuat client');
      c = made.data;
    }
    console.log(`${env}=${c.client_id}`);
  }
}

/** Uji konektor HRD: pegawai & penilaian sementara di periode aktif, dibuang di akhir. */
async function ujiHrd(userId: string, sess: typeof admin, otherToken: string) {
  let clientId = '', targetId = '', mapId = '', asmtId = '';
  try {
    const c = await admin.auth.admin.oauth.createClient({ client_name: 'MCPTEST HRD', redirect_uris: [CLAUDE_CALLBACKS[0]], token_endpoint_auth_method: 'none' });
    if (c.error || !c.data) throw c.error ?? new Error('client HRD uji gagal dibuat');
    clientId = c.data.client_id;
    process.env.MCP_HRD_CLIENT_IDS = clientId;
    const verifier = randomBytes(32).toString('base64url');
    const q = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: CLAUDE_CALLBACKS[0], state: 's', scope: 'email',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    });
    const a = await fetch(`${URL_}/auth/v1/oauth/authorize?${q}`, { redirect: 'manual' });
    const authId = new URL(a.headers.get('location')!).searchParams.get('authorization_id')!;
    const det = await sess.auth.oauth.getAuthorizationDetails(authId);
    if (det.error) throw det.error;
    const ok = await sess.auth.oauth.approveAuthorization(authId, { skipBrowserRedirect: true });
    if (ok.error || !ok.data) throw ok.error ?? new Error('persetujuan gagal');
    const t = await fetch(`${URL_}/auth/v1/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: new URL(ok.data.redirect_url).searchParams.get('code')!, redirect_uri: CLAUDE_CALLBACKS[0], client_id: clientId, code_verifier: verifier }),
    });
    const token = (await t.json() as { access_token: string }).access_token;

    const { POST } = await import('../app/api/mcp/hrd/route');
    const call = (name: string, args: object = {}, tok = token) => POST(new Request('http://localhost/api/mcp/hrd', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${tok}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }));
    check('HRD: tanpa akses konektor HRD ditolak (403)', (await call('progress_360')).status === 403);
    const g = await admin.from('mcp_access').update({ hrd_access: true, hrd_can_write: true }).eq('employee_id', userId);
    check('HRD: kolom akses ada (0070)', !g.error, g.error?.message);
    if (g.error) return;
    check('HRD: token konektor pegawai DITOLAK', (await call('progress_360', {}, otherToken)).status === 401);

    const stamp = Date.now(), code = `MCPTEST-T${stamp}`;
    const u = await admin.auth.admin.createUser({ email: `mcptest.t${stamp}@infarm.test`, password: randomBytes(18).toString('base64url') + 'aA1!', email_confirm: true });
    if (u.error) throw u.error;
    targetId = u.data.user.id;
    const ins = await admin.from('employees').upsert({ id: targetId, emp_code: code, name: 'Targetuji Sementara', dept: 'HRD-GA', role: 'employee', is_active: true });
    if (ins.error) throw ins.error;
    const ap = await admin.from('periods').select('id').eq('status', 'active').limit(1).single();
    if (ap.error) throw ap.error;
    const ind = await admin.from('indicators').select('id, culture_aspects!inner(name, period_id)').eq('culture_aspects.period_id', ap.data.id).limit(1).single();
    if (ind.error) throw ind.error;
    const aspect = (ind.data.culture_aspects as unknown as { name: string }).name;
    const m = await admin.from('mappings').insert({ period_id: ap.data.id, assessor_id: userId, target_id: targetId, relation: 'Peer', mandatory: true, is_active: true }).select('id').single();
    if (m.error) throw m.error;
    mapId = m.data.id;
    const as = await admin.from('assessments').insert({ period_id: ap.data.id, assessor_id: userId, target_id: targetId, status: 'submitted' }).select('id').single();
    if (as.error) throw as.error;
    asmtId = as.data.id;
    const sc = await admin.from('assessment_indicator_scores').insert({ assessment_id: asmtId, indicator_id: ind.data.id, rating: 4, comment: 'Targetuji selalu tepat waktu menyerahkan laporan' });
    if (sc.error) throw sc.error;

    const text = async (name: string, args: object = {}) => (await call(name, args)).text();
    check('HRD: progress menjawab', (await text('progress_360')).includes('per_divisi'));
    const list = await text('daftar_belum_diringkas');
    check('HRD: laporan uji ada di daftar, tanpa nama', list.includes(code) && !list.includes('Targetuji'), list.slice(0, 300));
    const mat = await text('bahan_ringkasan', { kode: code, jenis: 'aspek' });
    check('HRD: bahan anonim & nama disamarkan', mat.includes('[pegawai] selalu tepat waktu') && !/Targetuji|MCP Test/.test(mat), mat.slice(-400));
    const saved = await text('simpan_usulan_ringkasan', { kode: code, jenis: 'aspek', usulan: [{ kunci: aspect, ringkasan: 'Usulan uji' }] });
    const pr = await admin.from('summary_proposals').select('items').eq('employee_id', targetId);
    check('HRD: usulan tersimpan terpisah', pr.data?.[0]?.items?.[aspect] === 'Usulan uji', saved);
    const fr = await admin.from('final_reports').select('id').eq('employee_id', targetId);
    check('HRD: laporan tidak tersentuh', fr.data?.length === 0);
    const direct = createClient(URL_, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } });
    const leak = await Promise.all(['summary_proposals', 'assessments', 'assessment_indicator_scores', 'employees'].map((n) => direct.from(n).select('*').limit(1)));
    check('HRD: token DITOLAK membaca tabel langsung', leak.every((r) => !r.data?.length));
    const normal = await sess.from('summary_proposals').select('*').limit(1);
    check('HRD: sesi biasa juga tidak membaca tabel usulan', !normal.data?.length);
    await admin.from('employees').update({ role: 'employee' }).eq('id', userId);
    check('HRD: izin HRD dicabut → langsung ditolak (403)', (await call('progress_360')).status === 403);
    await admin.from('employees').update({ role: 'hrd' }).eq('id', userId);
  } finally {
    if (asmtId) await admin.from('assessments').delete().eq('id', asmtId);
    if (mapId) await admin.from('mappings').delete().eq('id', mapId);
    if (targetId) { await admin.from('employees').delete().eq('id', targetId); await admin.auth.admin.deleteUser(targetId); }
    if (clientId) await admin.auth.admin.oauth.deleteClient(clientId);
    if (targetId) check('HRD: data uji bersih', !(await admin.from('employees').select('id').eq('id', targetId)).data?.length);
  }
}

async function uji() {
  const email = `mcptest.${Date.now()}@infarm.test`;
  const password = randomBytes(18).toString('base64url') + 'aA1!';
  let userId = '', clientId = '';
  try {
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    // HRD = hak baca paling luas → uji terberat untuk pagar database.
    const ins = await admin.from('employees').upsert({ id: userId, emp_code: `MCPTEST-${Date.now()}`, name: 'MCP Test', dept: 'HRD-GA', role: 'hrd', is_active: true });
    if (ins.error) throw ins.error;
    const c = await admin.auth.admin.oauth.createClient({ client_name: 'MCPTEST', redirect_uris: [CLAUDE_CALLBACKS[0]], token_endpoint_auth_method: 'none' });
    if (c.error || !c.data) throw c.error ?? new Error('client uji gagal dibuat');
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
    const code = new URL(ok.data.redirect_url).searchParams.get('code')!;
    const t = await fetch(`${URL_}/auth/v1/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: CLAUDE_CALLBACKS[0], client_id: clientId, code_verifier: verifier }),
    });
    const tok = await t.json() as { access_token?: string; refresh_token?: string; expires_in?: number };
    check('Kode ditukar menjadi token + refresh token', !!tok.access_token && !!tok.refresh_token, String(t.status));
    if (!tok.access_token) return;
    console.log(`       (token berlaku ${tok.expires_in} detik)`);

    // --- Alat MCP, handler yang sama dengan production build ---
    Object.assign(process.env, { MCP_ENABLED: 'true', MCP_CLIENT_IDS: clientId });
    const { POST } = await import('../app/api/mcp/route');
    const call = (token: string, name = 'daftar_kuartal', args: object = {}) => POST(new Request('http://localhost/api/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }));
    const denied = await call(tok.access_token);
    check('Tanpa akses dari HRD ditolak (403)', denied.status === 403, `${denied.status} — 503 berarti migrasi 0068 belum dijalankan`);
    const g = await admin.from('mcp_access').insert({ employee_id: userId });
    if (g.error) throw g.error;
    const r = await call(tok.access_token);
    const body = await r.text();
    check('Alat daftar_kuartal menjawab', r.status === 200 && body.includes('kuartal') && !body.includes('isError'), `${r.status} ${body}`);
    // Akun uji tanpa laporan: alat lain harus menjawab "belum ada", bukan galat database.
    for (const [name, expected] of [['hasil_kuartal', 'Belum ada laporan'], ['bandingkan_kuartal', 'minimal dua kuartal'], ['rencana_pengembangan', 'Belum ada laporan'], ['link_pdf', 'Belum ada laporan'], ['tugas_saya', 'periode_aktif']]) {
      const text = await (await call(tok.access_token, name)).text();
      check(`Alat ${name} menjawab`, text.includes(expected), text);
    }
    const use = await admin.from('mcp_usage').select('tool').eq('employee_id', userId);
    check('Pemakaian tercatat (6 baris)', use.data?.length === 6, use.error?.message ?? String(use.data?.length));
    check('Token sesi login biasa DITOLAK alat MCP', (await call(login.data.session!.access_token)).status === 401);

    // --- Izin Tulis: akun uji diberi laporan Final sementara di periode terakhir yang rencananya belum ditutup ---
    const ITEM = { area: 'Uji', target: 'Uji', actions: 'Uji', due_text: 'Uji', companion: 'Uji', success_indicator: 'Uji' };
    const per = await admin.from('periods').select('id, label').is('dev_plan_closed_at', null).order('start_date', { ascending: false }).limit(1).maybeSingle();
    if (per.error || !per.data) throw per.error ?? new Error('tidak ada periode terbuka');
    const fr = await admin.from('final_reports').insert({ employee_id: userId, period_id: per.data.id, status: 'finalized', final_score: 80 });
    if (fr.error) throw fr.error;
    const save = async (o: object = {}) => (await call(tok.access_token!, 'simpan_draf_rencana', { kuartal: per.data!.label, prioritas: [ITEM], ...o })).text();
    const plans = async () => (await admin.from('development_plans').select('id, status, development_plan_items(area)').eq('employee_id', userId)).data ?? [];
    await save();
    check('Tanpa izin Tulis tidak bisa menyimpan', (await plans()).length === 0);
    const w = await admin.from('mcp_access').update({ can_write: true }).eq('employee_id', userId);
    check('Kolom izin Tulis ada (0069)', !w.error, w.error?.message);
    const s1 = await save();
    const p1 = await plans();
    check('Draf tersimpan, status tetap Draf', p1.length === 1 && p1[0].status === 'draft' && p1[0].development_plan_items.length === 1, s1);
    check('Isi lama tidak tertimpa tanpa persetujuan', (await save({ prioritas: [{ ...ITEM, area: 'Baru' }] })).includes('sudah berisi'));
    await save({ prioritas: [{ ...ITEM, area: 'Baru' }], ganti_isi_lama: true });
    check('Isi lama diganti setelah disetujui', (await plans())[0]?.development_plan_items[0]?.area === 'Baru');
    if (p1[0]) await admin.from('development_plans').update({ status: 'waiting_supervisor' }).eq('id', p1[0].id);
    await save({ ganti_isi_lama: true });
    check('Rencana yang sudah dikirim tidak berubah', (await plans())[0]?.development_plan_items[0]?.area === 'Baru');

    await ujiHrd(userId, sess, tok.access_token);

    // --- Pagar database: token yang sama langsung ke Supabase ---
    const direct = createClient(URL_, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${tok.access_token}` } } });
    const spec = await fetch(`${URL_}/rest/v1/`, { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` } });
    const defs = Object.keys(((await spec.json()) as { definitions?: object }).definitions ?? {});
    const readable = async (db: typeof direct) => (await Promise.all(defs.map(async (n) => ((await db.from(n).select('*').limit(1)).data?.length ? n : '')))).filter(Boolean);
    const [leaked, normal] = await Promise.all([readable(direct), readable(sess)]);
    check(`Token DITOLAK membaca ${defs.length} tabel`, defs.length > 0 && leaked.length === 0, leaked.join(', ') || 'daftar tabel kosong');
    check(`Sesi login biasa akun yang sama tetap membaca ${normal.length} tabel (kontrol)`, normal.length > 5, normal.join(', '));
    const upd = await direct.from('employees').update({ name: 'DIUBAH' }).eq('id', userId).select('id');
    check('Token DITOLAK menulis', !!upd.error || upd.data.length === 0);
    const rpc = await direct.rpc('period_activate', { p_period: userId });
    check('Token DITOLAK memanggil fungsi database', !!rpc.error);
    const st = await direct.storage.from('email-assets').list();
    check('Token DITOLAK membuka Storage', !!st.error || st.data.length === 0);

    // --- Akun: token tak boleh mengambil alih akun ---
    const H = { apikey: ANON, Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' };
    const pw = await fetch(`${URL_}/auth/v1/user`, { method: 'PUT', headers: H, body: JSON.stringify({ password: password + 'x' }) });
    check('Token DITOLAK mengganti sandi', !pw.ok, String(pw.status));
    const em = await fetch(`${URL_}/auth/v1/user`, { method: 'PUT', headers: H, body: JSON.stringify({ data: { mcp: 1 } }) });
    check('Token DITOLAK mengubah data akun', !em.ok, String(em.status));

    // --- Keluar dari website (scope sama dengan app/auth/signout) ---
    const other = createClient(URL_, ANON, opts);
    await other.auth.signInWithPassword({ email, password });
    await other.auth.signOut({ scope: 'local' });
    check('Keluar dari website tidak memutus Claude', (await call(tok.access_token)).status === 200);

    // --- Putus akses ---
    const rv = await sess.auth.oauth.revokeGrant({ clientId });
    check('Pegawai bisa memutus akses', !rv.error, rv.error?.message);
    check('Sesudah diputus alat MCP langsung menolak', (await call(tok.access_token)).status === 401);
    const rf = await fetch(`${URL_}/auth/v1/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token ?? '', client_id: clientId }),
    });
    check('Sesudah diputus token tak bisa diperpanjang', !rf.ok, String(rf.status));
  } finally {
    if (clientId) await admin.auth.admin.oauth.deleteClient(clientId);
    if (userId) { await admin.from('final_reports').delete().eq('employee_id', userId); await admin.from('employees').delete().eq('id', userId); await admin.auth.admin.deleteUser(userId); }
    console.log('(akun & client uji dihapus)');
  }
}

const cmd = process.argv[2];
(cmd === 'daftar' ? daftar() : cmd === 'uji' ? uji() : Promise.reject(new Error('Pakai: daftar | uji')))
  .then(() => { if (fail) { console.log(`${fail} GAGAL`); process.exitCode = 1; } })
  .catch((e) => { console.error('BERHENTI:', e?.message ?? e); process.exitCode = 1; });
