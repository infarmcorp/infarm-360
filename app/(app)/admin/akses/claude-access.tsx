'use client';

import { useMemo, useState, useTransition } from 'react';
import { Plug } from 'lucide-react';
import { Button } from '@/components/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { MultiCheckFilter, Pager, StableHeight, usePager } from '@/components/table-controls';
import { CardTitle, FIELD, Note, SectionHeader, TABLE_HEAD } from '@/components/infarm-ui';
import { callAction } from '@/lib/call-action';
import { colPercents } from '@/lib/table-cols';
import { formatDateTimeWib } from '@/lib/datetime';
import { setClaudeAccess } from './claude-actions';
import { ClaudeOpenedTable, ClaudeSwitch, type ClaudeOpened } from './claude-guard';

export type ClaudeAccessRow = { id: string; name: string; dept: string; canWrite: boolean; reach: string; lastUsed: string | null; calls: number };
export type ClaudeCandidate = { id: string; name: string; dept: string; role: string };
/** `ready` = tabel 0068 sudah ada. `switchOn` null = saklar darurat (0071) belum ada. */
export type ClaudeAccessData = {
  ready: boolean; rows: ClaudeAccessRow[]; candidates: ClaudeCandidate[]; switchOn: boolean | null; opened: ClaudeOpened[];
};

const toggled = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};
/** Urutan peran di filter: dari jangkauan terluas. Peran lain (bila ada) menyusul menurut abjad. */
const ROLE_ORDER = ['Direksi', 'HRD', 'Supervisor', 'Koordinator', 'Pegawai berizin HRD', 'Pegawai'];
/** Opsi filter + jumlah orang per nilai. */
function optionsOf(values: string[], order: string[] = []) {
  const count = new Map<string, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  const rank = (v: string) => (order.includes(v) ? order.indexOf(v) : order.length);
  return [...count].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([value, n]) => ({ value, label: value, count: n }));
}

/** Centang/lepas semua yang sedang tampil tanpa mengubah pilihan lain. */
const toggledAll = (set: Set<string>, ids: string[], on: boolean) => {
  const next = new Set(set);
  for (const id of ids) if (on) next.add(id); else next.delete(id);
  return next;
};

/** Tab "Koneksi Claude": siapa yang boleh menyambungkan akun Claude-nya + pemakaian 90 hari terakhir. */
export function ClaudeAccess({ data }: { data: ClaudeAccessData }) {
  const [q, setQ] = useState('');
  const [depts, setDepts] = useState<Set<string>>(new Set());
  const [roles, setRoles] = useState<Set<string>>(new Set());
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [drop, setDrop] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const pager = usePager(data.rows, 10);

  const deptOptions = useMemo(() => optionsOf(data.candidates.map((c) => c.dept)), [data.candidates]);
  const roleOptions = useMemo(() => optionsOf(data.candidates.map((c) => c.role), ROLE_ORDER), [data.candidates]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.candidates.filter((c) => (!depts.size || depts.has(c.dept)) && (!roles.size || roles.has(c.role)) && (!t || c.name.toLowerCase().includes(t)));
  }, [data.candidates, q, depts, roles]);

  // Hanya id yang masih ada di daftar yang dihitung (daftar berubah setelah akses diberi/dicabut).
  const picked = data.candidates.filter((c) => pick.has(c.id)).map((c) => c.id);
  const dropped = data.rows.filter((r) => drop.has(r.id)).map((r) => r.id);
  const allShown = shown.length > 0 && shown.every((c) => pick.has(c.id));
  const pageIds = pager.shown.map((r) => r.id);
  const allPage = pageIds.length > 0 && pageIds.every((id) => drop.has(id));

  function change(employeeIds: string[], allow: boolean) {
    start(async () => {
      const res = await callAction(() => setClaudeAccess({ employeeIds, allow }));
      setAsk(false);
      setMsg(res.ok
        ? { ok: true, text: `Akses ${allow ? 'diberikan ke' : 'dicabut dari'} ${res.count} pegawai.` }
        : { ok: false, text: res.error });
      if (res.ok) (allow ? setPick : setDrop)(new Set());
    });
  }

  if (!data.ready) return <Note tone="warn">Koneksi Claude belum aktif. Hubungi admin aplikasi.</Note>;
  return (
    <div className="grid gap-4">
      <div>
        <CardTitle icon={Plug}>Koneksi Claude</CardTitle>
        <p className="mt-1 max-w-3xl text-xs text-ink-soft">
          Orang yang diberi akses dapat menyambungkan akun Claude-nya dari Akun Saya. Yang bisa dibaca mengikuti aksesnya di
          website: pegawai hanya dirinya, supervisor dan koordinator juga timnya, HRD juga data HRD sesuai bagiannya. Bila akses di website
          dicabut atau orangnya dinonaktifkan, Claude langsung ikut tertutup. Pertanyaan dan jawabannya tidak dicatat di sini.
        </p>
      </div>
      <ClaudeSwitch on={data.switchOn} />
      {msg && <p className={`text-xs ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</p>}

      <SectionHeader label="Beri akses" />
      {data.candidates.length === 0 ? (
        <p className="text-[13px] text-ink-soft">Semua pegawai aktif sudah diberi akses.</p>
      ) : (
        <div className="grid gap-3 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama" className={`${FIELD} min-w-0 flex-1`} />
            <MultiCheckFilter label="Peran" options={roleOptions} selected={roles} onChange={setRoles} />
            <MultiCheckFilter label="Divisi" options={deptOptions} selected={depts} onChange={setDepts} />
          </div>
          <div className="rounded-xl border border-line">
            <label className="flex items-center gap-2 border-b border-line px-3 py-2 text-xs font-semibold text-ink-soft cursor-pointer">
              <input type="checkbox" className="accent-brand" checked={allShown} disabled={!shown.length}
                onChange={(e) => setPick(toggledAll(pick, shown.map((c) => c.id), e.target.checked))} />
              Pilih semua yang tampil ({shown.length})
            </label>
            <div className="h-56 overflow-y-auto p-1.5">
              {shown.length === 0 && <p className="px-2 py-1.5 text-[13px] text-ink-soft">Tidak ada pegawai yang cocok.</p>}
              {shown.map((c) => (
                <label key={c.id} className={`flex items-center gap-2 rounded-control px-2 py-1.5 text-[13px] cursor-pointer ${pick.has(c.id) ? 'bg-brand-tint' : 'hover:bg-infarm-surface'}`}>
                  <input type="checkbox" className="accent-brand" checked={pick.has(c.id)} onChange={() => setPick(toggled(pick, c.id))} />
                  <span className="min-w-0 flex-1 truncate text-ink">{c.name}</span>
                  <span className="shrink-0 text-xs text-ink-soft">{c.role} · {c.dept}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <Button disabled={!picked.length || busy} onClick={() => change(picked, true)}>
              Beri akses{picked.length ? ` (${picked.length} orang)` : ''}
            </Button>
          </div>
        </div>
      )}

      <SectionHeader label="Sudah diberi akses" />
      {data.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong py-8 text-center text-[13px] text-ink-soft">Belum ada pegawai yang diberi akses.</p>
      ) : (
        <StableHeight>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] table-fixed table-1line text-left text-[13px]">
              <colgroup>{colPercents([44, 200, 150, 150, 110, 180, 80]).map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="rounded-l-lg px-3 py-2.5">
                    <input type="checkbox" className="accent-brand" checked={allPage} onChange={(e) => setDrop(toggledAll(drop, pageIds, e.target.checked))} />
                  </th>
                  <th className="px-3 py-2.5">Nama</th>
                  <th className="px-3 py-2.5">Divisi</th>
                  <th className="px-3 py-2.5">Jangkauan</th>
                  <th className="px-3 py-2.5">Izin</th>
                  <th className="px-3 py-2.5">Terakhir dipakai</th>
                  <th className="rounded-r-lg px-3 py-2.5">90 hari</th>
                </tr>
              </thead>
              <tbody>
                {pager.shown.map((r) => (
                  <tr key={r.id} className="border-b border-line-soft">
                    <td className="px-3 py-2"><input type="checkbox" className="accent-brand" checked={drop.has(r.id)} onChange={() => setDrop(toggled(drop, r.id))} /></td>
                    <td className="px-3 py-2 font-semibold text-ink">{r.name}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.dept}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.reach}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.canWrite ? 'Baca + Tulis' : 'Baca'}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-soft">{r.lastUsed ? formatDateTimeWib(r.lastUsed) : 'Belum pernah'}</td>
                    <td className="px-3 py-2 font-mono text-ink">{r.calls}×</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <Button variant="danger" size="sm" disabled={!dropped.length || busy} onClick={() => setAsk(true)}>
              Cabut akses{dropped.length ? ` (${dropped.length} orang)` : ''}
            </Button>
          </div>
          <Pager {...pager} unit="pegawai" />
        </StableHeight>
      )}
      <ConfirmDialog open={ask} title={`Cabut akses ${dropped.length} pegawai?`} confirmLabel="Cabut" busy={busy}
        onConfirm={() => change(dropped, false)} onCancel={() => setAsk(false)}>
        Claude langsung tidak bisa membaca data mereka. Chat yang sudah ada tetap tersimpan di akun Claude masing-masing.
      </ConfirmDialog>
      <ClaudeOpenedTable rows={data.opened} />
    </div>
  );
}
