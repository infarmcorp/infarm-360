'use client';

import { useState, useTransition } from 'react';
import { Plug } from 'lucide-react';
import { Button } from '@/components/button';
import { SearchableSelect } from '@/components/searchable-select';
import { Pager, StableHeight, usePager } from '@/components/table-controls';
import { CardTitle, Note, TABLE_HEAD } from '@/components/infarm-ui';
import { callAction } from '@/lib/call-action';
import { colPercents } from '@/lib/table-cols';
import { formatDateTimeWib } from '@/lib/datetime';
import { setClaudeAccess } from './claude-actions';

export type ClaudeAccessRow = { id: string; name: string; dept: string; grantedAt: string; lastUsed: string | null; calls: number };
/** `ready` = tabel 0068 sudah ada. */
export type ClaudeAccessData = { ready: boolean; rows: ClaudeAccessRow[]; candidates: { value: string; label: string }[] };

/** Tab "Koneksi Claude": siapa yang boleh menyambungkan akun Claude-nya + pemakaian 90 hari terakhir. */
export function ClaudeAccess({ data }: { data: ClaudeAccessData }) {
  const [sel, setSel] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const pager = usePager(data.rows, 10);

  function change(employeeId: string, allow: boolean) {
    start(async () => {
      const res = await callAction(() => setClaudeAccess({ employeeId, allow }));
      setMsg(res.ok ? { ok: true, text: allow ? 'Akses diberikan.' : 'Akses dicabut.' } : { ok: false, text: res.error });
      if (res.ok && allow) setSel('');
    });
  }

  if (!data.ready) return <Note tone="warn">Koneksi Claude belum aktif. Hubungi admin aplikasi.</Note>;
  return (
    <div className="grid gap-4">
      <div>
        <CardTitle icon={Plug}>Koneksi Claude</CardTitle>
        <p className="mt-1 max-w-3xl text-xs text-ink-soft">
          Pegawai yang diberi akses dapat menyambungkan akun Claude-nya dari Akun Saya, lalu bertanya tentang laporan
          Final miliknya sendiri. Hanya baca. Pertanyaan dan jawabannya tidak dicatat di sini.
        </p>
      </div>
      <div className="flex max-w-xl flex-wrap items-center gap-2">
        <SearchableSelect value={sel} onChange={setSel} options={data.candidates} placeholder="Pilih pegawai" className="min-w-0 flex-1" />
        <Button disabled={!sel || busy} onClick={() => change(sel, true)}>Beri akses</Button>
      </div>
      {msg && <p className={`text-xs ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</p>}
      {data.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong py-8 text-center text-[13px] text-ink-soft">Belum ada pegawai yang diberi akses.</p>
      ) : (
        <StableHeight>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] table-fixed table-1line text-left text-[13px]">
              <colgroup>{colPercents([200, 150, 190, 190, 90, 90]).map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="rounded-l-lg px-3 py-2.5">Nama</th>
                  <th className="px-3 py-2.5">Divisi</th>
                  <th className="px-3 py-2.5">Diberikan</th>
                  <th className="px-3 py-2.5">Terakhir dipakai</th>
                  <th className="px-3 py-2.5">90 hari</th>
                  <th className="rounded-r-lg px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {pager.shown.map((r) => (
                  <tr key={r.id} className="border-b border-line-soft">
                    <td className="px-3 py-2 font-semibold text-ink">{r.name}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.dept}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-soft">{formatDateTimeWib(r.grantedAt)}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-soft">{r.lastUsed ? formatDateTimeWib(r.lastUsed) : 'Belum pernah'}</td>
                    <td className="px-3 py-2 font-mono text-ink">{r.calls}×</td>
                    <td className="px-3 py-2 text-right"><Button variant="danger" size="sm" disabled={busy} onClick={() => change(r.id, false)}>Cabut</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...pager} unit="pegawai" />
        </StableHeight>
      )}
    </div>
  );
}
