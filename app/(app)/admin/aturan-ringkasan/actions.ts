'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { canSection } from '@/lib/auth/roles';
import { logHrdAction } from '@/lib/audit/log';
import { RULES_MAX_LEN, RULES_MIN_LEN, SUMMARY_RULES_PATH, loadSummaryRules, tableMissing } from '@/lib/summary-rules';

/**
 * Simpan Aturan Penulisan Ringkasan (migrasi 0077). Hanya HRD Mode Admin berbagian Review & Finalisasi.
 * `version` = versi yang dibuka di layar: bila HRD lain sudah menyimpan sesudahnya, simpan ditolak (tidak menimpa diam-diam).
 * Versi naik hanya bila isi berubah. Tulis via service_role (tabel tanpa policy).
 */
const text = (label: string) => z.string().trim()
  .min(RULES_MIN_LEN, `${label} minimal ${RULES_MIN_LEN} karakter`)
  .max(RULES_MAX_LEN, `${label} maksimal ${RULES_MAX_LEN.toLocaleString('id-ID')} karakter`);
const Input = z.object({
  rules: text('Aturan umum'),
  aspect: text('Aturan per aspek'),
  qual: text('Aturan pertanyaan esai'),
  notes: text('Aturan kesimpulan'),
  version: z.number().int().min(0),
});

type Result = { ok: true; version: number; changed: boolean } | { ok: false; error: string };
type Q = { error: { code?: string; message?: string } | null; data?: unknown };
type Loose = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function saveSummaryRules(raw: unknown): Promise<Result> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Isian tidak valid' };
  const v = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections, name, is_active').eq('id', user.id).maybeSingle();
  const hrdMode = (await cookies()).get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  if (!me?.is_active || !(canSection(me, 'laporan') && hrdMode === 'admin')) {
    return { ok: false, error: 'Hanya HRD (Mode Admin) dengan akses Review & Finalisasi yang dapat mengubah aturan ini.' };
  }

  const admin = createAdminClient() as unknown as Loose;
  let cur;
  try { cur = await loadSummaryRules(admin); } catch { return { ok: false, error: 'Gagal membaca aturan yang tersimpan. Coba lagi.' }; }
  if (cur.state === 'missing') return { ok: false, error: 'Penyimpanan aturan belum disiapkan di database ini. Hubungi admin aplikasi.' };
  const curVersion = cur.state === 'ok' ? cur.rules.version : 0;
  if (curVersion !== v.version) return { ok: false, error: 'Aturan sudah diubah HRD lain sejak halaman ini dibuka. Muat ulang halaman, lalu ulangi perubahan Anda.' };

  const changed = cur.state !== 'ok' || cur.rules.rules !== v.rules || cur.rules.aspect !== v.aspect || cur.rules.qual !== v.qual || cur.rules.notes !== v.notes;
  if (!changed) return { ok: true, version: curVersion, changed: false };

  const version = curVersion + 1;
  const row = {
    rules_text: v.rules, aspect_text: v.aspect, qual_text: v.qual, notes_text: v.notes, version,
    updated_by: user.id, updated_by_name: me.name ?? null, updated_at: new Date().toISOString(),
  };
  // Hanya menimpa versi yang dibuka di layar (dua HRD menyimpan bersamaan → yang kedua ditolak).
  const res: Q = curVersion === 0
    ? await admin.from('summary_rules').upsert({ id: 1, ...row })
    : await admin.from('summary_rules').update(row).eq('id', 1).eq('version', curVersion).select('version');
  if (res.error) {
    if (tableMissing(res.error)) return { ok: false, error: 'Penyimpanan aturan belum disiapkan di database ini. Hubungi admin aplikasi.' };
    return { ok: false, error: 'Gagal menyimpan: ' + res.error.message };
  }
  if (curVersion > 0 && !(Array.isArray(res.data) && res.data.length)) {
    return { ok: false, error: 'Aturan sudah diubah HRD lain sejak halaman ini dibuka. Muat ulang halaman, lalu ulangi perubahan Anda.' };
  }

  await logHrdAction({
    action: 'summary_rules.save', category: 'laporan',
    summary: `Mengubah Aturan Penulisan Ringkasan (versi ${version})`,
    targetType: 'summary_rules', targetId: '1', targetLabel: 'Aturan Penulisan Ringkasan', meta: { version },
  });
  revalidatePath(SUMMARY_RULES_PATH);
  return { ok: true, version, changed: true };
}
