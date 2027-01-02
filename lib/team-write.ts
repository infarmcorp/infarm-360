/**
 * Ganti susunan tim secara UTUH (0080): atasan pegawai, anggota tim koordinator, pencabutan koordinator.
 * Hasil = pesan gagal, atau null bila berhasil. Gagal = susunan lama tetap. Otorisasi & aturan peran di pemanggil.
 *
 * Cadangan sebelum 0080 terpasang: yang baru DITAMBAH dulu, baru yang lama dihapus, sehingga kegagalan di tengah tak
 * pernah mengosongkan susunan; jumlah baris terhapus diperiksa karena penolakan akses tidak memunculkan galat.
 */
import type { createClient } from '@/lib/supabase/server';
import { rpcMissing } from '@/lib/supabase/rpc';

type SB = Awaited<ReturnType<typeof createClient>>;
const DENIED = 'akses ditolak';

export async function setBoss(db: SB, employeeId: string, bossId: string | null, leaveCoordinator: boolean): Promise<string | null> {
  const { error } = await db.rpc('employee_set_boss', { p_employee: employeeId, p_boss: bossId, p_leave_coordinator: leaveCoordinator });
  if (!rpcMissing(error)) return error?.message ?? null;

  if (leaveCoordinator) {
    const { data: links, error: readErr } = await db.from('coordinator_team_members').select('coordinator_id').eq('employee_id', employeeId);
    if (readErr) return readErr.message;
    if (links.length) {
      const { data: gone, error: delErr } = await db.from('coordinator_team_members').delete().eq('employee_id', employeeId).select('coordinator_id');
      if (delErr || gone.length !== links.length) return delErr?.message ?? DENIED;
    }
  }
  const { data: current, error: curErr } = await db.from('spv_team_members').select('spv_id').eq('employee_id', employeeId);
  if (curErr) return curErr.message;
  const old = current.map((r) => r.spv_id);
  if (bossId && !old.includes(bossId)) {
    const { error: insErr } = await db.from('spv_team_members').insert({ spv_id: bossId, employee_id: employeeId });
    if (insErr) return insErr.message;
  }
  const drop = old.filter((id) => id !== bossId);
  if (drop.length) {
    const { data: gone, error: delErr } = await db.from('spv_team_members').delete().eq('employee_id', employeeId).in('spv_id', drop).select('spv_id');
    if (delErr || gone.length !== drop.length) return delErr?.message ?? DENIED;
  }
  return null;
}

export async function setCoordinatorMembers(db: SB, coordinatorId: string, memberIds: string[]): Promise<string | null> {
  const { error } = await db.rpc('coordinator_set_team', { p_coordinator: coordinatorId, p_members: memberIds });
  if (!rpcMissing(error)) return error?.message ?? null;

  const { data: current, error: curErr } = await db.from('coordinator_team_members').select('employee_id').eq('coordinator_id', coordinatorId);
  if (curErr) return curErr.message;
  const old = current.map((r) => r.employee_id);
  const add = memberIds.filter((id) => !old.includes(id));
  if (add.length) {
    const { error: insErr } = await db.from('coordinator_team_members').insert(add.map((employee_id) => ({ coordinator_id: coordinatorId, employee_id })));
    if (insErr) return insErr.message;
  }
  const drop = old.filter((id) => !memberIds.includes(id));
  if (drop.length) {
    const { data: gone, error: delErr } = await db.from('coordinator_team_members').delete().eq('coordinator_id', coordinatorId).in('employee_id', drop).select('employee_id');
    if (delErr || gone.length !== drop.length) return delErr?.message ?? DENIED;
  }
  return null;
}

export async function revokeCoordinator(db: SB, coordinatorId: string): Promise<string | null> {
  const { error } = await db.rpc('coordinator_revoke', { p_coordinator: coordinatorId });
  if (!rpcMissing(error)) return error?.message ?? null;

  const { error: updErr } = await db.from('employees').update({ is_coordinator: false }).eq('id', coordinatorId);
  if (updErr) return updErr.message;
  const { error: delErr } = await db.from('coordinator_team_members').delete().eq('coordinator_id', coordinatorId);
  return delErr?.message ?? null;
}
