'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { fetchAllByIds } from '@/lib/supabase/paginate';
import { isFullHrd } from '@/lib/auth/roles';
import { logHrdAction } from '@/lib/audit/log';
import { mcpEnabled } from '@/lib/mcp/config';
import { setMcpSwitch } from '@/lib/mcp/guard';

const Input = z.object({ employeeIds: z.array(z.string().uuid()).min(1).max(500), allow: z.boolean() });

/**
 * Beri / cabut akses koneksi Claude (0068) untuk satu atau banyak pegawai. Hanya HRD penuh. Boleh untuk diri sendiri:
 * lewat Claude orang hanya membaca yang memang sudah bisa ia baca di website — bukan kenaikan wewenang.
 * Pegawai nonaktif/eksternal dilewati saat memberi; `count` = yang benar-benar diproses.
 */
export async function setClaudeAccess(raw: unknown): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const { allow } = parsed.data;
  const wanted = [...new Set(parsed.data.employeeIds)];

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isFullHrd(me)) return { ok: false, error: 'Hanya HRD Admin dengan akses penuh yang dapat mengatur akses.' };

  const admin = createAdminClient();
  let people: { id: string; name: string; is_active: boolean; is_external: boolean }[];
  try {
    people = await fetchAllByIds(wanted, (ids, from, to) =>
      admin.from('employees').select('id, name, is_active, is_external').in('id', ids).order('id').range(from, to));
  } catch {
    return { ok: false, error: 'Gagal membaca data pegawai. Coba lagi.' };
  }
  const target = allow ? people.filter((p) => p.is_active && !p.is_external) : people;
  if (!target.length) return { ok: false, error: allow ? 'Hanya pegawai aktif yang dapat diberi akses.' : 'Pegawai tidak ditemukan.' };

  // Yang sudah punya akses dibiarkan apa adanya (tanggal & pilihan izin Tulis-nya tidak berubah).
  const FAIL = { ok: false as const, error: 'Gagal menyimpan. Hubungi admin aplikasi.' };
  if (allow) {
    const { error } = await admin.from('mcp_access')
      .upsert(target.map((p) => ({ employee_id: p.id, granted_by: user.id })), { onConflict: 'employee_id', ignoreDuplicates: true });
    if (error) return FAIL;
  } else {
    for (let i = 0; i < target.length; i += 150) { // .in() terlalu panjang bila sekaligus
      const { error } = await admin.from('mcp_access').delete().in('employee_id', target.slice(i, i + 150).map((p) => p.id));
      if (error) return FAIL;
    }
  }

  const one = target.length === 1 ? target[0] : null;
  await logHrdAction({
    action: allow ? 'access.grant_claude' : 'access.revoke_claude', category: 'pegawai',
    summary: `${allow ? 'Memberi' : 'Mencabut'} akses koneksi Claude untuk ${one ? one.name : `${target.length} pegawai`}`,
    targetType: 'employee', targetId: one?.id ?? null, targetLabel: one?.name ?? null,
    meta: one ? undefined : { names: target.map((p) => p.name) },
  });
  revalidatePath('/admin/akses');
  return { ok: true, count: target.length };
}

/**
 * Saklar darurat koneksi Claude (0071): mati = semua panggilan Claude ditolak seketika, tanpa deploy. Hanya HRD penuh;
 * tercatat di Log Aktivitas (Log Akses).
 */
export async function setClaudeSwitch(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const on = z.boolean().safeParse(raw);
  if (!on.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isFullHrd(me)) return { ok: false, error: 'Hanya HRD Admin dengan akses penuh yang dapat mengubah saklar ini.' };
  if (!(await setMcpSwitch(on.data, user.id))) return { ok: false, error: 'Gagal menyimpan. Hubungi admin aplikasi.' };
  await logHrdAction({
    action: 'access.claude_switch', category: 'pegawai',
    summary: on.data ? 'Menyalakan lagi koneksi Claude untuk semua orang' : 'Mematikan koneksi Claude untuk semua orang (saklar darurat)',
  });
  revalidatePath('/admin/akses');
  return { ok: true };
}
