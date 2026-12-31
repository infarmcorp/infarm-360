import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { McpActor } from './access';
import { answerFor, READ_ONLY } from './answer';
import type { Db } from './data';
import { employeeReport, teamDashboard, teamPlans, teamTrend } from './team-data';
import { pendingApprovals, reportStatusSummary, teamAssessmentProgress, VIOLATION_FILTERS, violationsFor } from './lead-data';
import { violationPageAllowed } from '@/lib/violation-access';
import { halaman, QUARTER_RULE, withQuarterNote } from './paging';

const kuartal = z.string().max(40).optional().describe('Mis. "Q3 2026". Kosongkan untuk periode aktif.');
const pegawai = z.string().trim().min(1).max(120).describe('Nama atau kode pegawai.');

/**
 * Alat tentang orang lain. Hanya didaftarkan untuk atasan (SPV, HRD posisi, koordinator, Manager, Direksi); lingkupnya di
 * team-data.ts dan lead-data.ts. Semua HANYA BACA: persetujuan, KPI, dan tindak lanjut tetap di website (pemilik 2026-12-29).
 */
export function registerTeamTools(server: McpServer, actor: McpActor, db: Db, origin: string) {
  const answer = answerFor(actor.id);

  if (actor.team) {
    server.registerTool('persetujuan_laporan', {
      title: 'Persetujuan laporan tim',
      description: 'Laporan periode aktif yang MENUNGGU persetujuan pengguna, yang sudah disetujui, dan yang belum dirilis HRD. Claude tidak bisa menyetujui; persetujuan diberikan di website.',
      inputSchema: {}, annotations: READ_ONLY,
    }, () => answer('persetujuan_laporan', () => pendingApprovals(db, actor, origin)));

    server.registerTool('kemajuan_penilaian_tim', {
      title: 'Kemajuan penilaian 360° tim',
      description: 'Berapa penilaian 360° wajib yang sudah dan belum dikirim tiap anggota tim sebagai penilai di periode aktif, beserta deadline. Siapa yang mereka nilai tidak dibuka.',
      inputSchema: { halaman }, annotations: READ_ONLY,
    }, (a) => answer('kemajuan_penilaian_tim', () => teamAssessmentProgress(db, actor, origin, a.halaman)));
  }

  if (violationPageAllowed(actor.row, 'spv')) {
    server.registerTool('laporan_pelanggaran', {
      title: 'Laporan pelanggaran',
      description: `${actor.role === 'direksi' ? 'Semua laporan pelanggaran' : 'Laporan pelanggaran tentang pegawai yang pengguna tangani atau baca'}: jumlah per status dan kategori, serta isi tiap laporan (tanpa pelapor). Saring dengan terlapor, status, kuartal, atau tanggungan_saja daripada membuka semua halaman. Pakai untuk "berapa yang belum ditindaklanjuti" dan untuk memberi saran tindak lanjut. Menindaklanjuti tetap di website.`,
      inputSchema: {
        kuartal: z.string().max(40).optional().describe('Mis. "Q3 2026". Kosongkan untuk semua periode.'),
        status: z.enum(VIOLATION_FILTERS).optional().describe('belum = belum ditangani, proses = sedang ditindaklanjuti, selesai. Kosongkan untuk semua.'),
        terlapor: z.string().max(80).optional().describe('Nama pegawai yang dilaporkan, bila pengguna menanyakan satu orang. Boleh ditambah divisi untuk nama kembar, mis. "Rina Operasional".'),
        tanggungan_saja: z.boolean().optional().describe('true = hanya laporan yang pengguna sendiri tindak lanjuti (bukan yang hanya ia baca).'),
        halaman,
      },
      annotations: READ_ONLY,
    }, (a) => answer('laporan_pelanggaran', () => violationsFor(db, actor, { kuartal: a.kuartal, status: a.status, terlapor: a.terlapor, tanggunganSaja: a.tanggungan_saja, page: a.halaman }, origin), { untrusted: true }));
  }

  // Direksi (Tinjauan Hasil Akhir) dan HRD bagian Laporan (Review & Finalisasi, pemilik 2026-12-30).
  if (actor.team === 'direksi' || actor.hrd.includes('laporan')) {
    server.registerTool('status_laporan_perusahaan', {
      title: 'Status laporan semua pegawai',
      description: 'Jumlah laporan semua pegawai per status (belum ada, Draf, Ditinjau, Final) dan per divisi di satu periode, juga berapa yang sudah disetujui atasan.',
      inputSchema: { kuartal }, annotations: READ_ONLY,
    }, (a) => answer('status_laporan_perusahaan', async () => {
      const r = await reportStatusSummary(db, a.kuartal, origin, actor.hrd.includes('laporan') ? '/admin/laporan' : '/review-hasil');
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.team(r.periode));
    }));
  }

  if (actor.team) {
    server.registerTool('dashboard_tim', {
      title: 'Dashboard tim',
      description: 'Kinerja tim di satu periode: rerata tim dibanding perusahaan, aspek 360° tim dibanding organisasi, tiap anggota (KPI, 360°, Skor Akhir, kategori, 4-Box, tren, status laporan, koordinatornya), dan kelompok_koordinator (siapa koordinator di tim dan anggotanya). Pakai ini untuk pertanyaan "apa aku punya koordinator?" atau kinerja per koordinator.',
      inputSchema: { kuartal, halaman }, annotations: READ_ONLY,
    }, (a) => answer('dashboard_tim', async () => {
      const r = await teamDashboard(db, actor, a.kuartal, origin, a.halaman);
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.team(r.periode));
    }));

    server.registerTool('tren_tim', {
      title: 'Tren tim antar kuartal',
      description: 'KPI, 360°, dan Skor Akhir tim serta tiap anggotanya di kuartal-kuartal terakhir, ditambah KPI per bulan (12 bulan terakhir yang ada datanya). Pakai untuk pertanyaan membaik atau memburuk, termasuk tren KPI bawahan.',
      inputSchema: {}, annotations: READ_ONLY,
    }, () => answer('tren_tim', () => teamTrend(db, actor)));
  }

  if (actor.team || actor.hrd.includes('laporan')) {
    server.registerTool('laporan_pegawai', {
      title: 'Laporan satu pegawai',
      description: actor.hrd.includes('laporan')
        ? 'Laporan lengkap satu pegawai: skor, KPI per bulan, aspek 360°, ringkasan HRD, serta komentar dan jawaban esai anonim. Semua pegawai dan semua kuartal. Untuk MEMBACA saja; untuk menulis ringkasan laporan pakai bahan_ringkasan (memuat aturan penulisan HRD).'
        : actor.team === 'direksi'
          ? 'Laporan satu pegawai mana pun: skor, KPI per bulan, aspek 360°, rerata rating per indikator, dan ringkasan HRD (tanpa komentar asli), semua status termasuk Draf, seperti Tinjauan Hasil Akhir.'
          : 'Laporan satu pegawai: skor, KPI per bulan, aspek 360°, rerata rating per indikator, dan ringkasan HRD (tanpa komentar asli). Hanya pegawai dalam lingkup pengguna, setelah laporannya dirilis HRD.',
      inputSchema: { pegawai, kuartal }, annotations: READ_ONLY,
    }, (a) => answer('laporan_pegawai', async (note) => {
      const r = await employeeReport(db, actor, a.pegawai, a.kuartal, origin, note);
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.team(r.kuartal));
    }, { untrusted: true }));
  }

  if (actor.team || actor.hrd.includes('pengembangan')) {
    server.registerTool('rencana_pegawai', {
      title: 'Rencana pengembangan pegawai',
      description: 'Rencana pengembangan pegawai lain. Tanpa nama: daftar status rencananya dan yang menunggu persetujuan pengguna. Dengan nama: isi rencana, komentar atasan, dan catatan sesi 1-on-1. Menyetujui atau meminta perbaikan hanya di website.',
      inputSchema: { pegawai: pegawai.optional(), kuartal: kuartal.describe('Kuartal LAPORAN asal rencana. Kosongkan untuk yang terbaru.') },
      annotations: READ_ONLY,
    }, (a) => answer('rencana_pegawai', async (note) => {
      const r = await teamPlans(db, actor, a.pegawai, a.kuartal, origin, note);
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.plan(r.dari_laporan));
    }, { untrusted: true }));
  }
}
