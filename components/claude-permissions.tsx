import { Eye, PencilLine, type LucideIcon } from 'lucide-react';
import type { HrdPart, McpActor } from '@/lib/mcp/access';
import { canWriteRole } from '@/lib/mcp/config';

/** Jangkauan orangnya, dari hak akses terkini (lib/mcp/access.ts). */
export type ClaudeReach = { team: boolean; direksi: boolean; hrd: HrdPart[]; writable: boolean };

/** Satu sumber untuk halaman persetujuan dan Akun Saya. */
export const claudeReach = (a: Pick<McpActor, 'team' | 'hrd' | 'role'>): ClaudeReach =>
  ({ team: a.team !== null, direksi: a.team === 'direksi', hrd: a.hrd, writable: canWriteRole(a.role) });

const HRD_TEXT: Record<HrdPart, string> = {
  dashboard: 'dashboard organisasi', laporan: 'laporan semua pegawai termasuk komentar anonim', progress: 'progress 360°', pengembangan: 'rencana pengembangan semua pegawai',
};

/** Penjelasan izin — satu sumber untuk halaman persetujuan dan Akun Saya. */
function readLines({ team, direksi, hrd }: ClaudeReach): [string, string][] {
  return [
    ['Diri sendiri', 'laporan Final, perbandingan kuartal, rencana pengembangan, link PDF, tugas, dan status laporan pelanggaran yang Anda kirim.'],
    ...(team ? [[direksi ? 'Yang Anda tangani' : 'Tim', `dashboard dan tren${direksi ? '' : ' tim'}, laporan yang menunggu persetujuan Anda, laporan yang sudah dirilis HRD${hrd.includes('laporan') ? '' : ' (tanpa komentar asli)'}, KPI yang belum diisi, kemajuan penilaian 360°, rencana pengembangan, dan laporan pelanggaran yang Anda tangani.`] as [string, string]] : []),
    ...(direksi ? [['Perusahaan', 'Dashboard Organisasi, status laporan semua pegawai, laporan semua pegawai (skor dan ringkasan HRD, tanpa komentar asli), dan semua laporan pelanggaran.'] as [string, string]] : []),
    ...(hrd.length ? [['HRD Admin', `${hrd.map((h) => HRD_TEXT[h]).join(', ')}.`] as [string, string]] : []),
  ];
}
function writeLines({ hrd }: ClaudeReach): [string, string][] {
  return [
    ['Diri sendiri', 'menyimpan usulan rencana pengembangan. Baru masuk rencana setelah Anda menekan Pakai Usulan di website.'],
    ...(hrd.includes('laporan') ? [['HRD Admin', 'menyimpan usulan ringkasan. Baru masuk laporan setelah HRD menekan Pakai.'] as [string, string]] : []),
  ];
}

/** Baca selalu aktif; Tulis dipilih pegawai (bawaan mati). */
export function PermissionPicker({ reach, write, onWrite, disabled }: { reach: ClaudeReach; write: boolean; onWrite: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="divide-y divide-line rounded-xl border border-line">
      <Option icon={Eye} title="Baca" lines={readLines(reach)}>
        <span className="shrink-0 text-xs text-ink-soft">Selalu aktif</span>
      </Option>
      {!reach.writable ? (
        <Option icon={PencilLine} title="Tulis" lines={[['', 'Belum tersedia untuk Direksi.']]}>
          <span className="shrink-0 text-xs text-ink-soft">Mati</span>
        </Option>
      ) : <label className={`block ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
        <Option icon={PencilLine} title="Tulis" lines={writeLines(reach)}>
          <input type="checkbox" className="peer sr-only" checked={write} disabled={disabled} onChange={(e) => onWrite(e.target.checked)} />
          <span className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-surface after:transition-transform peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-tint" />
        </Option>
      </label>}
    </div>
  );
}

function Option({ icon: Icon, title, lines, children }: { icon: LucideIcon; title: string; lines: [string, string][]; children: React.ReactNode }) {
  return (
    <span className="relative flex items-center gap-3 px-3 py-2.5">
      <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-bold text-ink">{title}</span>
        {lines.map(([who, text]) => (
          <span key={who} className="mt-0.5 block text-xs text-ink-soft">
            {lines.length > 1 && <b className="font-semibold text-ink">{who}: </b>}
            {lines.length > 1 ? text : text[0].toUpperCase() + text.slice(1)}
          </span>
        ))}
      </span>
      {children}
    </span>
  );
}
