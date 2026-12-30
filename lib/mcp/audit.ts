/**
 * Log Aktivitas untuk perubahan koneksi Claude milik sendiri (audit MCP temuan 14). BUKAN Server Action: dipanggil hanya
 * dari aksi yang sudah memeriksa sesi (akun/claude-actions.ts, oauth/consent/actions.ts).
 */
import { createClient } from '@/lib/supabase/server';
import { logAuditAsService } from '@/lib/audit/log';

/** Perubahan izin & sambungan Claude milik sendiri masuk Log Aktivitas (audit MCP temuan 14). Best-effort. */
export async function logClaudeChange(userId: string, action: 'connect' | 'disconnect' | 'write_on' | 'write_off', name?: string | null) {
  const summary = {
    connect: 'Menyambungkan akun Claude', disconnect: 'Memutuskan akses Claude',
    write_on: 'Menyalakan izin Tulis koneksi Claude', write_off: 'Mematikan izin Tulis koneksi Claude',
  }[action];
  let who = name;
  if (who === undefined) {
    const { data } = await (await createClient()).from('employees').select('name').eq('id', userId).maybeSingle();
    who = data?.name ?? null;
  }
  await logAuditAsService({
    action: `access.claude_${action}`, category: 'pegawai', summary, targetType: 'employee', targetId: userId, targetLabel: who,
  }, { id: userId, name: who });
}

