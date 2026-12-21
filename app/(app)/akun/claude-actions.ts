'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { mcpClientIds, mcpEnabled, type Connector } from '@/lib/mcp/config';
import { mcpEligibility, setMcpWrite } from '@/lib/mcp/access';

const ConnectorInput = z.enum(['pegawai', 'hrd']);

/** Putuskan sambungan satu konektor milik pengguna ini. Token lama langsung ditolak alat MCP. */
export async function disconnectClaude(rawConnector: Connector = 'pegawai'): Promise<{ ok: true } | { ok: false; error: string }> {
  const connector = ConnectorInput.safeParse(rawConnector);
  if (!connector.success) return { ok: false, error: 'Permintaan tidak valid.' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };

  await setMcpWrite(user.id, false, connector.data); // sambungan berikutnya mulai lagi dari hanya baca
  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) return { ok: false, error: 'Gagal memeriksa sambungan. Coba lagi.' };
  const known = new Set(mcpClientIds(process.env, connector.data));
  for (const g of (data ?? []).filter((x) => known.has(x.client.id))) {
    const { error: e } = await supabase.auth.oauth.revokeGrant({ clientId: g.client.id });
    if (e) return { ok: false, error: 'Gagal memutuskan akses. Coba lagi.' };
  }
  revalidatePath('/akun');
  return { ok: true };
}

/** Nyalakan / matikan izin Tulis. Berlaku pada panggilan Claude berikutnya. */
export async function setClaudeWrite(raw: unknown, rawConnector: Connector = 'pegawai'): Promise<{ ok: true } | { ok: false; error: string }> {
  const write = z.boolean().safeParse(raw);
  const connector = ConnectorInput.safeParse(rawConnector);
  if (!write.success || !connector.success || !mcpEnabled(process.env, connector.data)) return { ok: false, error: 'Permintaan tidak valid.' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const who = await mcpEligibility(user.id);
  if (!who.ok || (connector.data === 'hrd' && !who.hrd)) return { ok: false, error: 'Akun Anda belum diberi akses koneksi Claude.' };
  if (!(await setMcpWrite(user.id, write.data, connector.data))) return { ok: false, error: 'Izin belum bisa diubah. Hubungi admin aplikasi.' };
  revalidatePath('/akun');
  return { ok: true };
}
