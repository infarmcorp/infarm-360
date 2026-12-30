/**
 * Usulan rencana pengembangan dari Claude (0071, keputusan pemilik 2026-12-22 — audit MCP temuan 1 & 17).
 * TERPISAH dari development_plans: Claude hanya menulis ke sini; isi baru masuk draf setelah PEMILIKNYA menekan Pakai Usulan
 * di website (app/(app)/pengembangan/actions.ts → savePlanDraft). Satu usulan per pegawai per periode laporan.
 */
import type { createClient } from '@/lib/supabase/server';
import { tableMissing } from '@/lib/report-folder';
import { PlanItemsInput } from '@/lib/dev-plan-write';
import type { PlanItem } from '@/lib/dev-plan';

type SB = Awaited<ReturnType<typeof createClient>>;
export type PlanProposal = { items: PlanItem[]; at: string };
type Key = { employeeId: string; periodId: string };

/** Tabel belum ada = tidak ada usulan. Galat lain = melempar. Isi yang tidak sah dianggap tidak ada. */
export async function loadPlanProposal(admin: SB, { employeeId, periodId }: Key): Promise<PlanProposal | null> {
  const { data, error } = await admin.from('plan_proposals').select('items, created_at')
    .eq('employee_id', employeeId).eq('period_id', periodId).maybeSingle();
  if (error) {
    if (tableMissing(error)) return null;
    throw new Error(`usulan rencana: ${error.code ?? 'galat'}`);
  }
  if (!data) return null;
  const items = PlanItemsInput.safeParse(data.items);
  return items.success && items.data.length ? { items: items.data, at: data.created_at } : null;
}

/** Simpan / ganti usulan milik `employeeId`. Pemanggil wajib sudah memeriksa pemiliknya. */
export async function putPlanProposal(admin: SB, { employeeId, periodId }: Key, items: PlanItem[]): Promise<void> {
  const { error } = await admin.from('plan_proposals').upsert(
    { employee_id: employeeId, period_id: periodId, items, created_at: new Date().toISOString() },
    { onConflict: 'employee_id,period_id' },
  );
  if (error) throw new Error(tableMissing(error) ? 'usulan rencana: tabel belum ada' : `usulan rencana: ${error.code ?? 'galat'}`);
}

export async function dropPlanProposal(admin: SB, { employeeId, periodId }: Key): Promise<void> {
  const { error } = await admin.from('plan_proposals').delete().eq('employee_id', employeeId).eq('period_id', periodId);
  if (error && !tableMissing(error)) throw new Error(`usulan rencana: ${error.code ?? 'galat'}`);
}
