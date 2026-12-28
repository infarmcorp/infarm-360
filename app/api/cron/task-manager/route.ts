import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { appBaseUrl } from '@/lib/app-url';
import { sendTaskSnapshot } from '@/lib/task-manager';

/**
 * CRON — kirim jumlah penilaian 360° ke Infarm Task Manager (lib/task-manager.ts, TEKNIS.md §3.7).
 * Dipanggil GitHub Actions (.github/workflows/task-manager-cron.yml) tiap jam, cadangan kiriman langsung
 * (lib/task-manager-notify.ts). Bukan endpoint publik: wajib
 * `Authorization: Bearer $CRON_SECRET`; tanpa CRON_SECRET di env SELALU menolak. Jawabannya hanya jumlah, tanpa email.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const out = await sendTaskSnapshot(createAdminClient(), await appBaseUrl());
  return NextResponse.json({ ...out, checkedAt: new Date().toISOString() }, { status: out.ok ? 200 : 500 });
}
