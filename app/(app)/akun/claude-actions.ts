'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { mcpClientIds, mcpEnabled } from '@/lib/mcp/config';
import { canWriteRole, mcpEligibility, setMcpWrite } from '@/lib/mcp/access';
import { logClaudeChange } from '@/lib/mcp/audit';

/** Putuskan sambungan Claude milik pengguna ini. Token lama langsung ditolak alat MCP. */
export async function disconnectClaude(): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };

  await setMcpWrite(user.id, false); // sambungan berikutnya mulai lagi dari hanya baca
  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) return { ok: false, error: 'Gagal memeriksa sambungan. Coba lagi.' };
  const known = new Set(mcpClientIds());
  for (const g of (data ?? []).filter((x) => known.has(x.client.id))) {
    const { error: e } = await supabase.auth.oauth.revokeGrant({ clientId: g.client.id });
    if (e) return { ok: false, error: 'Gagal memutuskan akses. Coba lagi.' };
  }
  await logClaudeChange(user.id, 'disconnect');
  revalidatePath('/akun');
  return { ok: true };
}

/** Nyalakan / matikan izin Tulis. Berlaku pada panggilan Claude berikutnya. */
export async function setClaudeWrite(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const write = z.boolean().safeParse(raw);
  if (!write.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const who = await mcpEligibility(user.id);
  if (!who.ok) return { ok: false, error: who.reason === 'blocked' ? 'Koneksi Claude untuk akun Anda sedang dimatikan. Hubungi HRD bila perlu dibuka kembali.' : 'Akun Anda tidak dapat memakai koneksi Claude.' };
  if (write.data && !canWriteRole(who.actor.role)) return { ok: false, error: 'Izin Tulis belum tersedia untuk Direksi.' };
  if (!(await setMcpWrite(user.id, write.data))) return { ok: false, error: 'Izin belum bisa diubah. Hubungi admin aplikasi.' };
  await logClaudeChange(user.id, write.data ? 'write_on' : 'write_off', who.actor.name);
  revalidatePath('/akun');
  return { ok: true };
}
