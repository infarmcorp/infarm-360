/**
 * Akun CONTOH (nama karangan) — hanya untuk pengembangan dan staging: `scripts/seed.ts` membuatnya, dan halaman login
 * memakainya bila database belum tersambung di luar production.
 *
 * Tanpa sandi: repo ini publik. Sandi dibaca `scripts/seed.ts` / `scripts/ganti-sandi-contoh.ts` dari SEED_DEMO_PASSWORD.
 */
export type UserRole = 'employee' | 'spv' | 'manager' | 'hrd' | 'direksi';

export interface DemoUser {
  emp_code: string;
  email: string;
  name: string;
  dept: string;
  role: UserRole;
}

export const DEMO_USERS: DemoUser[] = [
  // Employees
  { emp_code: 'EMP001', email: 'andi.pratama@infarm.test',     name: 'Andi Pratama',     dept: 'Operasional', role: 'employee' },
  { emp_code: 'EMP002', email: 'budi.santoso@infarm.test',     name: 'Budi Santoso',     dept: 'Operasional', role: 'employee' },
  { emp_code: 'EMP003', email: 'citra.dewi@infarm.test',       name: 'Citra Dewi',       dept: 'Marketing',   role: 'employee' },
  { emp_code: 'EMP004', email: 'dinda.rahayu@infarm.test',     name: 'Dinda Rahayu',     dept: 'Marketing',   role: 'employee' },
  { emp_code: 'EMP005', email: 'eko.prasetyo@infarm.test',     name: 'Eko Prasetyo',     dept: 'Finance',     role: 'employee' },
  // Supervisor
  { emp_code: 'SPV001', email: 'gunawan.wibowo@infarm.test',   name: 'Gunawan Wibowo',   dept: 'Operasional', role: 'spv' },
  { emp_code: 'SPV002', email: 'hesti.lestari@infarm.test',    name: 'Hesti Lestari',    dept: 'Marketing',   role: 'spv' },
  // HRD Admin
  { emp_code: 'HRD001', email: 'irma.suryani@infarm.test',     name: 'Irma Suryani',     dept: 'HRD',         role: 'hrd' },
  // Direksi
  { emp_code: 'DIR001', email: 'joko.widiatmoko@infarm.test',  name: 'Joko Widiatmoko',  dept: 'Direksi',     role: 'direksi' },
  { emp_code: 'DIR002', email: 'kartini.puspita@infarm.test',  name: 'Kartini Puspita',  dept: 'Direksi',     role: 'direksi' },
];
