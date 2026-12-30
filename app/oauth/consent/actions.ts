'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { canWriteRole, mcpEligibility, setMcpWrite } from '@/lib/mcp/access';
import { logClaudeChange } from '@/lib/mcp/audit';
import { isClaudeCallback, mcpEnabled } from '@/lib/mcp/config';
import { readConsent } from '@/lib/mcp/consent';
import { isFreshLogin } from '@/lib/mcp/fresh-login';

const Input = z.object({ authorizationId: z.string().min(1).max(200), approve: z.boolean(), write: z.boolean() });

/** Setujui/tolak permintaan koneksi Claude. Semua syarat halaman diperiksa ulang di sini. */
export async function decideConsent(raw: unknown): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success || !mcpEnabled()) return { ok: false, error: 'Permintaan tidak valid.' };
  const { authorizationId, approve, write } = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sesi berakhir. Silakan login ulang.' };
  // Menyetujui wajib login baru (sama dengan halaman); menolak boleh kapan saja.
  if (approve) {
    const { data: session } = await supabase.auth.getClaims();
    if (!isFreshLogin(session?.claims?.amr)) return { ok: false, error: 'Login ulang dulu (sandi atau Google), lalu ulangi dari Claude.' };
  }
  const who = await mcpEligibility(user.id);
  if (!who.ok) return { ok: false, error: 'Akun Anda tidak dapat memakai koneksi ini.' };

  // Dibaca baru di sini (bukan saat halaman tampil), jadi permintaan terkunci ke akun yang menekan tombol, bukan akun sebelum "Ganti akun".
  const request = await readConsent(supabase, user.id, authorizationId);
  if (request.kind === 'redirect') return { ok: true, url: request.url }; // sudah pernah disetujui akun ini
  if (request.kind !== 'ask') return { ok: false, error: 'Permintaan sudah kedaluwarsa. Tutup halaman ini, lalu tekan Connect lagi di Claude.' };

  if (approve && write && !canWriteRole(who.actor.role)) return { ok: false, error: 'Izin Tulis belum tersedia untuk Direksi. Lanjutkan dengan Baca saja.' };
  // Disimpan SEBELUM disetujui: sambungan tak pernah hidup dengan izin yang lebih luas dari pilihan ini.
  if (approve && !(await setMcpWrite(user.id, write))) {
    return { ok: false, error: write ? 'Izin Tulis belum bisa dipakai. Lanjutkan dengan Baca saja.' : 'Gagal menyimpan izin. Coba lagi.' };
  }

  const opts = { skipBrowserRedirect: true };
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(authorizationId, opts)
    : await supabase.auth.oauth.denyAuthorization(authorizationId, opts);
  if (error || !data || !isClaudeCallback(data.redirect_url)) return { ok: false, error: 'Gagal memproses. Ulangi dari Claude.' };
  if (approve) {
    await logClaudeChange(user.id, 'connect', who.actor.name);
    if (write) await logClaudeChange(user.id, 'write_on', who.actor.name);
  }
  return { ok: true, url: data.redirect_url };
}
