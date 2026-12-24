/**
 * Data contoh peran Manager — STAGING SAJA (batal bila .env.staging bukan staging). Semua nama rekaan, berawalan "[CONTOH]".
 *   npx tsx scripts/seed-manager-staging.ts           buat ulang data contoh
 *   npx tsx scripts/seed-manager-staging.ts --hapus   hapus semua data contoh
 * Hanya akun berkode CONTOH-MGR-* yang dihapus. Sandi = STAGING_PASSWORD (tidak dicetak).
 */
import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';
import { loadTeamGraph } from '../lib/dev-plan-server';
import { loadVisibleViolations, type ViolationActor } from '../lib/violation-access';

const env = Object.fromEntries(readFileSync('.env.staging', 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter((m) => m !== null).map((m) => [m[1], m[2]]));
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (new URL(url).hostname !== 'twgdlhmsoifvmiqpkqsr.supabase.co') throw new Error('BATAL: .env.staging tidak mengarah ke staging');
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const CODE = 'CONTOH-MGR-';
const OPS = 'Operasional (Contoh)', JUAL = 'Penjualan (Contoh)';
type P = { k: string; name: string; dept: string; role: 'employee' | 'spv' | 'manager'; boss?: string; coord?: string; off?: boolean; final?: boolean; kpi: number[]; s: number };
const PEOPLE: P[] = [
  { k: 'MANAGER', name: 'Manager', dept: OPS, role: 'manager', kpi: [88, 90, 91], s: 87 },
  { k: 'SPV1', name: 'SPV Satu', dept: OPS, role: 'spv', boss: 'MANAGER', kpi: [85, 86, 88], s: 84 },
  { k: 'STAF1', name: 'Staf SPV Satu', dept: OPS, role: 'employee', boss: 'SPV1', kpi: [78, 80, 83], s: 81 },
  { k: 'KOOR', name: 'Koordinator', dept: OPS, role: 'employee', boss: 'SPV1', kpi: [86, 84, 87], s: 85 },
  { k: 'ANGGOTA', name: 'Anggota Koordinator', dept: OPS, role: 'employee', boss: 'SPV1', coord: 'KOOR', kpi: [75, 77, 79], s: 80 },
  { k: 'SPV2', name: 'SPV Dua', dept: JUAL, role: 'spv', boss: 'MANAGER', final: true, kpi: [90, 91, 93], s: 89 },
  { k: 'STAF2', name: 'Staf SPV Dua', dept: JUAL, role: 'employee', boss: 'SPV2', final: true, kpi: [82, 81, 84], s: 83 },
  { k: 'SPVKELUAR', name: 'SPV Keluar', dept: OPS, role: 'spv', boss: 'MANAGER', off: true, kpi: [], s: 0 },
  { k: 'STAF3', name: 'Staf SPV Keluar', dept: OPS, role: 'employee', boss: 'SPVKELUAR', kpi: [79, 82], s: 82 },
  { k: 'LANGSUNG', name: 'Staf Langsung Manager', dept: OPS, role: 'employee', boss: 'MANAGER', kpi: [83, 85], s: 86 },
  { k: 'TANPA', name: 'Staf Tanpa Atasan', dept: OPS, role: 'employee', kpi: [80, 81], s: 79 },
];
const ok = <T extends { error: unknown }>(r: T): T => { if (r.error) throw r.error; return r; };

async function main() {
  const { data: old } = ok(await db.from('employees').select('id').like('emp_code', `${CODE}%`));
  const ids = (old ?? []).map((e) => e.id as string);
  if (ids.length) {
    for (const [t, c] of [['kpi_scores', 'updated_by'], ['kpi_audit', 'changed_by'], ['final_reports', 'finalized_by']]) ok(await db.from(t).update({ [c]: null }).in(c, ids));
    ok(await db.from('outside_mapping_notes').delete().in('target_id', ids));
    ok(await db.from('employees').delete().in('id', ids));
    for (const id of ids) ok(await db.auth.admin.deleteUser(id));
  }
  console.log(`Data contoh lama dihapus: ${ids.length} akun`);
  if (process.argv.includes('--hapus')) return;

  const { data: per } = ok(await db.from('periods').select('*').eq('status', 'active').single());
  const months = [0, 1, 2].map((i) => { const d = new Date(`${per.start_date}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); });
  const id: Record<string, string> = {};
  for (const p of PEOPLE) {
    const { data } = ok(await db.auth.admin.createUser({ email: `contoh-mgr-${p.k.toLowerCase()}@example.com`, password: env.STAGING_PASSWORD, email_confirm: true }));
    id[p.k] = data.user!.id;
    ok(await db.from('employees').insert({ id: id[p.k], emp_code: CODE + p.k, name: `[CONTOH] ${p.name}`, dept: p.dept, role: p.role, is_active: !p.off, is_coordinator: p.k === 'KOOR', joined_on: '2026-01-05' }));
  }
  ok(await db.from('spv_team_members').insert(PEOPLE.filter((p) => p.boss).map((p) => ({ spv_id: id[p.boss!], employee_id: id[p.k] }))));
  ok(await db.from('coordinator_team_members').insert(PEOPLE.filter((p) => p.coord).map((p) => ({ coordinator_id: id[p.coord!], employee_id: id[p.k] }))));
  const act = PEOPLE.filter((p) => !p.off);
  ok(await db.from('kpi_scores').insert(act.flatMap((p) => p.kpi.map((score, i) => ({ employee_id: id[p.k], ym: months[i], score })))));
  ok(await db.from('result_360').insert(act.map((p) => ({ employee_id: id[p.k], period_id: per.id, score: p.s, score_raw: p.s, late_penalty: 0 }))));
  ok(await db.from('final_reports').insert(act.map((p) => ({
    employee_id: id[p.k], period_id: per.id, status: p.final ? 'finalized' : 'in_review', content: {},
    final_score: Math.round(((p.kpi.reduce((a, b) => a + b, 0) / p.kpi.length + p.s) / 2) * 100) / 100,
  }))));
  for (const p of act.filter((x) => x.final)) {
    const { data: plan } = ok(await db.from('development_plans').insert({ employee_id: id[p.k], source_period_id: per.id, status: 'draft' }).select('id').single());
    ok(await db.from('development_plan_items').insert({ plan_id: plan!.id, order_idx: 0, area: 'Penyampaian informasi antar tim', target: 'Rekap mingguan terkirim tiap Senin', actions: 'Menyusun format rekap, lalu mengirimnya ke tim terkait', due_text: 'Akhir kuartal', companion: 'Atasan langsung', success_indicator: 'Tidak ada pekerjaan tertunda karena informasi terlambat' }));
    ok(await db.from('development_plans').update({ status: 'waiting_supervisor', employee_signed_at: new Date().toISOString() }).eq('id', plan!.id));
  }
  ok(await db.from('outside_mapping_notes').insert(['MANAGER', 'SPV1', 'STAF1', 'ANGGOTA', 'LANGSUNG', 'TANPA'].map((k, i) => ({
    period_id: per.id, target_id: id[k], is_other: true, incident_date: `${months[1]}-1${i}`, for_leader: true, status: 'received',
    body: '[CONTOH] Datang terlambat tanpa memberi kabar sehingga serah terima pagi tertunda.',
  }))));

  // Cocokan dengan aturan aplikasi yang sebenarnya.
  const { people, resolve } = await loadTeamGraph(db as unknown as Parameters<typeof loadTeamGraph>[0]);
  const nama = new Map(PEOPLE.map((p) => [id[p.k], p.name]));
  console.log(`Periode ${per.label} · rencana ditutup: ${!!per.dev_plan_closed_at}\nPegawai | ditangani | hanya baca`);
  for (const p of act) {
    const s = resolve(people.find((x) => x.id === id[p.k])!);
    const n = (l: string[]) => l.map((x) => nama.get(x) ?? '?').join(', ') || '-';
    console.log(`${p.name} | ${s.kind}: ${n(s.ids)} | ${n(s.viewerIds)}`);
  }
  for (const p of act.filter((x) => x.role !== 'employee' || x.k === 'KOOR')) {
    const { data: a } = ok(await db.from('employees').select('*').eq('id', id[p.k]).single());
    const { reports } = await loadVisibleViolations(db as unknown as Parameters<typeof loadVisibleViolations>[0], a as ViolationActor);
    console.log(`Laporan pelanggaran ${p.name}:`, reports.map((r) => `${nama.get(r.target_id) ?? 'lain'}=${r.access}`).join(', ') || '-');
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
