import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SUMMARY_MAX_LEN } from '@/lib/import/summaries';
import type { McpActor } from './access';
import { answerFor, READ_ONLY } from './answer';
import type { Db } from './data';
import { halaman, QUARTER_RULE, withQuarterNote } from './paging';
import { compliance, KINDS, orgDashboard, structureCheck, pendingSummaries, progress360, proposeSummaries, summaryMaterial, summaryRulesInfo } from './hrd-data';

const kode = z.string().trim().min(1).max(120).describe('Kode atau nama pegawai dari daftar_belum_diringkas.');
const jenis = z.enum(KINDS).describe('aspek = per aspek budaya; pertanyaan = per pertanyaan esai; kesimpulan = isian PDF Pegawai, dikerjakan terakhir.');
const lanjut_tanpa_opsional = z.boolean().optional().describe('true HANYA setelah pengguna setuju meringkas walau masih ada penilaian opsional yang belum masuk.');

/** Alat HRD Admin. Tiap alat hanya ada bila pemanggil memegang bagian HRD-nya (dibaca ulang tiap permintaan, access.ts). */
export function registerHrdTools(server: McpServer, actor: McpActor, db: Db, origin: string) {
  const answer = answerFor(actor.id);

  // Direksi membuka Dashboard Organisasi di website (menu Direksi), jadi alatnya juga ada untuk Direksi.
  if (actor.hrd.includes('dashboard') || actor.team === 'direksi') {
    server.registerTool('dashboard_organisasi', {
      title: 'Dashboard organisasi',
      description: 'Kinerja seluruh perusahaan atau satu divisi: rerata KPI, 360°, dan Skor Akhir, sebaran kategori dan 4-Box, perbandingan divisi, aspek 360°, dan daftar pegawai.',
      inputSchema: {
        kuartal: z.string().max(40).optional().describe('Mis. "Q3 2026", atau "2026" untuk satu tahun. Kosongkan untuk periode aktif.'),
        divisi: z.string().max(120).optional().describe('Nama divisi. Kosongkan untuk semua.'),
        ringkas: z.boolean().optional().describe('true = tanpa daftar pegawai dan aspek per divisi. Pakai untuk pertanyaan tingkat perusahaan.'),
        halaman,
      },
      annotations: READ_ONLY,
    }, (a) => answer('dashboard_organisasi', async () => {
      const r = await orgDashboard(db, a.kuartal, a.divisi, origin, { brief: a.ringkas === true, page: a.halaman });
      return withQuarterNote(r, a.kuartal, QUARTER_RULE.team(r.periode));
    }));
  }

  if (actor.hrd.includes('progress')) {
    server.registerTool('progress_360', {
      title: 'Progress 360° per divisi',
      description: 'Kelengkapan penilaian 360° wajib di periode aktif per divisi penilai, siapa yang belum lengkap, dan deadline.',
      inputSchema: {}, annotations: READ_ONLY,
    }, () => answer('progress_360', () => progress360(db, origin)));
  }

  if (actor.hrd.includes('kepatuhan')) {
    server.registerTool('kepatuhan_penilaian', {
      title: 'Flag Kepatuhan penilaian',
      description: 'Penilai yang terlambat atau belum mengirim penilaian 360° wajib setelah deadline di periode aktif, potongan −3 Skor 360° yang berlaku, yang ditetapkan HRD, dan yang belum masuk Skor 360°. Hanya jumlah, tanpa siapa yang dinilai. Mengubah potongan hanya di website.',
      inputSchema: { halaman }, annotations: READ_ONLY,
    }, (a) => answer('kepatuhan_penilaian', () => compliance(db, origin, a.halaman)));
  }

  if (['pegawai', 'struktur', 'pemetaan'].some((p) => actor.hrd.includes(p as never))) {
    server.registerTool('periksa_data_pegawai', {
      title: 'Pemeriksaan data pegawai dan struktur',
      description: 'Hal yang perlu dibereskan HRD: pegawai tanpa atasan, pemimpin tim tanpa manager, supervisor nonaktif yang masih punya anggota, anggota koordinator beda divisi, dan pegawai yang belum dinilai atau tidak punya tugas menilai di pemetaan periode aktif. Hanya pemeriksaan; perbaikan di website.',
      inputSchema: {}, annotations: READ_ONLY,
    }, () => answer('periksa_data_pegawai', () => structureCheck(db, origin)));
  }

  if (!actor.hrd.includes('laporan')) return;
  server.registerTool('daftar_belum_diringkas', {
    title: 'Laporan yang belum diringkas',
    description: 'Laporan periode aktif yang belum Final dan ringkasannya belum lengkap: pegawai, jumlah penilaian masuk, bagian yang kosong, usulan yang menunggu ditinjau, dan siap_diringkas (false = penilaian wajib untuknya belum masuk semua, belum boleh diringkas; penilaian_opsional_belum_masuk > 0 = boleh diringkas setelah pengguna setuju).',
    inputSchema: { halaman }, annotations: READ_ONLY,
  }, (a) => answer('daftar_belum_diringkas', () => pendingSummaries(db, origin, a.halaman)));

  server.registerTool('aturan_ringkasan', {
    title: 'Aturan penulisan ringkasan',
    description: 'Isi Aturan Penulisan Ringkasan yang disimpan HRD di website: sudah terisi atau belum, versi, siapa dan kapan terakhir mengubah, dan teksnya. Untuk memeriksa atau membahas aturan kapan saja, juga sebelum ada pegawai yang siap diringkas. Tidak mengubah apa pun; saat meringkas tetap pakai bahan_ringkasan.',
    inputSchema: {}, annotations: READ_ONLY,
  }, () => answer('aturan_ringkasan', () => summaryRulesInfo(db, origin), { untrusted: true }));

  server.registerTool('bahan_ringkasan', {
    title: 'Bahan ringkasan anonim',
    description: 'WAJIB dipanggil setiap kali menulis ringkasan laporan 360° (periode aktif), sebelum menulis apa pun: skor dan komentar anonim satu laporan beserta aturan_penulisan yang ditetapkan HRD di website. Menolak bila penilaian wajib untuk pegawai itu belum masuk semua. Bila hanya penilaian opsional yang belum masuk, minta konfirmasi pengguna dulu, lalu panggil lagi dengan lanjut_tanpa_opsional = true. Tulis persis mengikuti aturan itu (aturan umum + bagian jenisnya), bukan aturan dari ingatan. Pegawainya harus dipilih pengguna; bila belum disebut, tanyakan dulu (acak dari yang siap hanya bila pengguna bilang terserah). Kerjakan satu laporan dulu dan minta tanggapan sebelum lanjut. Untuk sekadar membaca laporan, pakai laporan_pegawai.',
    inputSchema: { kode, jenis, lanjut_tanpa_opsional }, annotations: READ_ONLY,
  }, (a) => answer('bahan_ringkasan', (note) => summaryMaterial(db, a.kode, a.jenis, origin, note, a.lanjut_tanpa_opsional === true), { untrusted: true }));

  if (actor.canWrite) {
    server.registerTool('simpan_usulan_ringkasan', {
      title: 'Simpan usulan ringkasan',
      description: 'Menyimpan usulan ringkasan untuk ditinjau HRD di website. Tidak mengubah laporan sampai HRD menekan Pakai. Panggil HANYA setelah pengguna melihat isinya dan setuju, dan hanya untuk ringkasan yang ditulis dari bahan_ringkasan (isi versi_aturan dari sana). Usulan lama dengan kunci yang sama diganti; usulan HRD lain tidak diganti tanpa ganti_usulan_orang_lain. Sebutkan nama pegawai di balasan (kolom pegawai).',
      inputSchema: {
        kode: z.string().trim().min(1).max(40).describe('Kode pegawai PERSIS seperti di bahan_ringkasan (bukan nama).'),
        jenis,
        versi_aturan: z.number().int().min(1).describe('Nilai versi_aturan dari bahan_ringkasan yang dipakai menulis ringkasan ini.'),
        lanjut_tanpa_opsional,
        ganti_usulan_orang_lain: z.boolean().optional().describe('true hanya bila pengguna sudah setuju usulan HRD lain untuk bagian ini diganti.'),
        usulan: z.array(z.object({
          kunci: z.string().min(1).max(1000).describe('Persis sama dengan kunci di bahan_ringkasan.'),
          ringkasan: z.string().trim().min(1).max(SUMMARY_MAX_LEN),
        })).min(1).max(30),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, (a) => answer('simpan_usulan_ringkasan', (note) =>
      proposeSummaries(db, actor, a.kode, a.jenis, a.usulan, origin, a.ganti_usulan_orang_lain === true, note, a.versi_aturan, a.lanjut_tanpa_opsional === true)));
  }
}
