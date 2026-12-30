'use client';

import { useState, useTransition } from 'react';
import { Check, ChevronDown, Copy, Plug } from 'lucide-react';
import { Button } from '@/components/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CARD, CardTitle, Note } from '@/components/infarm-ui';
import { StatusChip } from '@/components/status-chip';
import { formatWib } from '@/lib/late';
import { callAction } from '@/lib/call-action';
import { PermissionPicker, type ClaudeReach } from '@/components/claude-permissions';
import { disconnectClaude, setClaudeWrite } from './claude-actions';

export type ClaudeConnection = { reach: ClaudeReach; url: string; clientId: string; connected: boolean; canWrite: boolean; lastUsed: string | null };

/** Isi kartu Koneksi Claude: sudah terhubung = izinnya; belum = langkah menyambungkan. */
export function ClaudeCard({ reach, url, clientId, connected, canWrite, lastUsed }: ClaudeConnection) {
  const [ask, setAsk] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function disconnect() {
    start(async () => {
      const res = await callAction(() => disconnectClaude());
      setAsk(false);
      setError(res.ok ? null : res.error);
    });
  }

  function changeWrite(write: boolean) {
    start(async () => {
      const res = await callAction(() => setClaudeWrite(write));
      setError(res.ok ? null : res.error);
    });
  }

  return (
    <section className={`${CARD} flex min-w-0 flex-col gap-3`}>
      <div>
        <div className="flex items-center justify-between gap-2">
          <CardTitle icon={Plug}>Koneksi Claude</CardTitle>
          <StatusChip tone={connected ? 'brand' : 'neutral'}>{connected ? 'Terhubung' : 'Belum terhubung'}</StatusChip>
        </div>
        <p className="mt-1 text-xs text-ink-soft">
          Tanyakan data penilaian lewat Claude, sesuai akses Anda di website ini. Jawaban tersimpan di riwayat chat akun Claude Anda.
          Matikan izin pelatihan AI di Settings → Privacy pada Claude.
        </p>
      </div>
      {connected && (lastUsed
        ? <p className="text-xs text-ink-soft">Terakhir dipakai Claude: <span className="font-mono">{formatWib(lastUsed)}</span></p>
        : <Note tone="warn">Belum dipakai Claude sejak tersambung. Bila Claude menjawab sebagai akun lain, login di website sebagai akun itu, tekan Putuskan akses, lalu sambungkan lagi.</Note>)}
      {error && <p className="text-xs text-danger-ink">{error}</p>}
      {connected && <PermissionPicker reach={reach} write={canWrite} onWrite={changeWrite} disabled={busy} />}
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
        Claude tidak bisa lagi membaca data Anda. Chat yang sudah ada tetap tersimpan di akun Claude Anda.
      </ConfirmDialog>
    </section>
  );
}

function Steps({ url, clientId }: { url: string; clientId: string }) {
  return (
    <ol className="grid grid-cols-1 gap-3">
      <Step n={1}>Di Claude, buka <b className="text-ink">Settings → Connectors → Add custom connector</b>.</Step>
      <Step n={2}>Tempel link ini.<CopyField value={url} /></Step>
      <Step n={3}>Buka pengaturan lanjutan, isi Client ID. Kosongkan Client secret.<CopyField value={clientId} /></Step>
      <Step n={4}>Klik <b className="text-ink">Connect</b>, login ulang ke website ini (selalu diminta tiap menyambungkan), pilih izinnya, lalu klik <b className="text-ink">Izinkan</b>.</Step>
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
