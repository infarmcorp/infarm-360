import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { canAdmin, canSection, grantedAccess, employeeInScopes, reportDetailRoute } from '@/lib/auth/roles';
import { finalScoreOf } from '@/lib/scoring';
import { loadReport, reportForGrantViewer, withoutNamedFeedback, loadTeamReportForSpv, loadTeamReportForHrdSpv, loadTeamReportForCoordinator, loadSpvReportForDireksi, isDireksiReviewSubject } from '@/lib/report';
import { loadOrphanIds } from '@/lib/orphan-team';
import { ReportDoc } from '../report-doc';
import { ReportActions } from '../report-actions';
import { ReportHistoryPanel } from '../report-history-panel';
import { loadReportHistory } from '@/lib/report-history';
import { AspectSummaryEditor } from '../aspect-summary-editor';
import { AspectSummaryView } from '../aspect-summary-view';
import { RawFeedback } from '../raw-feedback';
import { ReportSplit } from '../report-split';
import { saveQualSummaries, savePdfNotes } from '@/app/(app)/admin/laporan/actions';
import { PDF_NOTE_KEYS } from '@/lib/pa-pdf';
import { AlertTriangle, ArrowLeft, FileText, Info } from 'lucide-react';
import { CARD } from '@/components/infarm-ui';
import { INFARM_PAGE } from '@/app/infarm-fonts';
import { aiSummaryEnabled } from '@/lib/ai/gemini';
import { loadAiSettings } from '@/lib/ai/settings';
import { loadProposals, type Proposals } from '@/lib/summary-proposals';
import { mcpEnabled } from '@/lib/mcp/config';

// Server Action "Ringkas otomatis" (Gemini/Claude) berjalan di route ini dan bisa menunggu jawaban AI hingga ±55 dtk
// (GEMINI_TIMEOUT_MS). 60 dtk = batas yang aman untuk semua paket Vercel.
export const maxDuration = 60;

// Label ringkasan pertanyaan kualitatif (dipakai editor & tampilan read-only).
const QUAL_TITLE = 'Ringkasan Umpan Balik Kualitatif 360°';
const QUAL_INTRO = 'Rangkuman kalibrasi HRD atas jawaban pertanyaan kualitatif (esai) 360° — anonim, tanpa menyebut identitas penilai.';

/**
 * Dokumen Laporan rinci satu pegawai. Tiga jalur tampilan:
 *  - SPV & HRD mode-SPV → DETAIL AGREGAT saja (L1+L2, anonim, TANPA komentar mentah),
 *    tampak hanya bila HRD sudah merilis ('in_review') / final.
 *  - HRD mode-admin → laporan penuh + panel aksi & raw feedback (anonim).
 *  - Direksi → HANYA laporan SPV (agregat L2, via Laporan Kinerja Tim); laporan non-SPV DITOLAK.
 *
 * PERIODE (2026-08): `?period=<id>` membuka laporan KUARTAL LAMPAU (dipakai filter periode di
 * Laporan Kinerja Tim). Default tetap periode aktif. Periode non-aktif = LIHAT-SAJA: panel aksi
 * (finalisasi/rilis) & editor ringkasan disembunyikan — Server Action-nya memang menolak periode
 * tak aktif, jadi menampilkan tombolnya hanya akan berujung error.
 */
export default async function LaporanDetailPage({
  params, searchParams,
}: {
  params: Promise<{ employeeId: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const { employeeId } = await params;
  const { period: periodParam } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: me } = await supabase.from('employees').select('role, is_hrd_admin, is_coordinator, hrd_sections, dept').eq('id', user.id).maybeSingle();
  const role = me?.role;
  const isAdmin = canAdmin(me);
  // Ringkas otomatis (Gemini/Claude) — hanya dev/staging; aksi server menegakkan gerbang yang sama.
  const aiOn = aiSummaryEnabled();
  const aiCfg = aiOn ? await loadAiSettings(createAdminClient()) : null;
  const aiInfoBase = aiCfg ? { model: aiCfg.model || 'model belum dipilih', version: aiCfg.version } : undefined;
  // Pemegang grant "Review & Finalisasi" (Manajemen Akses) juga boleh membuka detail dalam lingkupnya
  // (dicek di cabang grant di bawah). Tanpa itu, gate kasar tetap: SPV / HRD / Direksi / Koordinator.
  // SADAR-MODE: HRD "penuh" HANYA di Mode Admin; di Mode-SPV, akses detail lewat grant (bila ada).
  const jarEarly = await cookies();
  const hrdModeEarly = jarEarly.get('hrd_mode')?.value === 'admin' ? 'admin' : 'spv';
  const isHrdFull = canSection(me, 'laporan') && hrdModeEarly === 'admin';
  let reviewGrant: { scopes: import('@/lib/auth/roles').PageScope[]; canEdit: boolean; canFinalize: boolean } | null = null;
  if (!isHrdFull) {
    const { data: grantRows } = await supabase.from('page_grants').select('section, scope, scopes, can_edit, can_finalize').eq('employee_id', user.id);
    reviewGrant = grantedAccess(grantRows, 'review');
  }
  // Jalur tampilan (sadar-mode; diuji di tests/report-detail-route.test.ts). Pemegang izin HRD di mode
  // posisi-asli tak lagi mendapat tampilan HRD penuh (sisa temuan no. 11, Gelombang 3).
  const route = reportDetailRoute(me, hrdModeEarly, !!reviewGrant);
  if (route === 'denied') {
    return <Shell><p className={MSG}>Halaman ini untuk SPV / HRD / Direksi.</p></Shell>;
  }

  // Jalur "seperti SPV": SPV biasa ATAU HRD-posisi di mode posisi-asli (dibatasi setara SPV, tanpa raw 360°).
  // Cookie absen = base/SPV (konsisten dgn layout.tsx; login mereset ke base) — lihat reportDetailRoute.
  const asSpv = route === 'spv';

  // Periode: `?period=` bila dikenal, selain itu periode AKTIF. Id tak dikenal diabaikan
  // (tak boleh memaksa halaman membaca periode yang tak ada).
  const { data: periodRows } = await supabase
    .from('periods').select('id, label, has_360, status').order('start_date', { ascending: false });
  const allPeriods = periodRows ?? [];
  const ap = (periodParam ? allPeriods.find((p) => p.id === periodParam) : undefined)
    ?? allPeriods.find((p) => p.status === 'active')
    ?? null;
  if (!ap) return <Shell><p className={MSG}>Belum ada periode penilaian.</p></Shell>;
  // Periode lampau → seluruh jalur tulis (finalisasi/rilis/ringkasan) ditutup di UI.
  const periodActive = ap.status === 'active';

  // Apakah subjek = SPV/pemimpin tim (untuk eskalasi Direksi→SPV & pelabelan tombol HRD).
  const subjectIsSpv = await isDireksiReviewSubject(employeeId);

  // ── Jalur GRANT "Review & Finalisasi" (Manajemen Akses, Tahap 2) ─────────────────────────────
  // Pemegang grant 'review' (non-HRD-penuh) membuka detail pegawai DALAM LINGKUP-nya. Diprioritaskan
  // di atas cabang peran (Direksi/Koordinator/SPV) — grant eksplisit & berlingkup. Baca via
  // service_role (pemegang bukan is_hrd() → RLS memblokir). loadReport memuat L3 bernama (`assessors`)
  // → WAJIB dibuang di server via reportForGrantViewer sebelum dikirim ke ReportDoc (komponen klien).
  // READ-ONLY bila can_edit=false; panel aksi & editor hanya bila boleh-edit.
  if (route === 'grant' && reviewGrant) {
    const admin = createAdminClient();
    const { data: tgt } = await admin.from('employees').select('dept').eq('id', employeeId).maybeSingle();
    // Tim naungan (hanya bila lingkup 'coordinator_team'): id anggota tim pemegang grant.
    const teamIds = reviewGrant.scopes.includes('coordinator_team')
      ? new Set(((await admin.from('coordinator_team_members').select('employee_id').eq('coordinator_id', user.id)).data ?? []).map((r) => r.employee_id))
      : undefined;
    // Target harus masuk SALAH SATU lingkup grant (employeeInScopes; 'self'/'coordinator_team' = per-ID).
    const inScope = !!tgt && employeeInScopes(reviewGrant.scopes, me?.dept ?? '', user.id, { id: employeeId, dept: tgt.dept ?? null }, teamIds);
    if (!inScope) {
      return <Shell>
        <BackLink href="/admin/laporan">Review & Finalisasi</BackLink>
        <p className={MSG}>Pegawai ini di luar lingkup akses yang diberikan kepada Anda.</p>
      </Shell>;
    }
    const loaded = await loadReport(admin, employeeId, ap);
    if (!loaded) {
      return <Shell>
        <BackLink href="/admin/laporan">Review & Finalisasi</BackLink>
        <p className={MSG}>Data tidak ditemukan.</p>
      </Shell>;
    }
    // Laporan DIRI SENDIRI (mis. lingkup 'self'/'own_division'/'all') → tanpa umpan balik mentah;
    // pengecualian Direksi (boleh melihat raw miliknya). HRD Mode Admin tak lewat cabang ini.
    const hideOwnRaw = employeeId === user.id && role !== 'direksi';
    const data = reportForGrantViewer(loaded, { isSelf: employeeId === user.id, isDireksi: role === 'direksi' });
    // Periode lampau → turunkan ke lihat-saja, apa pun tingkat izin grant-nya.
    const canEditReport = reviewGrant.canEdit && periodActive;       // Meringkas+ → boleh tulis Ringkasan Aspek
    const canFinalizeReport = reviewGrant.canFinalize && periodActive; // Finalisasi → boleh panel aksi (finalisasi/rilis)
    const locked = data.status === 'finalized' || !canEditReport;

    // Untuk panel aksi (hanya saat boleh FINALISASI): deteksi Skor 360° basi + bulan KPI belum terisi.
    let gStale = false;
    let gTotalMonths = 0;
    let gMissingMonths: string[] = [];
    if (canFinalizeReport) {
      const [r360meta, lastAsmt, lastCorr, pmonthsRes] = await Promise.all([
        admin.from('result_360').select('computed_at').eq('employee_id', employeeId).eq('period_id', ap.id).maybeSingle(),
        admin.from('assessments').select('submitted_at').eq('target_id', employeeId).eq('period_id', ap.id)
          .eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(1).maybeSingle(),
        admin.from('relation_correction_requests').select('reviewed_at').eq('target_id', employeeId).eq('period_id', ap.id)
          .eq('status', 'approved').not('reviewed_at', 'is', null).order('reviewed_at', { ascending: false }).limit(1).maybeSingle(),
        admin.from('period_months').select('ym').eq('period_id', ap.id),
      ]);
      if (data.has360) {
        const computedAt = r360meta.data?.computed_at ?? null;
        const newer = (ts: string | null) => !!ts && (!computedAt || new Date(ts).getTime() > new Date(computedAt).getTime());
        gStale = (!computedAt && !!lastAsmt.data?.submitted_at) || newer(lastAsmt.data?.submitted_at ?? null) || newer(lastCorr.data?.reviewed_at ?? null);
      }
      const allMonths = (pmonthsRes.data ?? []).map((m) => m.ym).sort();
      const { data: empKpi } = allMonths.length
        ? await admin.from('kpi_scores').select('ym').eq('employee_id', employeeId).in('ym', allMonths)
        : { data: [] as { ym: string }[] };
      const have = new Set((empKpi ?? []).map((k) => k.ym));
      gTotalMonths = allMonths.length;
      gMissingMonths = allMonths.filter((m) => !have.has(m));
    }

    return (
      <Shell>
        <BackLink href="/admin/laporan">Review & Finalisasi</BackLink>
        <div>
          {!canEditReport && (
            <div className="mb-4 flex gap-2 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed bg-neutral-tint text-ink-soft no-print">
              <Info className="w-4 h-4 shrink-0 mt-px" aria-hidden />
              <span>
              <strong>Hanya lihat</strong> (akses terbatas dari HRD). Laporan hanya dapat diubah oleh pihak berwenang.</span>
            </div>
          )}
          {canEditReport && !canFinalizeReport && (
            <div className="mb-4 flex gap-2 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed bg-warn-tint text-warn-ink no-print">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-px" aria-hidden />
              <span>
              Anda dapat menulis <strong>Ringkasan Aspek</strong>. Finalisasi dan kalibrasi skor tetap wewenang HRD.</span>
            </div>
          )}
          {canFinalizeReport && (
            <ReportActions
              employeeId={employeeId}
              status={data.status}
              finalScore={data.finalScore}
              liveFinal={finalScoreOf(data.kpiAvg, data.s360, data.has360)}
              canCompute={data.kpiAvg != null || (data.has360 && data.s360 != null)}
              totalMonths={gTotalMonths}
              missingMonths={gMissingMonths}
              stale360={gStale}
              subjectIsSpv={subjectIsSpv}
            />
          )}
          {(() => {
            const leftCol = (<>
          <ReportDoc data={data} anonymize hideAssessorComments />
          {data.has360 && (canEditReport ? (
            <>
              <AspectSummaryEditor employeeId={employeeId} aspects={data.aspects.map((a) => a.name)} initial={data.aspectSummaries} locked={locked} aiKind={aiOn ? 'aspect' : undefined} aiInfo={aiInfoBase} />
              {data.qualQuestions.length > 0 && (
                <AspectSummaryEditor
                  employeeId={employeeId}
                  aspects={data.qualQuestions}
                  initial={data.qualSummaries}
                  locked={locked}
                  saveAction={saveQualSummaries}
                  aiKind={aiOn ? 'qual' : undefined}
                  aiInfo={aiInfoBase}
                  title={QUAL_TITLE}
                  intro={QUAL_INTRO}
                  noun="pertanyaan"
                />
              )}
            </>
          ) : (
            <>
              <AspectSummaryView summaries={data.aspectSummaries} />
              <AspectSummaryView summaries={data.qualSummaries} title={QUAL_TITLE} intro={QUAL_INTRO} />
            </>
          ))}
            </>);
            // Dua kolom (kiri laporan, kanan komentar murni) bila ada komentar untuk ditampilkan.
            return data.has360 && !hideOwnRaw
              ? <ReportSplit left={leftCol} right={<RawFeedback byAspect={data.byAspect} essays={data.essays} badge="AKSES HRD" className="" />} />
              : leftCol;
          })()}
        </div>
      </Shell>
    );
  }

  // Direksi meninjau laporan SPV → jalur AGREGAT L2 (eskalasi Pegawai→SPV, SPV→Direksi),
  // sama seperti SPV meninjau timnya: tanpa komentar mentah, tampak setelah HRD rilis.
  // Target non-SPV → jatuh ke jalur Direksi lama (laporan penuh read-only) di bawah.
  if (role === 'direksi' && (subjectIsSpv || (await loadOrphanIds()).includes(employeeId))) {
    const data = await loadSpvReportForDireksi(user.id, employeeId, ap);
    if (!data) {
      return (
        <Shell>
          <BackLink href="/laporan-tim">Laporan Kinerja Tim</BackLink>
          <p className={MSG}>Laporan belum dirilis HRD untuk ditinjau.</p>
        </Shell>
      );
    }
    return (
      <Shell>
        <BackLink href="/laporan-tim">Laporan Kinerja Tim</BackLink>
        <div>
          <ReportDoc data={data} anonymize hideAssessorComments />
          {data.has360 && <AspectSummaryView summaries={data.aspectSummaries} />}
          {data.has360 && <AspectSummaryView summaries={data.qualSummaries} title={QUAL_TITLE} intro={QUAL_INTRO} />}
          {data.has360 && <RawFeedback byAspect={data.byAspect} essays={data.essays} badge="DIREKSI" />}
        </div>
      </Shell>
    );
  }

  // Direksi HANYA boleh meninjau laporan SPV (lewat Laporan Kinerja Tim). Sampai di sini
  // dengan role 'direksi' berarti subjek BUKAN SPV → tolak akses (laporan pegawai non-SPV).
  if (role === 'direksi') {
    return (
      <Shell>
        <BackLink href="/laporan-tim">Laporan Kinerja Tim</BackLink>
        <p className={MSG}>Direksi hanya dapat meninjau laporan Supervisor (SPV) dan pegawai yang SPV-nya sudah keluar.</p>
      </Shell>
    );
  }

  // Jalur KOORDINATOR (grant is_coordinator, role bukan SPV/HRD/Direksi): detail agregat L2
  // (radar/aspek + ringkasan), TANPA umpan balik mentah (L3), hanya bila HRD sudah merilis &
  // pegawai ada di tim koordinasinya. Baca via service_role berlingkup (loadTeamReportForCoordinator).
  if (route === 'coordinator') {
    const data = await loadTeamReportForCoordinator(user.id, employeeId, ap);
    if (!data) {
      return (
        <Shell>
          <BackLink href="/laporan-tim">Laporan Kinerja Tim</BackLink>
          <p className={MSG}>
            Laporan belum dirilis HRD untuk ditinjau, atau di luar lingkup tim koordinasi Anda.
          </p>
        </Shell>
      );
    }
    return (
      <Shell>
        <BackLink href="/laporan-tim">Laporan Kinerja Tim</BackLink>
        <div>
          <ReportDoc data={data} anonymize hideAssessorComments />
          {data.has360 && <AspectSummaryView summaries={data.aspectSummaries} />}
          {data.has360 && <AspectSummaryView summaries={data.qualSummaries} title={QUAL_TITLE} intro={QUAL_INTRO} />}
          {data.has360 && <RawFeedback byAspect={data.byAspect} essays={data.essays} badge="KOORDINATOR" />}
        </div>
      </Shell>
    );
  }

  // Tautan kembali sadar-peran: jalur SPV ke Laporan Kinerja Tim, HRD-admin ke Daftar Laporan.
  // Periode ikut dibawa agar kembali ke kuartal yang sedang ditinjau, bukan lompat ke periode aktif.
  const backQS = periodActive ? '' : `?period=${ap.id}`;
  const back = asSpv
    ? { href: `/laporan-tim${backQS}`, label: 'Laporan Kinerja Tim' }
    : { href: '/admin/laporan', label: 'Daftar Laporan' };

  // Jalur "seperti SPV" (SPV biasa + HRD mode-SPV): detail agregat (radar/aspek + ringkasan
  // aspek HRD) + umpan balik mentah ANONIM (tanpa L3 bernama; laporan diri sendiri tanpa raw).
  // Tampak hanya bila HRD sudah merilis ('in_review') / 'finalized'. Lingkup = sedivisi.
  if (route === 'spv') {
    const data = role === 'spv'
      ? await loadTeamReportForSpv(user.id, employeeId, ap)
      : await loadTeamReportForHrdSpv(user.id, employeeId, ap);
    if (!data) {
      return (
        <Shell>
          <BackLink href={back.href}>{back.label}</BackLink>
          <p className={MSG}>
            Laporan belum dirilis HRD untuk ditinjau, atau di luar lingkup tim Anda.
          </p>
        </Shell>
      );
    }
    return (
      <Shell>
        <BackLink href={back.href}>{back.label}</BackLink>
        <div>
          <ReportDoc data={data} anonymize hideAssessorComments />
          {data.has360 && <AspectSummaryView summaries={data.aspectSummaries} />}
          {data.has360 && <AspectSummaryView summaries={data.qualSummaries} title={QUAL_TITLE} intro={QUAL_INTRO} />}
          {/* Laporan diri sendiri: raw sudah dibuang loader (withoutRaw) → jangan tampilkan seksinya. */}
          {data.has360 && employeeId !== user.id && <RawFeedback byAspect={data.byAspect} essays={data.essays} badge={role === 'spv' ? 'SPV' : 'HRD (MODE SPV)'} />}
        </div>
      </Shell>
    );
  }

  // Sisa di luar Mode Admin = pegawai ber-izin HRD di mode posisi-asli (bukan SPV/Koordinator, tanpa grant
  // Review) → tak ada tampilan untuknya di sini; tampilan HRD penuh hanya di Mode Admin.
  if (route === 'need-admin') {
    return <Shell><p className={MSG}>Detail laporan pegawai lain hanya ada di <strong>Mode Admin</strong>.
      Pindah lewat tombol di menu samping, lalu buka dari Review &amp; Finalisasi.</p></Shell>;
  }

  // Jalur HRD (mode admin): laporan penuh (tunduk RLS; raw 360° untuk HRD anonim).
  // Direksi tak sampai di sini (diblok di atas); asSpv sudah ditangani → sisanya = HRD admin.
  // L3 bernama (`assessors`) DIBUANG di server: tak pernah ditampilkan di jalur ini (hideAssessorComments),
  // jadi tak boleh ikut terkirim ke browser. Komentar mentah ANONIM tetap (HRD meringkas, termasuk laporannya sendiri).
  const loadedFull = await loadReport(supabase, employeeId, ap);
  // Laporan pelanggaran (dulu Catatan di Luar Pemetaan) TIDAK dimuat di sini sejak 2026-11-10 — pindah ke
  // halaman HRD "Laporan Pelanggaran" (admin/pelanggaran).
  const data = loadedFull ? withoutNamedFeedback(loadedFull) : null;
  if (!data) {
    return <Shell><p className={MSG}>Data tidak ditemukan atau di luar lingkup akses Anda.</p></Shell>;
  }

  // Deteksi "Skor 360° basi": skor usang bila ada perubahan SETELAH hitung ulang terakhir —
  // (a) penilaian terkirim/diubah (assessments.submitted_at > result_360.computed_at), ATAU
  // (b) KOREKSI RELASI di-ACC (reviewed_at > computed_at) yang mengubah kelas bobot. Juga basi
  // bila ada penilaian tapi result_360 belum pernah dihitung. Hanya HRD pada periode ber-360°.
  let score360Stale = false;
  const staleReasons: string[] = []; // alasan spesifik kenapa skor basi (untuk banner)
  if (isAdmin && data.has360) {
    const [r360meta, lastAsmt, lastCorr] = await Promise.all([
      supabase.from('result_360').select('computed_at').eq('employee_id', employeeId).eq('period_id', ap.id).maybeSingle(),
      supabase.from('assessments').select('submitted_at').eq('target_id', employeeId).eq('period_id', ap.id)
        .eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('relation_correction_requests').select('reviewed_at').eq('target_id', employeeId).eq('period_id', ap.id)
        .eq('status', 'approved').not('reviewed_at', 'is', null).order('reviewed_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    const computedAt = r360meta.data?.computed_at ?? null;
    const lastSubmitted = lastAsmt.data?.submitted_at ?? null;
    const lastReviewed = lastCorr.data?.reviewed_at ?? null;
    const newerThanCompute = (ts: string | null) =>
      !!ts && (!computedAt || new Date(ts).getTime() > new Date(computedAt).getTime());
    const neverComputed = !computedAt && !!lastSubmitted;
    const staleByAssessment = newerThanCompute(lastSubmitted);
    const staleByCorrection = newerThanCompute(lastReviewed);

    if (neverComputed) {
      staleReasons.push('Skor 360° belum pernah dihitung untuk pegawai ini, padahal sudah ada penilaian yang masuk.');
    } else {
      if (staleByAssessment) staleReasons.push('Ada penilaian 360° yang dikirim atau diubah oleh penilai setelah Skor 360° terakhir dihitung.');
      if (staleByCorrection) staleReasons.push('Ada Koreksi Garis Hubungan yang disetujui setelah Skor 360° terakhir dihitung. Hitung ulang skor karena kelas bobot penilai berubah.');
    }
    score360Stale = staleReasons.length > 0;
  }

  // Bulan KPI yang belum terisi (untuk konfirmasi LUNAK saat Finalisasi — pegawai baru
  // aktif sebagian periode itu sah; HRD yang memutuskan).
  let kpiTotalMonths = 0;
  let kpiMissingMonths: string[] = [];
  if (isAdmin) {
    const { data: pmonths } = await supabase.from('period_months').select('ym').eq('period_id', ap.id);
    const allMonths = (pmonths ?? []).map((m) => m.ym).sort();
    const { data: empKpi } = allMonths.length
      ? await supabase.from('kpi_scores').select('ym').eq('employee_id', employeeId).in('ym', allMonths)
      : { data: [] as { ym: string }[] };
    const have = new Set((empKpi ?? []).map((k) => k.ym));
    kpiTotalMonths = allMonths.length;
    kpiMissingMonths = allMonths.filter((m) => !have.has(m));
  }

  // Riwayat Laporan (migrasi 0052): kapan ACC diberikan/dibatalkan, perubahan status & Skor Akhir.
  // HRD saja; dibaca via service_role (pemanggil sudah lolos gerbang HRD di atas).
  const history = isAdmin ? await loadReportHistory(createAdminClient(), employeeId, ap.id) : null;

  // Usulan ringkasan dari konektor Claude HRD (0070). Gagal baca / tabel belum ada = tanpa usulan, laporan tetap tampil.
  const proposals: Proposals = isAdmin && periodActive && data.status !== 'finalized' && mcpEnabled(process.env, 'hrd')
    ? await loadProposals(createAdminClient() as unknown as typeof supabase, employeeId, ap.id).catch(() => ({})) : {};

  // PDF Pegawai (format templat HRD, tanpa komentar mentah) — halaman cetak terpisah.
  const pdfHref = `/laporan/${employeeId}/pdf-pegawai${periodParam ? `?period=${ap.id}` : ''}`;
  // isAdmin (pemegang izin HRD, bukan asSpv) → tampilan admin penuh (panel aksi + raw
  // feedback anonim). Direksi tak sampai di sini (hanya laporan SPV L2, diblok di atas).
  return (
    <Shell>
      <BackLink href={back.href}>{back.label}</BackLink>
      <div>
          {/* Peringatan skor 360° basi: penilaian berubah setelah hitung ulang terakhir. */}
          {isAdmin && score360Stale && (
            <div className="mb-4 flex items-start gap-2 bg-warn-tint rounded-xl px-3.5 py-2.5 text-xs leading-relaxed text-warn-ink no-print">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-px" aria-hidden />
              <div>
                <strong>Skor 360° perlu dihitung ulang.</strong> Penyebab:
                <ul className="list-disc pl-5 mt-1 mb-1.5 space-y-0.5">
                  {staleReasons.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
                Jalankan <strong>&quot;Hitung Ulang Skor 360°&quot;</strong> (kokpit di halaman{' '}
                <Link href="/admin/laporan" className="underline font-bold">Review & Finalisasi</Link>), lalu
                Simpan Draf / Rilis / Finalisasi ulang agar Skor Akhir mencerminkan kondisi terbaru.
              </div>
            </div>
          )}
          {/* Penanda periode lampau — menjelaskan hilangnya panel aksi & editor. */}
          {!periodActive && (
            <p className="mb-4 rounded-xl bg-warn-tint px-3.5 py-2.5 text-xs text-warn-ink no-print">
              Laporan periode <strong>{ap.label}</strong> (sudah tidak aktif) — ditampilkan untuk ditinjau, tanpa perubahan.
            </p>
          )}
          {/* HRD: panel aksi (Unduh PDF Pegawai / Simpan Draf / Rilis ke SPV / Finalisasi Hasil).
              Hanya di periode AKTIF — Server Action-nya menolak periode tak aktif. */}
          {isAdmin && periodActive && (
            <ReportActions
              employeeId={employeeId}
              status={data.status}
              finalScore={data.finalScore}
              liveFinal={finalScoreOf(data.kpiAvg, data.s360, data.has360)}
              canCompute={data.kpiAvg != null || (data.has360 && data.s360 != null)}
              totalMonths={kpiTotalMonths}
              missingMonths={kpiMissingMonths}
              stale360={score360Stale}
              subjectIsSpv={subjectIsSpv}
              pdfHref={pdfHref}
            />
          )}
          {isAdmin && !periodActive && (
            <Link href={pdfHref} prefetch={false} className="no-print mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold min-h-9 px-3.5 rounded-control border border-line bg-surface text-ink-soft hover:text-ink hover:border-line-strong">
              <FileText className="w-4 h-4" aria-hidden /> Unduh PDF Pegawai
            </Link>
          )}
          {history && <ReportHistoryPanel history={history} />}
          {/* HRD: sembunyikan blok komentar-per-penilai (bernama) → diganti raw feedback anonim;
              tombol cetak bawaan disembunyikan — HRD hanya mengunduh PDF Pegawai (cetak lengkap + komentar mentah dihapus 2026-11-18). */}
          {(() => {
            const doc = <ReportDoc data={data} anonymize={false} hideAssessorComments={isAdmin} hidePrint={isAdmin} />;
            // Isian PDF Pegawai (Kesimpulan & Masukan Lain) — HRD saja, ikut kunci Final seperti ringkasan.
            const notesEditor = isAdmin ? (
              <AspectSummaryEditor
                employeeId={employeeId}
                aspects={[...PDF_NOTE_KEYS]}
                initial={data.pdfNotes}
                proposal={proposals.notes && { ...proposals.notes, kind: 'notes' }}
                locked={data.status === 'finalized' || !periodActive}
                saveAction={savePdfNotes}
                title="Isian PDF Pegawai"
                intro="Hanya tampil di PDF Pegawai. Kesimpulan: 1–3 kalimat di awal Ringkasan Umpan Balik Kualitatif. Masukan Lain dari Penilai (opsional): masukan penilai di luar topik indikator."
                noun="isian"
                aiKind={aiOn && data.has360 ? 'notes' : undefined}
                aiInfo={aiInfoBase && { ...aiInfoBase, settingsHref: '/admin/ai' }}
              />
            ) : null;
            if (!(isAdmin && data.has360)) return <>{doc}{notesEditor}</>;
            // HRD: dua kolom — kiri laporan + editor ringkasan, kanan komentar murni (menempel, gulir sendiri).
            return (
              <ReportSplit
                left={<>
              {doc}
              <AspectSummaryEditor employeeId={employeeId} aspects={data.aspects.map((a) => a.name)} initial={data.aspectSummaries} locked={data.status === 'finalized' || !periodActive} proposal={proposals.aspect && { ...proposals.aspect, kind: 'aspect' }} aiKind={aiOn ? 'aspect' : undefined} aiInfo={aiInfoBase && { ...aiInfoBase, settingsHref: '/admin/ai' }} />
              {data.qualQuestions.length > 0 && (
                <AspectSummaryEditor
                  employeeId={employeeId}
                  aspects={data.qualQuestions}
                  initial={data.qualSummaries}
                  proposal={proposals.qual && { ...proposals.qual, kind: 'qual' }}
                  locked={data.status === 'finalized' || !periodActive}
                  saveAction={saveQualSummaries}
                  aiKind={aiOn ? 'qual' : undefined}
                  aiInfo={aiInfoBase && { ...aiInfoBase, settingsHref: '/admin/ai' }}
                  title={QUAL_TITLE}
                  intro={QUAL_INTRO}
                  noun="pertanyaan"
                />
              )}
              {notesEditor}
                </>}
                right={<RawFeedback byAspect={data.byAspect} essays={data.essays} className="" />}
              />
            );
          })()}
        </div>
    </Shell>
  );
}

// Pesan status (belum dirilis / di luar lingkup / tak ditemukan) = kartu putih Design System Infarm.
const MSG = `${CARD} text-[13px] text-ink-soft`;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    // Kanvas Design System Infarm; saat cetak latar putih tanpa padding (globals.css @media print).
    <main className={`${INFARM_PAGE} w-full min-h-full px-5 py-7 lg:px-7 print:bg-white print:p-0`}>
      <div>{children}</div>
    </main>
  );
}

/** Tautan kembali ke daftar asal (tak ikut dicetak). */
function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="no-print mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-soft hover:text-brand">
      <ArrowLeft className="w-4 h-4" aria-hidden /> {children}
    </Link>
  );
}
