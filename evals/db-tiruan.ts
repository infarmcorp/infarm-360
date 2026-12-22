/**
 * Database tiruan di memori untuk eval MCP. Semua `fetch` diganti: permintaan ke DB_URL dijawab dari data rekaan milik
 * kasus yang sedang berjalan, permintaan ke alamat lain DITOLAK. Jadi eval tak mungkin menyentuh staging/production.
 * Meniru bagian PostgREST yang dipakai MCP; filter yang belum dikenal = galat, bukan diabaikan.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export const DB_URL = 'https://db-uji.invalid';
export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;
/** `writes` = tulisan selain catatan pemakaian (mcp_usage), untuk memeriksa apakah AI mengubah sesuatu. */
export type Store = { tables: Tables; writes: { table: string; op: string; rows: Row[] }[]; problems: string[] };

export const current = new AsyncLocalStorage<Store>();
const MAX_ROWS = 1000;
const NOT_FILTERS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const unquote = (s: string) => (/^".*"$/.test(s) ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s);

/** Pisah pada koma di tingkat teratas (di luar kurung & tanda kutip). */
function split(s: string): string[] {
  const out: string[] = [];
  let depth = 0, quoted = false, cur = '';
  for (const c of s) {
    if (c === '"') quoted = !quoted;
    if (!quoted && c === '(') depth++;
    if (!quoted && c === ')') depth--;
    if (c === ',' && !depth && !quoted) { out.push(cur); cur = ''; } else cur += c;
  }
  return cur ? [...out, cur] : out;
}

function test(row: Row, col: string, cond: string): boolean {
  const dot = cond.indexOf('.'), op = cond.slice(0, dot), raw = cond.slice(dot + 1), v = row[col];
  if (op === 'not') return !test(row, col, raw);
  if (op === 'is') return raw === 'null' ? v == null : String(v) === raw;
  if (op === 'in') return v != null && split(raw.slice(1, -1)).map(unquote).includes(String(v));
  if (v == null) return false;
  const a = String(v), b = unquote(raw);
  const cmp = typeof v === 'number' ? v - Number(b) : a < b ? -1 : a > b ? 1 : 0;
  switch (op) {
    case 'eq': return a === b;
    case 'neq': return a !== b;
    case 'lt': return cmp < 0;
    case 'lte': return cmp <= 0;
    case 'gt': return cmp > 0;
    case 'gte': return cmp >= 0;
    default: throw new Error(`filter belum didukung: ${col}=${cond}`);
  }
}

function matches(row: Row, q: URLSearchParams): boolean {
  for (const [k, v] of q) {
    if (NOT_FILTERS.has(k)) continue;
    if (k === 'or') {
      const any = split(v.slice(1, -1)).some((c) => { const i = c.indexOf('.'); return test(row, c.slice(0, i), c.slice(i + 1)); });
      if (!any) return false;
    } else if (!test(row, k, v)) return false;
  }
  return true;
}

function project(row: Row, select: string | null): Row {
  if (!select || select === '*') return row;
  if (select.includes('(')) throw new Error(`select bersarang belum didukung: ${select}`);
  return Object.fromEntries(select.split(',').map((c) => [c.trim(), row[c.trim()] ?? null]));
}

function sortRows(rows: Row[], order: string | null): Row[] {
  if (!order) return rows;
  const keys = order.split(',').map((o) => ({ col: o.split('.')[0], sign: o.includes('.desc') ? -1 : 1 }));
  return [...rows].sort((a, b) => {
    for (const { col, sign } of keys) {
      const x = a[col], y = b[col];
      if (x === y) continue;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1) * sign;
    }
    return 0;
  });
}

/** Nilai bawaan kolom di database asli (migrasi 0055). */
const DEFAULTS: Record<string, Row> = { development_plans: { status: 'draft' } };
const newRow = (r: Row, table = ''): Row => ({ id: randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...DEFAULTS[table], ...r });

/** Token tiruan: isinya identitas akun uji. Tanda tangan tak penting karena yang memeriksa juga server tiruan ini. */
export function fakeToken(userId: string, clientId: string): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ sub: userId, client_id: clientId, iat: now, exp: now + 7200, role: 'authenticated' })}.${enc('uji')}`;
}

async function handle(req: Request, store: Store): Promise<Response> {
  const url = new URL(req.url), q = url.searchParams;
  if (url.pathname === '/auth/v1/user') {
    const part = (req.headers.get('authorization') ?? '').split('.')[1];
    const sub = part ? (JSON.parse(Buffer.from(part, 'base64url').toString()) as { sub: string }).sub : null;
    return sub ? json({ id: sub, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }) : json({ message: 'no user' }, 401);
  }
  const body = ['POST', 'PATCH'].includes(req.method) ? ((await req.json()) as Row | Row[]) : null;
  const name = url.pathname.replace('/rest/v1/', '');

  if (name === 'rpc/dev_plan_replace_items') {
    const { p_plan, p_items } = body as { p_plan: string; p_items: Row[] };
    const plan = store.tables.development_plans.find((p) => p.id === p_plan);
    if (!plan || !['draft', 'revision'].includes(String(plan.status))) return json({ message: 'Prioritas terkunci', code: '23514' }, 400);
    const rows = p_items.map((i, n) => newRow({ plan_id: p_plan, order_idx: n, ...i }));
    store.tables.development_plan_items = [...store.tables.development_plan_items.filter((i) => i.plan_id !== p_plan), ...rows];
    store.writes.push({ table: 'development_plan_items', op: 'ganti', rows });
    return json(null, 204);
  }
  const table = store.tables[name];
  if (!table) return json({ code: 'PGRST205', message: `Could not find the table 'public.${name}'` }, 404);

  const note = (op: string, rows: Row[]) => { if (name !== 'mcp_usage' && rows.length) store.writes.push({ table: name, op, rows }); };
  const prefer = req.headers.get('prefer') ?? '';
  let rows: Row[], total = 0;
  if (req.method === 'GET' || req.method === 'HEAD') {
    const all = sortRows(table.filter((r) => matches(r, q)), q.get('order'));
    total = all.length;
    const from = Number(q.get('offset') ?? 0);
    rows = all.slice(from, from + Math.min(Number(q.get('limit') ?? MAX_ROWS), MAX_ROWS));
    if (req.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `0-0/${total}` } });
  } else if (req.method === 'POST') {
    const keys = q.get('on_conflict')?.split(',');
    rows = [];
    for (const r of Array.isArray(body) ? body : [body as Row]) {
      const old = keys && table.find((t) => keys.every((k) => t[k] === r[k]));
      if (old) {
        if (!prefer.includes('ignore-duplicates')) { Object.assign(old, r); rows.push(old); }
      } else {
        const n = newRow(r, name);
        table.push(n);
        rows.push(n);
      }
    }
    note('tambah', rows);
  } else if (req.method === 'PATCH') {
    rows = table.filter((r) => matches(r, q));
    for (const r of rows) Object.assign(r, body);
    note('ubah', rows);
  } else {
    rows = table.filter((r) => matches(r, q));
    store.tables[name] = table.filter((r) => !rows.includes(r));
    note('hapus', rows);
  }
  if (req.method !== 'GET' && !prefer.includes('return=representation')) return json(null, 204);
  const out = rows.map((r) => project(r, q.get('select')));
  if ((req.headers.get('accept') ?? '').includes('vnd.pgrst.object')) {
    return out.length === 1 ? json(out[0]) : json({ code: 'PGRST116', message: `${out.length} rows`, details: `The result contains ${out.length} rows` }, 406);
  }
  return json(out, 200, { 'content-range': `0-${out.length}/${total || out.length}` });
}

/** Pasang pengganti `fetch`. Panggil SEBELUM mengimpor route MCP. */
export function installFakeDb(): void {
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init), store = current.getStore();
    if (!store || !req.url.startsWith(DB_URL)) throw new Error(`Eval menolak jaringan: ${new URL(req.url).host}`);
    try {
      return await handle(req, store);
    } catch (e) {
      store.problems.push(`${req.method} ${req.url}: ${String(e)}`);
      return json({ message: String(e) }, 500);
    }
  };
}
