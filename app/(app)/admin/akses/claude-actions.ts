'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { isFullHrd } from '@/lib/auth/roles';
import { logHrdAction } from '@/lib/audit/log';
import { mcpEnabled } from '@/lib/mcp/config';

const Input = z.object({ employeeId: z.string().uuid(), allow: z.boolean() });

/**
 * Beri / cabut akses koneksi Claude (0068). Hanya HRD penuh. Boleh untuk diri sendiri: akses ini hanya membuka
 * laporan Final miliknya, yang memang sudah bisa ia baca — bukan kenaikan wewenang.
 */
export async function setClaudeAccess(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const { employeeId, allow } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, hrd_sections').eq('id', user.id).maybeSingle();
  if (!isFullHrd(me)) return { ok: false, error: 'Hanya HRD Admin dengan akses penuh yang dapat mengatur akses.' };

  const admin = createAdminClient();
  const { data: emp } = await admin.from('employees').select('name, is_active, is_external').eq('id', employeeId).maybeSingle();
  if (!emp) return { ok: false, error: 'Pegawai tidak ditemukan.' };
  if (allow && (!emp.is_active || emp.is_external)) return { ok: false, error: 'Hanya pegawai aktif yang dapat diberi akses.' };

  const { error } = allow
    ? await admin.from('mcp_access').upsert({ employee_id: employeeId, granted_by: user.id })
    : await admin.from('mcp_access').delete().eq('employee_id', employeeId);
  if (error) return { ok: false, error: 'Gagal menyimpan. Hubungi admin aplikasi.' };

  await logHrdAction({
    action: allow ? 'access.grant_claude' : 'access.revoke_claude', category: 'pegawai',
    summary: `${allow ? 'Memberi' : 'Mencabut'} akses koneksi Claude untuk ${emp.name}`,
    targetType: 'employee', targetId: employeeId, targetLabel: emp.name,
  });
  revalidatePath('/admin/akses');
  return { ok: true };
}
