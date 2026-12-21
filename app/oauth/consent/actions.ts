'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { activeEmployee } from '@/lib/mcp/auth';
import { isClaudeCallback, mcpEnabled } from '@/lib/mcp/config';
import { readConsent } from '@/lib/mcp/consent';

const Input = z.object({ authorizationId: z.string().min(1).max(200), approve: z.boolean() });

/** Setujui/tolak permintaan koneksi Claude. Semua syarat halaman diperiksa ulang di sini. */
export async function decideConsent(raw: unknown): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const { authorizationId, approve } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  const emp = await activeEmployee(user.id);
  if (!emp || emp === 'error') return { ok: false, error: 'Akun Anda tidak dapat memakai koneksi ini.' };

  const request = await readConsent(supabase, user.id, authorizationId);
  if (request.kind !== 'ask') return { ok: false, error: 'Permintaan sudah kedaluwarsa. Ulangi dari Claude.' };

  const opts = { skipBrowserRedirect: true };
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(authorizationId, opts)
    : await supabase.auth.oauth.denyAuthorization(authorizationId, opts);
  if (error || !data || !isClaudeCallback(data.redirect_url)) return { ok: false, error: 'Gagal memproses. Ulangi dari Claude.' };
  return { ok: true, url: data.redirect_url };
}
