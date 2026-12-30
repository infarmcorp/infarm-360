'use client';

import { useMemo, useState, useTransition } from 'react';
import { Plug } from 'lucide-react';
import { Button } from '@/components/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { StatusChip } from '@/components/status-chip';
import { MultiCheckFilter, Pager, StableHeight, usePager } from '@/components/table-controls';
import { CardTitle, FIELD, Note, SectionHeader, TABLE_HEAD } from '@/components/infarm-ui';
import { callAction } from '@/lib/call-action';
import { colPercents } from '@/lib/table-cols';
import { formatDateTimeWib } from '@/lib/datetime';
import { setClaudeBlock } from './claude-actions';
import { ClaudeOpenedTable, ClaudeSwitch, type ClaudeOpened } from './claude-guard';

export type ClaudeAccessRow = {
  id: string; name: string; dept: string; role: string; canWrite: boolean; blocked: boolean; reach: string; lastUsed: string | null; calls: number;
};
/** `ready` = tabel 0068 sudah ada. `switchOn` null = saklar darurat (0071) belum ada. */
/** `pilot` = nama peserta uji coba di production (null = tanpa pembatas). */
export type ClaudeAccessData = { ready: boolean; rows: ClaudeAccessRow[]; switchOn: boolean | null; opened: ClaudeOpened[]; pilot: string[] | null };

const toggled = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};
/** Urutan peran di filter: dari jangkauan terluas. Peran lain (bila ada) menyusul menurut abjad. */
const ROLE_ORDER = ['Direksi', 'HRD', 'Manager', 'Supervisor', 'Koordinator', 'Pegawai berizin HRD', 'Pegawai'];
const STATUS_ORDER = ['Pernah dipakai', 'Belum pernah dipakai', 'Diblokir'];
const statusOf = (r: ClaudeAccessRow) => (r.blocked ? 'Diblokir' : r.calls > 0 ? 'Pernah dipakai' : 'Belum pernah dipakai');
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

/**
 * Tab "Koneksi Claude": semua pegawai aktif boleh menyambungkan akun Claude-nya tanpa diberi akses (pemilik 2026-12-29).
 * Di sini HRD penuh melihat pemakaian 90 hari terakhir dan memblokir orang tertentu bila perlu.
 */
export function ClaudeAccess({ data }: { data: ClaudeAccessData }) {
  const [q, setQ] = useState('');
  const [depts, setDepts] = useState<Set<string>>(new Set());
  const [roles, setRoles] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  const deptOptions = useMemo(() => optionsOf(data.rows.map((r) => r.dept)), [data.rows]);
  const roleOptions = useMemo(() => optionsOf(data.rows.map((r) => r.role), ROLE_ORDER), [data.rows]);
  const stateOptions = useMemo(() => optionsOf(data.rows.map(statusOf), STATUS_ORDER), [data.rows]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.rows.filter((r) => (!depts.size || depts.has(r.dept)) && (!roles.size || roles.has(r.role))
      && (!states.size || states.has(statusOf(r))) && (!t || r.name.toLowerCase().includes(t)));
  }, [data.rows, q, depts, roles, states]);
  const pager = usePager(shown, 10);

  // Hanya id yang masih ada di daftar yang dihitung (daftar berubah setelah blokir dibuka/dipasang).
  const chosen = data.rows.filter((r) => sel.has(r.id));
  const toBlock = chosen.filter((r) => !r.blocked).map((r) => r.id);
  const toOpen = chosen.filter((r) => r.blocked).map((r) => r.id);
  const pageIds = pager.shown.map((r) => r.id);
  const allPage = pageIds.length > 0 && pageIds.every((id) => sel.has(id));

  function change(employeeIds: string[], block: boolean) {
    start(async () => {
      const res = await callAction(() => setClaudeBlock({ employeeIds, block }));
      setAsk(false);
      setMsg(res.ok
        ? { ok: true, text: `Koneksi Claude ${block ? 'diblokir untuk' : 'dibuka kembali untuk'} ${res.count} pegawai.` }
        : { ok: false, text: res.error });
      if (res.ok) setSel(new Set());
    });
  }

  if (!data.ready) return <Note tone="warn">Koneksi Claude belum aktif. Hubungi admin aplikasi.</Note>;
  return (
    <div className="grid gap-4">
      <div>
        <CardTitle icon={Plug}>Koneksi Claude</CardTitle>
        <p className="mt-1 max-w-3xl text-xs text-ink-soft">
          Semua pegawai aktif dapat menyambungkan akun Claude-nya sendiri, tanpa perlu diberi akses. Yang bisa dibaca mengikuti aksesnya
          di website: pegawai hanya dirinya, atasan juga timnya, HRD juga data HRD sesuai bagiannya. Claude hanya membaca dan memberi
          saran; persetujuan, KPI, dan tindak lanjut tetap dikerjakan di website. Bila orangnya dinonaktifkan atau diblokir di sini, Claude
          langsung ikut tertutup. Pertanyaan dan jawabannya tidak dicatat.
        </p>
      </div>
      {data.pilot && (
        <Note tone="warn">
          Uji coba terbatas: {data.pilot.length ? <>hanya <b>{data.pilot.join(', ')}</b> yang bisa menyambungkan Claude</> : 'belum ada peserta'}. Pegawai lain ditolak
          walau tampil di daftar di bawah. Menambah peserta atau membuka untuk semua pegawai: hubungi admin aplikasi.
        </Note>
      )}
      <ClaudeSwitch on={data.switchOn} />
      {msg && <p className={`text-xs ${msg.ok ? 'text-brand-ink' : 'text-danger-ink'}`}>{msg.text}</p>}

      <SectionHeader label="Pemakaian per pegawai" />
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama" className={`${FIELD} min-w-0 flex-1 max-w-xs`} />
        <MultiCheckFilter label="Peran" options={roleOptions} selected={roles} onChange={setRoles} />
        <MultiCheckFilter label="Divisi" options={deptOptions} selected={depts} onChange={setDepts} />
        <MultiCheckFilter label="Status" options={stateOptions} selected={states} onChange={setStates} />
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong py-8 text-center text-[13px] text-ink-soft">Tidak ada pegawai yang cocok.</p>
      ) : (
        <StableHeight>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] table-fixed table-1line text-left text-[13px]">
              <colgroup>{colPercents([44, 190, 140, 160, 100, 110, 170, 70]).map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="rounded-l-lg px-3 py-2.5">
                    <input type="checkbox" className="accent-brand" checked={allPage} onChange={(e) => setSel(toggledAll(sel, pageIds, e.target.checked))} />
                  </th>
                  <th className="px-3 py-2.5">Nama</th>
                  <th className="px-3 py-2.5">Divisi</th>
                  <th className="px-3 py-2.5">Jangkauan</th>
                  <th className="px-3 py-2.5">Izin</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Terakhir dipakai</th>
                  <th className="rounded-r-lg px-3 py-2.5">90 hari</th>
                </tr>
              </thead>
              <tbody>
                {pager.shown.map((r) => (
                  <tr key={r.id} className="border-b border-line-soft">
                    <td className="px-3 py-2"><input type="checkbox" className="accent-brand" checked={sel.has(r.id)} onChange={() => setSel(toggled(sel, r.id))} /></td>
                    <td className="px-3 py-2 font-semibold text-ink">{r.name}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.dept}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.reach}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.canWrite ? 'Baca + Tulis' : 'Baca'}</td>
                    <td className="px-3 py-2">{r.blocked ? <StatusChip tone="danger">Diblokir</StatusChip> : <StatusChip tone="brand">Boleh</StatusChip>}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-soft">{r.lastUsed ? formatDateTimeWib(r.lastUsed) : 'Belum pernah'}</td>
                    <td className="px-3 py-2 font-mono text-ink">{r.calls}×</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" size="sm" disabled={!toBlock.length || busy} onClick={() => setAsk(true)}>
              Blokir{toBlock.length ? ` (${toBlock.length} orang)` : ''}
            </Button>
            <Button variant="ghost" size="sm" disabled={!toOpen.length || busy} onClick={() => change(toOpen, false)}>
              Buka blokir{toOpen.length ? ` (${toOpen.length} orang)` : ''}
            </Button>
          </div>
          <Pager {...pager} unit="pegawai" />
        </StableHeight>
      )}
      <ConfirmDialog open={ask} title={`Blokir koneksi Claude ${toBlock.length} pegawai?`} confirmLabel="Blokir" busy={busy}
        onConfirm={() => change(toBlock, true)} onCancel={() => setAsk(false)}>
        Claude langsung tidak bisa membaca data mereka sampai blokirnya dibuka. Izin Tulis mereka ikut dimatikan. Chat yang sudah ada tetap
        tersimpan di akun Claude masing-masing.
      </ConfirmDialog>
      <ClaudeOpenedTable rows={data.opened} />
    </div>
  );
}
