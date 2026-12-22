import { z } from 'zod';
import type { createClient } from '@/lib/supabase/server';
import { tableMissing } from '@/lib/report-folder';
import { rpcMissing } from '@/lib/supabase/rpc';
import { ownerCanEdit, PLAN_MAX_ITEMS } from '@/lib/dev-plan';
import { loadPlan, planWindow, READ_FAILED } from '@/lib/dev-plan-server';

type SB = Awaited<ReturnType<typeof createClient>>;

/**
 * Pesan database mentah (nama tabel, constraint) tidak boleh sampai ke pengguna atau Claude (audit MCP temuan 13):
 * pengguna mendapat pesan umum, developer membaca kode galatnya di log server — tanpa isi rencana.
 */
function saveFailed(step: string, e: { code?: string | null }): string {
  console.error('[dev-plan] gagal menyimpan prioritas', { step, code: e.code ?? null });
  return 'Gagal menyimpan prioritas. Coba lagi nanti.';
}

export const DEV_PLAN_OFF = 'Fitur Rencana Pengembangan belum aktif';
export const PlanItemInput = z.object({
  area: z.string().trim().max(500),
  target: z.string().trim().max(1000),
  actions: z.string().trim().max(2000),
  due_text: z.string().trim().max(200),
  companion: z.string().trim().max(200),
  success_indicator: z.string().trim().max(1000),
});
export const PlanItemsInput = z.array(PlanItemInput).max(PLAN_MAX_ITEMS, `Maksimal ${PLAN_MAX_ITEMS} prioritas`);

/**
 * Simpan isi DRAF rencana milik `owner` — satu-satunya jalur, dipakai formulir website (saveMyPlan) dan koneksi Claude.
 * Pemanggil wajib sudah memastikan `owner` = orang yang login dan `admin` = service_role.
 */
export async function savePlanDraft(
  admin: SB, owner: { id: string; role?: string | null }, periodId: string, items: z.infer<typeof PlanItemsInput>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const win = await planWindow(admin, owner.id, periodId);
  if (!win.ok) return win;
  let cur: Awaited<ReturnType<typeof loadPlan>>;
  try { cur = await loadPlan(admin, owner.id, periodId); } catch { return { ok: false, error: READ_FAILED }; }
  if (cur.missing) return { ok: false, error: DEV_PLAN_OFF };
  if (!ownerCanEdit(cur.plan?.status ?? null, owner.role)) {
    return { ok: false, error: 'Rencana sedang ditinjau atau sudah disepakati — isinya tidak bisa diubah' };
  }

  let planId = cur.plan?.id;
  if (!planId) {
    const { data, error } = await admin.from('development_plans')
      .insert({ employee_id: owner.id, source_period_id: periodId }).select('id').single();
    if (error || !data) return { ok: false, error: error && tableMissing(error) ? DEV_PLAN_OFF : 'Gagal membuat rencana' };
    planId = data.id;
  }
  // Ganti seluruh prioritas dalam SATU transaksi yang mengunci baris rencana (0057): Kirim dari tab lain menunggu,
  // dan database menolak bila status sudah bukan Draf / Perlu Perbaikan — tak ada isi setengah-tersimpan.
  const { error: rpcErr } = await admin.rpc('dev_plan_replace_items', { p_plan: planId, p_items: items });
  if (!rpcErr) return { ok: true };
  if (!rpcMissing(rpcErr)) {
    return { ok: false, error: /Draf atau Perlu Perbaikan/.test(rpcErr.message)
      ? 'Rencana sudah dikirim — isinya tidak bisa diubah' : saveFailed('rpc', rpcErr) };
  }
  // Cadangan bila 0057 belum terpasang: sisipkan yang baru DULU, baru hapus yang lama → gagal sisip tak menghilangkan isi lama.
  await admin.from('development_plans').update({ updated_at: new Date().toISOString() }).eq('id', planId);
  const oldIds = cur.items.map((i) => i.id);
  if (items.length) {
    const { error } = await admin.from('development_plan_items')
      .insert(items.map((it, i) => ({ plan_id: planId!, order_idx: i, ...it })));
    if (error) return { ok: false, error: saveFailed('insert', error) };
  }
  if (oldIds.length) await admin.from('development_plan_items').delete().in('id', oldIds);
  return { ok: true };
}
