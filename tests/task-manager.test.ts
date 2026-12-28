import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeClient, type QResult } from './helpers/mock-supabase';

vi.mock('@/lib/supabase/server', () => ({ createAdminClient: vi.fn() }));
const after = vi.hoisted(() => vi.fn());
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after }));
vi.mock('@/lib/app-url', () => ({ appBaseUrl: vi.fn(async () => 'https://contoh.id') }));

import { createAdminClient } from '@/lib/supabase/server';
import { GET } from '@/app/api/cron/task-manager/route';
import { loadTaskSnapshot, sendTaskSnapshot } from '@/lib/task-manager';
import { notifyTaskManager } from '@/lib/task-manager-notify';

type Db = Parameters<typeof loadTaskSnapshot>[0];
const TOKEN = 't'.repeat(40);
const period = (over: object = {}) => ({ id: 'p', label: 'Q4 2026', start_date: '2026-10-01', has_360: true, form_open: true, assessment_deadline: '2027-01-10T16:59:00Z', ...over });
const map = (assessor_id: string, target_id: string, mandatory = true) => ({ assessor_id, target_id, mandatory });
const asmt = (assessor_id: string, target_id: string, status: string) => ({ assessor_id, target_id, status });
const tables = (over: Record<string, QResult[]> = {}): Record<string, QResult[]> => ({
  periods: [{ data: period() }],
  mappings: [{ data: [map('a', 'x'), map('a', 'y'), map('b', 'x'), map('c', 'x', false), map('d', 'x'), map('d', 'y', false)] }],
  assessments: [{ data: [asmt('a', 'x', 'submitted'), asmt('a', 'y', 'draft'), asmt('b', 'x', 'submitted'), asmt('d', 'x', 'invalidated')] }],
  relation_correction_requests: [{ data: [{ assessor_id: 'd', target_id: 'y' }] }],
  employees: [{ data: ['a', 'b', 'c', 'd'].map((id) => ({ id })) }],
  ...over,
});
const listUsers = vi.fn();
const users = [['a', 'A@Contoh.id'], ['b', 'b@contoh.id'], ['c', 'c@contoh.id'], ['d', 'd@contoh.id'], ['nonaktif', 'n@contoh.id']].map(([id, email]) => ({ id, email }));
const client = (over?: Record<string, QResult[]>) => {
  const c = makeClient({ tables: tables(over) });
  Object.assign(c.auth, { admin: { listUsers } });
  return c;
};
const asDb = (c: ReturnType<typeof makeClient>) => c as unknown as Db;

const fetchMock = vi.fn(async (..._args: unknown[]) => Response.json({ ok: true, tersimpan: 1 }));
beforeEach(() => {
  fetchMock.mockClear();
  listUsers.mockReset().mockResolvedValue({ data: { users }, error: null });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('TASK_MANAGER_URL', 'https://tm.contoh/fn');
  vi.stubEnv('TASK_MANAGER_TOKEN', TOKEN);
  vi.stubEnv('CRON_SECRET', 'rahasia');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('loadTaskSnapshot', () => {
  it('menghitung Wajib + ajuan disetujui; Opsional biasa & yang dibatalkan tidak', async () => {
    const c = client();
    expect(await loadTaskSnapshot(asDb(c))).toEqual({
      period: 'Q4 2026', deadline: '2027-01-10',
      items: [
        { email: 'a@contoh.id', total: 2, done: false },
        { email: 'b@contoh.id', total: 1, done: true },
        { email: 'd@contoh.id', total: 1, done: false },
      ],
    });
    const filters = (t: string) => c.calls.find((x) => x.table === t)!.filters;
    expect(filters('mappings')).toEqual(expect.arrayContaining([['eq', 'is_active', true], ['eq', 'is_adhoc', false]]));
    expect(filters('employees')).toContainEqual(['eq', 'is_active', true]);
    expect(filters('relation_correction_requests')).toEqual(expect.arrayContaining([['eq', 'kind', 'add'], ['eq', 'status', 'approved']]));
    expect(c.calls.every((x) => x.op === 'select')).toBe(true);
  });

  it('deadline memakai tanggal WIB', async () => {
    const s = await loadTaskSnapshot(asDb(client({ periods: [{ data: period({ assessment_deadline: '2027-01-10T17:30:00Z' }) }] })));
    expect(s.deadline).toBe('2027-01-11');
  });

  it.each([['form ditutup', period({ form_open: false })], ['tanpa 360°', period({ has_360: false })], ['tanpa periode aktif', null]])('%s → kosong', async (_n, data) => {
    expect(await loadTaskSnapshot(asDb(client({ periods: [{ data }] })))).toEqual({ period: null, deadline: null, items: [] });
  });
});

describe('sendTaskSnapshot', () => {
  it('hanya mengirim kolom yang disepakati', async () => {
    expect(await sendTaskSnapshot(asDb(client()), 'https://contoh.id')).toEqual({ ok: true, sent: 3, saved: 1 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://tm.contoh/fn');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['deadline', 'items', 'period', 'sent_at', 'url']);
    for (const i of body.items) expect(Object.keys(i).sort()).toEqual(['done', 'email', 'total']);
    expect(body.url).toBe('https://contoh.id/penilaian');
  });

  it.each(['periods', 'mappings', 'assessments', 'relation_correction_requests', 'employees'])('gagal membaca %s → tidak mengirim apa pun', async (t) => {
    const out = await sendTaskSnapshot(asDb(client({ [t]: [{ data: null, error: { message: 'x' } }] })), 'https://contoh.id');
    expect(out.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('email gagal dibaca di halaman kedua → tidak mengirim apa pun', async () => {
    listUsers.mockResolvedValueOnce({ data: { users: Array.from({ length: 200 }, (_, i) => ({ id: `u${i}` })) }, error: null })
      .mockResolvedValueOnce({ data: { users: [] }, error: { message: 'x' } });
    expect((await sendTaskSnapshot(asDb(client()), 'https://contoh.id')).ok).toBe(false);
    expect(listUsers).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pegawai tanpa email tidak ikut dikirim', async () => {
    listUsers.mockResolvedValue({ data: { users: users.filter((u) => u.id !== 'b') }, error: null });
    expect((await loadTaskSnapshot(asDb(client()))).items.map((i) => i.email)).toEqual(['a@contoh.id', 'd@contoh.id']);
  });

  it('belum dipasang → dilewati tanpa membaca database', async () => {
    vi.stubEnv('TASK_MANAGER_URL', ''); vi.stubEnv('TASK_MANAGER_TOKEN', '');
    const c = client();
    expect(await sendTaskSnapshot(asDb(c), 'https://contoh.id')).toEqual({ ok: true, skipped: true });
    expect(c.calls).toHaveLength(0);
  });

  it.each([['http://tm.contoh', TOKEN], ['https://tm.contoh', 'pendek'], ['https://tm.contoh', ''], ['', TOKEN]])('pengaturan salah ditolak (%s)', async (u, t) => {
    vi.stubEnv('TASK_MANAGER_URL', u); vi.stubEnv('TASK_MANAGER_TOKEN', t);
    expect((await sendTaskSnapshot(asDb(client()), 'https://contoh.id')).ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('penerima menolak / tidak terhubung → gagal, tanpa membocorkan kode', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'tidak diizinkan' }, { status: 401 }));
    expect(await sendTaskSnapshot(asDb(client()), 'https://contoh.id')).toEqual({ ok: false, error: 'Task Manager menjawab 401' });
    fetchMock.mockRejectedValueOnce(new Error(TOKEN));
    expect(JSON.stringify(await sendTaskSnapshot(asDb(client()), 'https://contoh.id'))).not.toContain(TOKEN);
  });
});

describe('GET /api/cron/task-manager', () => {
  const call = (auth?: string) => GET(new Request('https://contoh.id/api/cron/task-manager', { headers: auth ? { authorization: auth } : {} }));
  it('menolak tanpa kode, kode salah, atau CRON_SECRET kosong', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer salah')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    expect((await call('Bearer ')).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('jawabannya tidak memuat email', async () => {
    vi.mocked(createAdminClient).mockReturnValue(client() as unknown as ReturnType<typeof createAdminClient>);
    const res = await call('Bearer rahasia');
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('@');
  });
});

describe('notifyTaskManager (kiriman langsung)', () => {
  const run = async (assessorId?: string, over?: Record<string, QResult[]>) => {
    vi.mocked(createAdminClient).mockReturnValue(client(over) as unknown as ReturnType<typeof createAdminClient>);
    after.mockReset();
    notifyTaskManager(assessorId);
    expect(fetchMock).not.toHaveBeenCalled(); // tidak menahan jawaban aksi
    await after.mock.calls[0][0]();
  };
  // Tabel dibaca dua kali: cek satu penilai, lalu keadaan lengkap.
  const twice = () => Object.fromEntries(Object.entries(tables()).map(([t, r]) => [t, [...r, ...r]]));
  const one = (id: string, status: string) => ({
    ...twice(),
    mappings: [{ data: [map(id, 'x')] }, tables().mappings[0]],
    assessments: [{ data: [asmt(id, 'x', status)] }, tables().assessments[0]],
  });

  it('tindakan HRD → langsung mengirim keadaan lengkap', async () => {
    await run();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('penilai selesai semua → mengirim; belum selesai → tidak', async () => {
    await run('b', one('b', 'submitted'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    await run('b', one('b', 'draft'));
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('versi uji memakai alamat branch-nya, bukan website asli', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview'); vi.stubEnv('VERCEL_BRANCH_URL', 'uji.contoh.id'); vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    await run();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).url).toBe('https://uji.contoh.id/penilaian');
  });
  it('gagal kirim atau gagal dijadwalkan tidak pernah melempar', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await run(undefined, { periods: [{ data: null, error: { message: 'x' } }] });
    after.mockImplementationOnce(() => { throw new Error('di luar request'); });
    expect(() => notifyTaskManager()).not.toThrow();
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
  it('belum dipasang → tidak menjadwalkan apa pun', () => {
    vi.stubEnv('TASK_MANAGER_URL', ''); after.mockReset();
    notifyTaskManager();
    expect(after).not.toHaveBeenCalled();
  });
  it('dipasang di semua aksi yang mengubah pengingat', () => {
    const periode = readFileSync('app/(app)/admin/periode/actions.ts', 'utf8');
    for (const fn of ['activatePeriod', 'endPeriod', 'setAssessmentDeadline', 'toggleHas360', 'toggleFormOpen']) {
      const body = periode.split(`export async function ${fn}(`)[1].split('\nexport ')[0];
      expect(body, fn).toContain('notifyTaskManager()');
    }
    expect(readFileSync('app/(app)/penilaian/actions.ts', 'utf8')).toContain('notifyTaskManager(auth.user.id)');
  });
});
