'use client';

import { useState } from 'react';
import { Button } from '@/components/button';
import { callAction } from '@/lib/call-action';
import { decideConsent } from './actions';

export function ConsentForm({ authorizationId }: { authorizationId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const res = await callAction(() => decideConsent({ authorizationId, approve }));
    if (res.ok) { window.location.assign(res.url); return; }
    setBusy(false);
    setError(res.error);
  }

  return (
    <div className="space-y-2">
      {error && <p className="text-xs text-danger-ink">{error}</p>}
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" disabled={busy} onClick={() => decide(false)}>Tolak</Button>
        <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>{busy ? 'Memproses…' : 'Izinkan'}</Button>
      </div>
    </div>
  );
}
