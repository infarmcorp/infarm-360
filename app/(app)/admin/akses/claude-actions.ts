'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { fetchAllByIds } from '@/lib/supabase/paginate';
import { isAppAdmin } from '@/lib/auth/roles';
import { logHrdAction } from '@/lib/audit/log';
import { mcpEnabled } from '@/lib/mcp/config';
import { setMcpSwitch } from '@/lib/mcp/guard';
import { setMcpBlock } from '@/lib/mcp/access';

const Input = z.object({ employeeIds: z.array(z.string().uuid()).min(1).max(500), block: z.boolean() });

/**
 * Blokir / buka blokir koneksi Claude (0076) untuk satu atau banyak pegawai. Hanya Administrator Sistem (0078). Sejak 2026-12-29 semua
 * pegawai aktif boleh menyambungkan tanpa diberi akses (pemilik); blokir = pengecualian, berlaku pada panggilan berikutnya.
 * Tak ada yang memblokir dirinya sendiri (mencegah terkunci tanpa sengaja). `count` = yang benar-benar diproses.
 */
export async function setClaudeBlock(raw: unknown): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const { block } = parsed.data;
  const wanted = [...new Set(parsed.data.employeeIds)];

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isAppAdmin(me)) return { ok: false, error: 'Hanya Administrator Sistem yang dapat mengatur koneksi Claude.' };

  const admin = createAdminClient();
  let people: { id: string; name: string; is_active: boolean; is_external: boolean }[];
  try {
    people = await fetchAllByIds(wanted, (ids, from, to) =>
      admin.from('employees').select('id, name, is_active, is_external').in('id', ids).order('id').range(from, to));
  } catch {
    return { ok: false, error: 'Gagal membaca data pegawai. Coba lagi.' };
  }
  const target = people.filter((p) => !p.is_external && (!block || p.id !== user.id));
  if (!target.length) return { ok: false, error: block && people.some((p) => p.id === user.id) ? 'Anda tidak dapat memblokir diri sendiri.' : 'Pegawai tidak ditemukan.' };

  if (!(await setMcpBlock(target.map((p) => p.id), block, user.id))) return { ok: false, error: 'Gagal menyimpan. Hubungi admin aplikasi.' };

  const one = target.length === 1 ? target[0] : null;
  await logHrdAction({
    action: block ? 'access.block_claude' : 'access.unblock_claude', category: 'pegawai',
    summary: `${block ? 'Memblokir' : 'Membuka blokir'} koneksi Claude untuk ${one ? one.name : `${target.length} pegawai`}`,
    targetType: 'employee', targetId: one?.id ?? null, targetLabel: one?.name ?? null,
    meta: one ? undefined : { names: target.map((p) => p.name) },
  });
  revalidatePath('/admin/akses');
  return { ok: true, count: target.length };
}

/**
 * Saklar darurat koneksi Claude (0071): mati = semua panggilan Claude ditolak seketika, tanpa deploy. Hanya Administrator Sistem;
 * tercatat di Log Aktivitas (Log Akses).
 */
export async function setClaudeSwitch(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const on = z.boolean().safeParse(raw);
  if (!on.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isAppAdmin(me)) return { ok: false, error: 'Hanya Administrator Sistem yang dapat mengubah saklar ini.' };
  if (!(await setMcpSwitch(on.data, user.id))) return { ok: false, error: 'Gagal menyimpan. Hubungi admin aplikasi.' };
  await logHrdAction({
    action: 'access.claude_switch', category: 'pegawai',
    summary: on.data ? 'Menyalakan lagi koneksi Claude untuk semua orang' : 'Mematikan koneksi Claude untuk semua orang (saklar darurat)',
  });
  revalidatePath('/admin/akses');
  return { ok: true };
}
