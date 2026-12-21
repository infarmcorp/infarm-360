'use client';

import { useState, useTransition } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { Button } from '@/components/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { StatusChip } from '@/components/status-chip';
import { callAction } from '@/lib/call-action';
import { PermissionPicker } from '@/components/claude-permissions';
import type { Connector } from '@/lib/mcp/config';
import { disconnectClaude, setClaudeWrite } from './claude-actions';

export type ClaudeConnection = { connector: Connector; url: string; clientId: string; connected: boolean; canWrite: boolean };

const COPY: Record<Connector, { title: string; intro: string }> = {
  pegawai: { title: 'Konektor Pegawai', intro: 'Bertanya tentang hasil Anda sendiri. Tidak memuat komentar penilai. Akun Claude gratis cukup.' },
  hrd: { title: 'Konektor HRD', intro: 'Meringkas 360° pegawai lain dari komentar anonim. Pakai akun Claude kantor.' },
};

/** Satu konektor Claude: sudah terhubung = izinnya; belum = langkah menyambungkan. */
export function ClaudeCard({ connector, url, clientId, connected, canWrite }: ClaudeConnection) {
  const [ask, setAsk] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function disconnect() {
    start(async () => {
      const res = await callAction(() => disconnectClaude(connector));
      setAsk(false);
      setError(res.ok ? null : res.error);
    });
  }

  function changeWrite(write: boolean) {
    start(async () => {
      const res = await callAction(() => setClaudeWrite(write, connector));
      setError(res.ok ? null : res.error);
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-line p-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ink">{COPY[connector].title}</h3>
          <StatusChip tone={connected ? 'brand' : 'neutral'}>{connected ? 'Terhubung' : 'Belum terhubung'}</StatusChip>
        </div>
        <p className="mt-1 text-xs text-ink-soft">{COPY[connector].intro}</p>
      </div>
      {error && <p className="text-xs text-danger-ink">{error}</p>}
      {connected && <PermissionPicker connector={connector} write={canWrite} onWrite={changeWrite} disabled={busy} />}
      {(!connected || open) && <Steps url={url} clientId={clientId} />}
      {connected && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setOpen(!open)} className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-ink-soft hover:text-brand">
            Cara menyambungkan <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          <Button variant="danger" size="sm" disabled={busy} onClick={() => setAsk(true)}>Putuskan akses</Button>
        </div>
      )}
      <ConfirmDialog open={ask} title="Putuskan akses Claude?" confirmLabel="Putuskan" busy={busy} onConfirm={disconnect} onCancel={() => setAsk(false)}>
        Claude tidak bisa lagi membaca data lewat {COPY[connector].title}. Chat yang sudah ada tetap tersimpan di akun Claude Anda.
      </ConfirmDialog>
    </div>
  );
}

function Steps({ url, clientId }: { url: string; clientId: string }) {
  return (
    <ol className="grid grid-cols-1 gap-3">
      <Step n={1}>Di Claude, buka <b className="text-ink">Settings → Connectors → Add custom connector</b>.</Step>
      <Step n={2}>Tempel link ini.<CopyField value={url} /></Step>
      <Step n={3}>Buka pengaturan lanjutan, isi Client ID. Kosongkan Client secret.<CopyField value={clientId} /></Step>
      <Step n={4}>Klik <b className="text-ink">Connect</b>, login ke website ini, pilih izinnya, lalu klik <b className="text-ink">Izinkan</b>.</Step>
    </ol>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 gap-2.5 text-xs text-ink-soft">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-tint font-mono text-[11px] font-bold text-brand-ink">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false); // browser menolak akses clipboard: teks tetap bisa dipilih manual
    }
  }
  return (
    <div className="mt-1.5 flex items-center rounded-control border border-line bg-infarm-surface pl-3">
      <code title={value} className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap font-mono text-xs text-ink [scrollbar-width:none]">{value}</code>
      <button type="button" onClick={copy} className="inline-flex min-h-8 shrink-0 items-center gap-1 px-3 text-xs font-semibold text-brand-ink hover:text-brand">
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        {copied ? 'Tersalin' : 'Salin'}
      </button>
    </div>
  );
}
