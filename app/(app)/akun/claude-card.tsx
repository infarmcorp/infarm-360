'use client';

import { useState, useTransition } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { StatusChip } from '@/components/status-chip';
import { Note } from '@/components/infarm-ui';
import { callAction } from '@/lib/call-action';
import { PermissionPicker } from '@/components/claude-permissions';
import type { Connector } from '@/lib/mcp/config';
import { disconnectClaude, setClaudeWrite } from './claude-actions';

const COPY: Record<Connector, { intro: string; note: string }> = {
  pegawai: {
    intro: 'Tanya hasil penilaian Anda langsung di Claude, misalnya "Bandingkan hasil Q2 dan Q3 saya". Akun Claude gratis cukup.',
    note: 'Claude hanya membuka data Anda sendiri.',
  },
  hrd: {
    intro: 'Bantu meringkas umpan balik 360° periode aktif, misalnya "Laporan mana yang belum diringkas?".',
    note: 'Pakai akun Claude kantor: bahannya komentar tentang pegawai lain. Nama penilai tidak dikirim.',
  },
};

/** Isi kartu koneksi Claude satu konektor: alamat, langkah, izin, dan pemutusan akses. */
export function ClaudeCard({ connector, url, clientId, connected, canWrite }: { connector: Connector; url: string; clientId: string; connected: boolean; canWrite: boolean }) {
  const [ask, setAsk] = useState(false);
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
    <div className="grid gap-3">
      <p className="text-[13px] text-ink-soft">{COPY[connector].intro}</p>
      <CopyField label="Link konektor" value={url} />
      <CopyField label="Client ID" value={clientId} />
      <ol className="list-decimal pl-5 space-y-1 text-[13px] text-ink-soft">
        <li>Di Claude, buka <strong className="text-ink">Settings → Connectors → Add custom connector</strong>.</li>
        <li>Tempel link konektor. Isi Client ID di pengaturan lanjutan; kosongkan Client secret.</li>
        <li>Klik <strong className="text-ink">Connect</strong>, login ke website ini, pilih izinnya, lalu klik <strong className="text-ink">Izinkan</strong>.</li>
      </ol>
      <Note>
        {COPY[connector].note} Jawabannya tersimpan di riwayat chat akun Claude Anda. Matikan izin
        pemakaian chat untuk pelatihan AI di Settings → Privacy pada Claude.
      </Note>
      {error && <p className="text-xs text-danger-ink">{error}</p>}
      {connected && <PermissionPicker connector={connector} write={canWrite} onWrite={changeWrite} disabled={busy} />}
      {connected && (
        <div className="flex items-center justify-between gap-2">
          <StatusChip tone="brand">Terhubung</StatusChip>
          <Button variant="danger" size="sm" disabled={busy} onClick={() => setAsk(true)}>Putuskan akses</Button>
        </div>
      )}
      <ConfirmDialog open={ask} title="Putuskan akses Claude?" confirmLabel="Putuskan" busy={busy} onConfirm={disconnect} onCancel={() => setAsk(false)}>
        Claude tidak bisa lagi membaca data Anda. Chat yang sudah ada tetap tersimpan di akun Claude Anda.
      </ConfirmDialog>
    </div>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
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
    <div>
      <p className="text-xs font-semibold text-ink-soft mb-1">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-control border border-line bg-infarm-surface px-3 py-2 font-mono text-xs text-ink">{value}</code>
        <Button variant="ghost" size="sm" onClick={copy}>
          {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
          {copied ? 'Tersalin' : 'Salin'}
        </Button>
      </div>
    </div>
  );
}
