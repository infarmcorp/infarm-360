'use client';

import { useState } from 'react';
import { Button } from '@/components/button';
import { PermissionPicker, type ClaudeReach } from '@/components/claude-permissions';
import { callAction } from '@/lib/call-action';
import { decideConsent } from './actions';

export function ConsentForm({ authorizationId, reach }: { authorizationId: string; reach: ClaudeReach }) {
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const res = await callAction(() => decideConsent({ authorizationId, approve, write }));
    if (res.ok) { window.location.assign(res.url); return; }
    setBusy(false);
    setError(res.error);
  }

  return (
    <div className="space-y-3">
      <PermissionPicker reach={reach} write={write} onWrite={setWrite} disabled={busy} />
      <p className="text-xs text-ink-soft">
        {reach.hrd.includes('laporan')
          ? 'Nama penilai tidak dikirim; komentar anonim dikirim dengan nama disamarkan. Jangan pakai akun Claude bersama.'
          : 'Nama penilai dan komentar asli tidak dikirim.'}{' '}
        Jawaban tersimpan di riwayat chat Claude Anda. Izin bisa diubah di Akun Saya.
      </p>
      {error && <p className="text-xs text-danger-ink">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="w-32" disabled={busy} onClick={() => decide(false)}>Tolak</Button>
        <Button className="w-32" disabled={busy} onClick={() => decide(true)}>{busy ? 'Memproses…' : 'Izinkan'}</Button>
      </div>
    </div>
  );
}
