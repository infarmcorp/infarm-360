import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { appBaseUrl } from '@/lib/app-url';
import { hasFinishedDuties, sendTaskSnapshot } from '@/lib/task-manager';

/**
 * Alamat tombol "Buka Infarm 360". Versi uji memakai alamat branch-nya sendiri: `appBaseUrl` selalu menunjuk website asli.
 */
async function taskBaseUrl(): Promise<string> {
  const branch = process.env.VERCEL_ENV === 'preview' ? process.env.VERCEL_BRANCH_URL : undefined;
  return branch && !process.env.NEXT_PUBLIC_APP_URL ? `https://${branch}` : appBaseUrl();
}

/**
 * Kiriman LANGSUNG ke Infarm Task Manager (TEKNIS.md §3.7): panggil dari Server Action SETELAH perubahan tersimpan. Berjalan
 * sesudah jawaban dikirim, jadi tidak memperlambat tombol, dan tidak pernah menggagalkan aksinya. Hanya dicoba sekali; yang
 * gagal dibetulkan jadwal tiap jam. `assessorId` = kirim hanya bila penilai itu sudah menyelesaikan semua penilaiannya.
 */
export function notifyTaskManager(assessorId?: string): void {
  if (!process.env.TASK_MANAGER_URL?.trim() || !process.env.TASK_MANAGER_TOKEN?.trim()) return;
  try {
    after(async () => {
      try {
        const db = createAdminClient();
        if (assessorId && !(await hasFinishedDuties(db, assessorId))) return;
        const out = await sendTaskSnapshot(db, await taskBaseUrl());
        if (!out.ok) console.error('[task-manager]', out.error);
      } catch {
        console.error('[task-manager] kiriman langsung gagal, menunggu jadwal');
      }
    });
  } catch {
    console.error('[task-manager] kiriman langsung tidak bisa dijadwalkan');
  }
}
