import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeClient, type MockClient } from './helpers/mock-supabase';

/** Keputusan Direksi mengunci usulan suksesi — ditegakkan server, bukan hanya tombol yang disembunyikan. */
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logHrdAction: vi.fn(), logAuditAsService: vi.fn() }));

import { createClient } from '@/lib/supabase/server';
import { upsertPlan, deletePlan, respondPlan } from '@/app/(app)/suksesi/actions';

const EMP = '11111111-1111-1111-1111-111111111111';
const LOCK = { ok: false, error: 'Usulan ini sudah diputuskan Direksi dan terkunci' };
function use(role: string, status: string): MockClient {
  const c = makeClient({ user: { id: 'u' }, tables: {
    employees: [{ data: { role, is_hrd_admin: false, hrd_sections: null } }, { data: { name: 'Budi' } }],
    periods: [{ data: { id: 'p' } }],
    succession_plans: [{ data: { id: 's', employee_id: EMP, status } }],
  } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createClient).mockResolvedValue(c as any);
  return c;
}
const writes = (c: MockClient) => c.calls.filter((x) => x.op !== 'select');
beforeEach(() => vi.clearAllMocks());

describe.each(['approved', 'rejected'])('usulan suksesi berstatus %s', (status) => {
  it('HRD tak bisa mengubah', async () => {
    const c = use('hrd', status);
    expect(await upsertPlan(EMP, 'Promosi', '', true)).toEqual(LOCK);
    expect(writes(c)).toHaveLength(0);
  });
  it('HRD tak bisa menghapus', async () => {
    const c = use('hrd', status);
    expect(await deletePlan('s')).toEqual(LOCK);
    expect(writes(c)).toHaveLength(0);
  });
  it('Direksi tak bisa memutuskan ulang', async () => {
    const c = use('direksi', status);
    expect(await respondPlan('s', 'approved', '')).toEqual(LOCK);
    expect(writes(c)).toHaveLength(0);
  });
});
