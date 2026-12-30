'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plug, Trash2 } from 'lucide-react';
import { Button } from '@/components/button';
import { CARD, CardTitle, Note } from '@/components/infarm-ui';
import { StatusChip } from '@/components/status-chip';
import { callAction } from '@/lib/call-action';
import { PLAN_ITEM_FIELDS, type PlanItem } from '@/lib/dev-plan';
import { applyPlanProposal, discardPlanProposal } from './actions';

/**
 * Usulan rencana dari Claude (0071). Rencana baru berubah setelah pemiliknya menekan Pakai Usulan: isi draf diganti
 * usulan ini, lalu tetap bisa diedit sebelum dikirim ke atasan. Saat rencana terkunci, usulan hanya bisa dibuang.
 */
export function PlanProposalCard({ periodId, items, at, editable, currentCount }: {
  periodId: string; items: PlanItem[]; at: string; editable: boolean; currentCount: number;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function run(fn: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(null);
    start(async () => {
      const r = await callAction(fn);
      if (!r.ok) { setError(r.error); return; }
      router.refresh();
    });
  }

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle icon={Plug}>Usulan dari Claude</CardTitle>
        <StatusChip tone="warn">Belum dipakai</StatusChip>
      </div>
      <p className="mt-1 text-xs text-ink-soft">
        Disimpan lewat Claude pada {new Date(at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })} WIB.
        Rencana Anda belum berubah. Periksa isinya; bila sesuai, tekan Pakai Usulan
        {currentCount > 0 ? ` (isi draf saat ini, ${currentCount} prioritas, akan diganti)` : ''}. Setelah itu isinya tetap bisa Anda ubah.
      </p>
      <div className="mt-3 space-y-3">
        {items.map((it, i) => (
          <div key={i} className="rounded-xl border border-line">
            <p className="border-b border-line-soft px-3 py-2 text-xs font-bold text-ink">Prioritas {i + 1}</p>
            <dl className="divide-y divide-line-soft px-3">
              {PLAN_ITEM_FIELDS.map((f) => (
                <div key={f.key} className="grid gap-1 py-2 sm:grid-cols-[200px_1fr] sm:gap-3">
                  <dt className="text-xs font-semibold text-ink-soft">{f.label}</dt>
                  <dd className="whitespace-pre-line text-[13px] text-ink">{it[f.key] || <span className="text-ink-faint">—</span>}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {!editable && <div className="mt-3"><Note tone="warn">Rencana ini sedang ditinjau, sudah disepakati, atau sudah ditutup HRD, jadi usulan tidak bisa dipakai.</Note></div>}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {error && <span className="mr-auto text-xs font-semibold text-danger-ink">{error}</span>}
        <Button variant="ghost" disabled={busy} onClick={() => run(() => discardPlanProposal(periodId))} className="min-h-9">
          <Trash2 className="h-4 w-4" /> Buang
        </Button>
        {editable && (
          <Button disabled={busy} onClick={() => run(() => applyPlanProposal(periodId))} className="min-h-9">
            <Check className="h-4 w-4" /> Pakai Usulan
          </Button>
        )}
      </div>
    </section>
  );
}
