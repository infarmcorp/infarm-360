'use client';

import { useState, useTransition } from 'react';
import { Eye, Power } from 'lucide-react';
import { Button } from '@/components/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Pager, StableHeight, usePager } from '@/components/table-controls';
import { CARD, CardTitle, Note, TABLE_HEAD } from '@/components/infarm-ui';
import { StatusChip } from '@/components/status-chip';
import { callAction } from '@/lib/call-action';
import { colPercents } from '@/lib/table-cols';
import { formatDateTimeWib } from '@/lib/datetime';
import { setClaudeSwitch } from './claude-actions';

/** Satu pemakaian alat yang membuka data pegawai lain (0071) — tanpa pertanyaan dan isi jawaban. */
export type ClaudeOpened = { at: string; by: string; tool: string; subject: string; ok: boolean };

const TOOL_LABEL: Record<string, string> = {
  laporan_pegawai: 'Laporan pegawai', rencana_pegawai: 'Rencana pegawai',
  bahan_ringkasan: 'Bahan ringkasan', simpan_usulan_ringkasan: 'Simpan usulan ringkasan',
};

/** Saklar darurat: mematikan semua panggilan Claude seketika, tanpa deploy. `on = null` = belum tersedia di database. */
export function ClaudeSwitch({ on }: { on: boolean | null }) {
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function flip() {
    start(async () => {
      const r = await callAction(() => setClaudeSwitch(!on));
      setAsk(false);
      setError(r.ok ? null : r.error);
    });
  }

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle icon={Power}>Saklar darurat</CardTitle>
        {on !== null && <StatusChip tone={on ? 'brand' : 'danger'}>{on ? 'Menyala' : 'Dimatikan'}</StatusChip>}
      </div>
      <p className="mt-1 text-xs text-ink-soft">
        Mematikan koneksi Claude untuk semua orang seketika, misalnya bila ada data yang terbuka keliru. Akses per orang dan
        izinnya tidak berubah, dan bisa dinyalakan lagi kapan saja. Setiap perubahan tercatat di Log aktivitas.
      </p>
      {on === null
        ? <div className="mt-3"><Note tone="warn">Saklar belum tersedia. Hubungi admin aplikasi.</Note></div>
        : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {error && <span className="mr-auto text-xs font-semibold text-danger-ink">{error}</span>}
            <Button variant={on ? 'danger' : 'primary'} size="sm" disabled={busy} onClick={() => setAsk(true)} className="ml-auto">
              {on ? 'Matikan koneksi Claude' : 'Nyalakan lagi'}
            </Button>
          </div>
        )}
      <ConfirmDialog open={ask} title={on ? 'Matikan koneksi Claude untuk semua orang?' : 'Nyalakan lagi koneksi Claude?'}
        confirmLabel={on ? 'Matikan' : 'Nyalakan'} busy={busy} onConfirm={flip} onCancel={() => setAsk(false)}>
        {on
          ? 'Semua pertanyaan lewat Claude langsung ditolak sampai saklar dinyalakan lagi. Chat yang sudah ada tetap tersimpan di akun Claude masing-masing.'
          : 'Orang yang punya akses bisa memakai Claude lagi sesuai aksesnya.'}
      </ConfirmDialog>
    </section>
  );
}

/** Siapa membuka data pegawai mana lewat Claude, 90 hari terakhir. */
export function ClaudeOpenedTable({ rows }: { rows: ClaudeOpened[] }) {
  const pager = usePager(rows, 10);
  return (
    <section className={CARD}>
      <CardTitle icon={Eye}>Data pegawai yang dibuka lewat Claude</CardTitle>
      <p className="mt-1 text-xs text-ink-soft">
        Laporan, rencana, atau bahan ringkasan pegawai lain yang dibuka lewat Claude dalam 90 hari terakhir, terbaru lebih dulu.
        Pertanyaan dan isi jawabannya tidak dicatat.
      </p>
      {rows.length === 0
        ? <p className="mt-3 rounded-xl border border-dashed border-line-strong py-6 text-center text-[13px] text-ink-soft">Belum ada.</p>
        : (
          <StableHeight>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[680px] table-fixed table-1line text-left text-[13px]">
                <colgroup>{colPercents([150, 190, 170, 190, 80]).map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
                <thead className={TABLE_HEAD}>
                  <tr>
                    <th className="rounded-l-lg px-3 py-2.5">Waktu</th>
                    <th className="px-3 py-2.5">Dibuka oleh</th>
                    <th className="px-3 py-2.5">Alat</th>
                    <th className="px-3 py-2.5">Pegawai</th>
                    <th className="rounded-r-lg px-3 py-2.5">Hasil</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {pager.shown.map((r, i) => (
                    <tr key={`${r.at}-${i}`}>
                      <td className="px-3 py-2 font-mono text-xs text-ink-soft">{formatDateTimeWib(r.at)}</td>
                      <td className="px-3 py-2 font-semibold text-ink">{r.by}</td>
                      <td className="px-3 py-2 text-ink-soft">{TOOL_LABEL[r.tool] ?? r.tool}</td>
                      <td className="px-3 py-2 text-ink">{r.subject}</td>
                      <td className="px-3 py-2 text-ink-soft">{r.ok ? 'Terbuka' : 'Gagal'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager {...pager} unit="catatan" />
          </StableHeight>
        )}
    </section>
  );
}
