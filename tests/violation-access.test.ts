import { describe, it, expect } from 'vitest';
import { fakeDb } from './helpers/fake-postgrest';
import { teamTables, DIR, SPV, KOOR, STAF, STAF2, HRD_POS, HRD_STAF, YATIM, SPV_KELUAR, TANPA } from './helpers/violation-team';
import type { ActorRow } from '@/lib/auth/roles';
import { loadVisibleViolations, violationPageAllowed } from '@/lib/violation-access';

/**
 * Siapa melihat & menindaklanjuti Laporan Pelanggaran (pemilik 2026-12-24, 0074): atasan langsung terlapor + Direksi,
 * bukan HRD Mode Admin. Laporan di luar hak tak boleh keluar dari server.
 */
describe('violationPageAllowed', () => {
  const cases: [string, ActorRow | null, 'admin' | 'spv', boolean][] = [
    ['Direksi', { role: 'direksi' }, 'spv', true],
    ['SPV', { role: 'spv' }, 'spv', true],
    ['SPV dengan cookie admin basi (tanpa izin HRD)', { role: 'spv' }, 'admin', true],
    ['Koordinator', { role: 'employee', is_coordinator: true }, 'spv', true],
    ['HRD Mode SPV', { role: 'hrd' }, 'spv', true],
    ['HRD Mode Admin', { role: 'hrd' }, 'admin', false],
    ['SPV berizin HRD di Mode Admin', { role: 'spv', is_hrd_admin: true }, 'admin', false],
    ['pegawai berizin HRD', { role: 'employee', is_hrd_admin: true }, 'spv', false],
    ['pegawai', { role: 'employee' }, 'spv', false],
    ['tanpa data', null, 'spv', false],
  ];
  it.each(cases)('%s', (_l, m, mode, ok) => { expect(violationPageAllowed(m, mode)).toBe(ok); });
});

const row = (target_id: string, for_leader = true) => ({
  id: `${target_id}-${for_leader}`, period_id: 'p1', target_id, aspect_id: null, category: null, is_other: true, incident_date: '2026-12-01',
  body: 'Isi laporan yang cukup panjang.', note: null, status: 'received', hrd_response: null, responded_at: null, for_leader, reporter_ref: 'f'.repeat(64),
});
const TARGETS = [SPV, KOOR, STAF, STAF2, HRD_POS, HRD_STAF, YATIM, TANPA];

async function seen(actor: ActorRow & { id: string }, over: Partial<ReturnType<typeof teamTables>> = {}, rows = TARGETS.map((t) => row(t))) {
  const db = fakeDb({ ...teamTables(), ...over, outside_mapping_notes: rows });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { reports } = await loadVisibleViolations(db as any, actor);
  expect(JSON.stringify(reports)).not.toContain('reporter_ref');
  return Object.fromEntries(reports.map((r) => [r.target_id, r.access]));
}

describe('loadVisibleViolations — hanya laporan yang menjadi haknya', () => {
  it('koordinator: binaannya saja, bukan laporan tentang dirinya', async () => {
    expect(await seen({ id: KOOR, role: 'employee', is_coordinator: true })).toEqual({ [STAF]: 'handle' });
  });
  it('SPV: menangani tim langsung & koordinator, membaca saja pegawai berkoordinator, bukan laporan tentang dirinya', async () => {
    expect(await seen({ id: SPV, role: 'spv' })).toEqual({ [KOOR]: 'handle', [STAF2]: 'handle', [STAF]: 'view' });
  });
  it('HRD Mode SPV = SPV: hanya timnya', async () => {
    expect(await seen({ id: HRD_POS, role: 'hrd' })).toEqual({ [HRD_STAF]: 'handle' });
  });
  it('Direksi: semua; menangani SPV, pemimpin tim, dan pegawai tanpa atasan aktif', async () => {
    expect(await seen({ id: DIR, role: 'direksi' })).toEqual({
      [SPV]: 'handle', [HRD_POS]: 'handle', [YATIM]: 'handle', [TANPA]: 'handle',
      [KOOR]: 'view', [STAF]: 'view', [STAF2]: 'view', [HRD_STAF]: 'view',
    });
  });
  it('laporan tentang Direksi: hanya Direksi, ditangani sendiri', async () => {
    expect(await seen({ id: DIR, role: 'direksi' }, {}, [row(DIR)])).toEqual({ [DIR]: 'handle' });
    expect(await seen({ id: SPV, role: 'spv' }, {}, [row(DIR)])).toEqual({});
    expect(await seen({ id: HRD_POS, role: 'hrd' }, {}, [row(DIR)])).toEqual({});
  });
  it('SPV yang sudah keluar tidak melihat apa pun', async () => {
    expect(await seen({ id: SPV_KELUAR, role: 'spv' })).toEqual({});
  });
  it('laporan lama (sebelum 0074): hanya Direksi, dan Direksi yang menangani', async () => {
    const old = [row(STAF, false), row(STAF2, false)];
    expect(await seen({ id: SPV, role: 'spv' }, {}, old)).toEqual({});
    expect(await seen({ id: KOOR, role: 'employee', is_coordinator: true }, {}, old)).toEqual({});
    expect(await seen({ id: DIR, role: 'direksi' }, {}, old)).toEqual({ [STAF]: 'handle', [STAF2]: 'handle' });
  });
  it('koordinator tanpa izin lagi → laporan binaannya naik ke SPV', async () => {
    const employees = teamTables().employees.map((e) => (e.id === KOOR ? { ...e, is_coordinator: false } : e));
    expect((await seen({ id: SPV, role: 'spv' }, { employees }))[STAF]).toBe('handle');
  });
});
