import { it, expect, vi } from 'vitest';
import { fakeDb } from './helpers/fake-postgrest';

/** Ekspor Bahan Laporan TIDAK memuat laporan pelanggaran: HRD tak lagi membacanya (pemilik 2026-12-24). */
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => ({ value: 'admin' }) })) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createAdminClient: vi.fn() }));

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { exportReportMaterials } from '@/app/(app)/admin/ekspor/actions';

const U = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const T = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

it('Bahan Laporan dari Mode Admin: 3 lembar, tanpa isi laporan pelanggaran', async () => {
  const me = fakeDb({ employees: [{ id: U, role: 'hrd', is_hrd_admin: false, hrd_sections: null }] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(createClient).mockResolvedValue(Object.assign(me, { auth: { getUser: async () => ({ data: { user: { id: U } } }) } }) as any);
  vi.mocked(createAdminClient).mockReturnValue(fakeDb({
    employees: [{ id: T, emp_code: 'E1', name: 'Target', dept: 'Gudang', role: 'employee' }],
    periods: [{ id: 'p1', label: 'Q4 2026', start_date: '2026-10-01', end_date: '2026-12-31' }],
    outside_mapping_notes: [{ id: 'n1', period_id: 'p1', target_id: T, is_other: true, incident_date: '2026-11-02', body: 'Datang terlambat tanpa kabar.' }],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any);
  const r = await exportReportMaterials('p1');
  expect(r.ok && r.sheets.map((s) => s.name)).toEqual(['Skor', 'Komentar Aspek', 'Komentar Esai']);
  expect(JSON.stringify(r)).not.toContain('terlambat tanpa kabar');
});
