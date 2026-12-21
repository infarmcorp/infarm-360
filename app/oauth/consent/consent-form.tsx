'use client';

import { useState } from 'react';
import { Button } from '@/components/button';
import { PermissionPicker } from '@/components/claude-permissions';
import { callAction } from '@/lib/call-action';
import type { Connector } from '@/lib/mcp/config';
import { decideConsent } from './actions';

export function ConsentForm({ authorizationId, connector }: { authorizationId: string; connector: Connector }) {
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
      <PermissionPicker connector={connector} write={write} onWrite={setWrite} disabled={busy} />
      <p className="text-xs text-ink-soft">
        {connector === 'hrd'
          ? 'Nama penilai tidak dikirim, tetapi komentarnya dikirim apa adanya dan bisa menyebut nama orang. Pakai akun Claude kantor, bukan akun pribadi.'
          : 'Claude tidak dapat melihat nama atau komentar asli penilai, atau membuka laporan orang lain.'}{' '}
        Jawaban tersimpan di riwayat chat akun Claude Anda. Izin bisa diubah kapan saja di Akun Saya.
      </p>
      {error && <p className="text-xs text-danger-ink">{error}</p>}
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" disabled={busy} onClick={() => decide(false)}>Tolak</Button>
        <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>{busy ? 'Memproses…' : 'Izinkan'}</Button>
      </div>
    </div>
  );
}
