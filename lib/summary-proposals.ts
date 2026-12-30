/**
 * Usulan ringkasan dari Claude (konektor HRD, 0070) — TERPISAH dari ringkasan resmi di final_reports.content.
 * Ditulis alat MCP, ditampilkan di editor ringkasan, dan dihapus begitu HRD memakai atau membuangnya.
 */
import type { createClient } from '@/lib/supabase/server';
import type { SummaryKind } from '@/lib/import/summaries';

type SB = Awaited<ReturnType<typeof createClient>>;
export type Proposal = { items: Record<string, string>; by: string | null; at: string };
export type Proposals = Partial<Record<SummaryKind, Proposal>>;

/** Gagal baca = lempar; halaman laporan menangkapnya (usulan bukan bagian wajib laporan). */
export async function loadProposals(admin: SB, employeeId: string, periodId: string): Promise<Proposals> {
  const { data, error } = await admin.from('summary_proposals').select('kind, items, created_by, updated_at').eq('employee_id', employeeId).eq('period_id', periodId);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const ids = [...new Set(rows.flatMap((r) => r.created_by ?? []))];
  const names = ids.length ? new Map(((await admin.from('employees').select('id, name').in('id', ids)).data ?? []).map((e) => [e.id, e.name])) : new Map<string, string>();
  return Object.fromEntries(rows.map((r) => [r.kind, { items: r.items, by: names.get(r.created_by ?? '') ?? null, at: r.updated_at }]));
}

/** Tambahkan usulan; kunci yang sama diganti, kunci lain tetap. */
export async function mergeProposal(admin: SB, key: { employeeId: string; periodId: string; kind: SummaryKind }, items: Record<string, string>, by: string): Promise<void> {
  const cur = (await loadProposals(admin, key.employeeId, key.periodId))[key.kind];
  const { error } = await admin.from('summary_proposals').upsert({
    employee_id: key.employeeId, period_id: key.periodId, kind: key.kind,
    items: { ...cur?.items, ...items }, created_by: by, updated_at: new Date().toISOString(),
  }, { onConflict: 'employee_id,period_id,kind' });
  if (error) throw new Error(error.message);
}

/** Buang kunci yang sudah dipakai/ditolak HRD; baris kosong dihapus. */
export async function dropProposalKeys(admin: SB, key: { employeeId: string; periodId: string; kind: SummaryKind }, keys: string[]): Promise<void> {
  const cur = (await loadProposals(admin, key.employeeId, key.periodId))[key.kind];
  if (!cur) return;
  const left = Object.fromEntries(Object.entries(cur.items).filter(([k]) => !keys.includes(k)));
  const table = admin.from('summary_proposals');
  const q = Object.keys(left).length ? table.update({ items: left }) : table.delete();
  const { error } = await q.eq('employee_id', key.employeeId).eq('period_id', key.periodId).eq('kind', key.kind);
  if (error) throw new Error(error.message);
}
