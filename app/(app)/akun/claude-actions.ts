'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { mcpClientIds } from '@/lib/mcp/config';

/** Putuskan semua sambungan Claude milik pengguna ini. Token lama langsung ditolak alat MCP. */
export async function disconnectClaude(): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };

  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) return { ok: false, error: 'Gagal memeriksa sambungan. Coba lagi.' };
  const known = new Set(mcpClientIds());
  for (const g of (data ?? []).filter((x) => known.has(x.client.id))) {
    const { error: e } = await supabase.auth.oauth.revokeGrant({ clientId: g.client.id });
    if (e) return { ok: false, error: 'Gagal memutuskan akses. Coba lagi.' };
  }
  revalidatePath('/akun');
  return { ok: true };
}
