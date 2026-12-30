import { Eye, PencilLine, type LucideIcon } from 'lucide-react';
import type { HrdPart, McpActor } from '@/lib/mcp/access';
import { canWriteRole } from '@/lib/mcp/config';

/** Jangkauan orangnya, dari hak akses terkini (lib/mcp/access.ts). */
export type ClaudeReach = { team: boolean; direksi: boolean; hrd: HrdPart[]; writable: boolean };

/** Satu sumber untuk halaman persetujuan dan Akun Saya. */
export const claudeReach = (a: Pick<McpActor, 'team' | 'hrd' | 'role'>): ClaudeReach =>
  ({ team: a.team !== null, direksi: a.team === 'direksi', hrd: a.hrd, writable: canWriteRole(a.role) });

const HRD_ITEMS: Record<HrdPart, string> = {
  dashboard: 'Dashboard organisasi', laporan: 'Laporan semua pegawai + komentar anonim', progress: 'Progress 360°', pengembangan: 'Rencana pengembangan semua pegawai',
  kepatuhan: 'Kepatuhan penilaian', pegawai: 'Pemeriksaan data pegawai', struktur: 'Pemeriksaan data pegawai', pemetaan: 'Pemeriksaan data pegawai',
};

type Group = { who: string; items: string[] };

/** Isi izin Baca per kelompok — label singkat agar halaman tidak memanjang (pemilik 2026-12-29). */
function readGroups({ team, direksi, hrd }: ClaudeReach): Group[] {
  return [
    { who: 'Diri sendiri', items: ['Laporan Final', 'Perbandingan kuartal', 'Rencana pengembangan', 'Link PDF', 'Tugas', 'Laporan pelanggaran yang Anda kirim'] },
    ...(team ? [{
      who: direksi ? 'Yang Anda tangani' : 'Tim',
      items: [
        direksi ? 'Dashboard & tren' : 'Dashboard & tren tim', 'Persetujuan yang menunggu',
        hrd.includes('laporan') ? 'Laporan yang dirilis HRD' : 'Laporan yang dirilis HRD (tanpa komentar asli)',
        'KPI belum diisi', 'Kemajuan penilaian 360°', 'Rencana pengembangan', 'Laporan pelanggaran yang Anda tangani',
      ],
    }] : []),
    ...(direksi ? [{ who: 'Perusahaan', items: ['Dashboard Organisasi', 'Status laporan semua pegawai', 'Laporan semua pegawai (tanpa komentar asli)', 'Semua laporan pelanggaran'] }] : []),
    ...(hrd.length ? [{ who: 'HRD Admin', items: [...new Set([...hrd.map((h) => HRD_ITEMS[h]), ...(hrd.includes('laporan') ? ['Status laporan semua pegawai'] : [])])] }] : []),
  ];
}
function writeGroups({ hrd }: ClaudeReach): Group[] {
  return [
    { who: 'Diri sendiri', items: ['Usulan rencana pengembangan'] },
    ...(hrd.includes('laporan') ? [{ who: 'HRD Admin', items: ['Usulan ringkasan laporan'] }] : []),
  ];
}

/** Baca selalu aktif; Tulis dipilih pegawai (bawaan mati). */
export function PermissionPicker({ reach, write, onWrite, disabled }: { reach: ClaudeReach; write: boolean; onWrite: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="divide-y divide-line rounded-xl border border-line">
      <Option icon={Eye} title="Baca" side={<span className="text-xs text-ink-soft">Selalu aktif</span>}>
        <Groups groups={readGroups(reach)} />
      </Option>
      {!reach.writable ? (
        <Option icon={PencilLine} title="Tulis" side={<span className="text-xs text-ink-soft">Mati</span>}>
          <p className="text-xs text-ink-soft">Belum tersedia untuk Direksi.</p>
        </Option>
      ) : (
        <label className={`block ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
          <Option icon={PencilLine} title="Tulis" side={<>
            <input type="checkbox" className="peer sr-only" checked={write} disabled={disabled} onChange={(e) => onWrite(e.target.checked)} />
            <span className="relative block h-5 w-9 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-surface after:transition-transform peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-tint" />
          </>}>
            <Groups groups={writeGroups(reach)} />
            <p className="mt-1.5 text-xs text-ink-soft">Hanya usulan. Baru dipakai setelah Anda menekan Pakai di website.</p>
          </Option>
        </label>
      )}
    </div>
  );
}

function Option({ icon: Icon, title, side, children }: { icon: LucideIcon; title: string; side: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="block px-4 py-3">
      <span className="mb-2 flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden />
        <span className="flex-1 text-[13px] font-bold text-ink">{title}</span>
        <span className="flex shrink-0 items-center">{side}</span>
      </span>
      {children}
    </span>
  );
}

/** Kelompok sebagai baris: label kiri, isi berupa label kecil yang tersusun mendatar. */
function Groups({ groups }: { groups: Group[] }) {
  return (
    <span className="block space-y-1.5">
      {groups.map((g) => (
        <span key={g.who} className="flex flex-col gap-1 sm:flex-row sm:gap-3">
          {groups.length > 1 && <span className="w-28 shrink-0 pt-0.5 text-xs font-semibold text-ink">{g.who}</span>}
          <span className="flex flex-1 flex-wrap gap-1">
            {g.items.map((it) => (
              <span key={it} className="rounded-full bg-neutral-tint px-2 py-0.5 text-xs text-ink-soft">{it}</span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}
