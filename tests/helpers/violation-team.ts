/** Tim contoh untuk hak baca Laporan Pelanggaran: DIR → SPV → KOOR → STAF; STAF2 langsung di bawah SPV. */
const id = (c: string) => `${c.repeat(8)}-${c.repeat(4)}-${c.repeat(4)}-${c.repeat(4)}-${c.repeat(12)}`;
export const DIR = id('0'), SPV = id('1'), KOOR = id('2'), STAF = id('3'), STAF2 = id('4'), HRD_POS = id('5'), HRD_STAF = id('6'),
  YATIM = id('7'), SPV_KELUAR = id('8'), TANPA = id('9');

export function teamTables() {
  const p = (pid: string, role: string, x: Record<string, unknown> = {}) =>
    ({ id: pid, name: `N${pid[0]}`, dept: 'Gudang', role, is_active: true, is_coordinator: false, ...x });
  return {
    employees: [
      p(DIR, 'direksi'), p(SPV, 'spv'), p(KOOR, 'employee', { is_coordinator: true }), p(STAF, 'employee'), p(STAF2, 'employee'),
      p(HRD_POS, 'hrd'), p(HRD_STAF, 'employee'), p(YATIM, 'employee'), p(SPV_KELUAR, 'spv', { is_active: false }), p(TANPA, 'employee'),
    ],
    spv_team_members: [
      { spv_id: SPV, employee_id: KOOR }, { spv_id: SPV, employee_id: STAF }, { spv_id: SPV, employee_id: STAF2 },
      { spv_id: HRD_POS, employee_id: HRD_STAF }, { spv_id: SPV_KELUAR, employee_id: YATIM },
    ],
    coordinator_team_members: [{ coordinator_id: KOOR, employee_id: STAF }],
  };
}
