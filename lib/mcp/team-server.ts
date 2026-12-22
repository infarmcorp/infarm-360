import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { McpActor } from './access';
import { answerFor, READ_ONLY } from './answer';
import type { Db } from './data';
import { employeeReport, teamDashboard, teamPlans, teamTrend } from './team-data';
import { halaman, QUARTER_RULE, withQuarterNote } from './paging';

const kuartal = z.string().max(40).optional().describe('Mis. "Q3 2026". Kosongkan untuk periode aktif.');
const pegawai = z.string().trim().min(1).max(120).describe('Nama atau kode pegawai.');

/** Alat tentang orang lain. Hanya didaftarkan untuk SPV, HRD, dan koordinator; lingkupnya di team-data.ts. */
export function registerTeamTools(server: McpServer, actor: McpActor, db: Db, origin: string) {
  const answer = answerFor(actor.id);

  if (actor.team) {
    server.registerTool('dashboard_tim', {
      title: 'Dashboard tim',
      description: 'Kinerja tim di satu periode: rerata tim dibanding perusahaan, aspek 360° tim dibanding organisasi, dan tiap anggota (KPI, 360°, Skor Akhir, kategori, 4-Box, tren, status laporan).',
      inputSchema: { kuartal, halaman }, annotations: READ_ONLY,
    }, (a) => answer('dashboard_tim', async () => {
      const r = await teamDashboard(db, actor, a.kuartal, origin, a.halaman);
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.team(r.periode));
    }));

    server.registerTool('tren_tim', {
      title: 'Tren tim antar kuartal',
      description: 'KPI, 360°, dan Skor Akhir tim serta tiap anggotanya di kuartal-kuartal terakhir. Pakai untuk pertanyaan membaik atau memburuk.',
      inputSchema: {}, annotations: READ_ONLY,
    }, () => answer('tren_tim', () => teamTrend(db, actor)));
  }

  if (actor.team || actor.hrd.includes('laporan')) {
    server.registerTool('laporan_pegawai', {
      title: 'Laporan satu pegawai',
      description: actor.hrd.includes('laporan')
        ? 'Laporan lengkap satu pegawai: skor, KPI per bulan, aspek 360°, ringkasan HRD, serta komentar dan jawaban esai anonim. Semua pegawai dan semua kuartal.'
        : 'Laporan satu pegawai: skor, KPI per bulan, aspek 360°, dan ringkasan HRD (tanpa komentar asli). Hanya pegawai dalam lingkup pengguna, setelah laporannya dirilis HRD.',
      inputSchema: { pegawai, kuartal }, annotations: READ_ONLY,
    }, (a) => answer('laporan_pegawai', async (note) => {
      const r = await employeeReport(db, actor, a.pegawai, a.kuartal, origin, note);
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.team(r.kuartal));
    }, { untrusted: true }));
  }

  if (actor.team || actor.hrd.includes('pengembangan')) {
    server.registerTool('rencana_pegawai', {
      title: 'Rencana pengembangan pegawai',
      description: 'Rencana pengembangan pegawai lain. Tanpa nama: daftar status rencananya. Dengan nama: isi rencana, komentar atasan, dan catatan sesi 1-on-1.',
      inputSchema: { pegawai: pegawai.optional(), kuartal: kuartal.describe('Kuartal LAPORAN asal rencana. Kosongkan untuk yang terbaru.') },
      annotations: READ_ONLY,
    }, (a) => answer('rencana_pegawai', async (note) => {
      const r = await teamPlans(db, actor, a.pegawai, a.kuartal, origin, note);
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.plan(r.dari_laporan));
    }, { untrusted: true }));
  }
}
