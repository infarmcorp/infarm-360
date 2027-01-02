-- ============================================================================
-- CEK STATUS MIGRASI — jalankan di Supabase SQL Editor project mana pun
-- (production ATAU staging) untuk melihat migrasi 0001–0065 mana yang SUDAH
-- diterapkan ke database tsb, tanpa perlu mengingat riwayatnya secara manual.
--
-- Cara pakai: copy-paste seluruh isi file ini ke SQL Editor → Run. Kolom
-- "applied = false" pada baris paling atas (nomor kecil) TIDAK NORMAL — berarti
-- ada migrasi awal yang terlewat. Baris "applied = false" di nomor besar
-- (mendekati akhir) WAJAR bila memang belum sempat dijalankan — jalankan
-- file .sql-nya di supabase/migrations/ sesuai nomor sebelum PR/merge.
--
-- Catatan: tidak mendeteksi 0033 (migrasi DATA, bukan skema) — lihat catatan
-- di bawah tabel.
-- ============================================================================

select * from (values
  ('0001', 'tabel employees',                              to_regclass('public.employees') is not null),
  ('0002', 'kebijakan RLS emp_read',                        exists(select 1 from pg_policies where tablename='employees' and policyname='emp_read')),
  ('0003', 'tabel compliance_penalties',                    to_regclass('public.compliance_penalties') is not null),
  ('0004', 'kolom mappings.mandatory',                       exists(select 1 from information_schema.columns where table_name='mappings' and column_name='mandatory')),
  ('0005', 'tabel hrd_audit_log',                            to_regclass('public.hrd_audit_log') is not null),
  ('0006', 'kolom indicators.rating_guide',                  exists(select 1 from information_schema.columns where table_name='indicators' and column_name='rating_guide')),
  ('0007', 'indeks idx_assessments_period_assessor',         exists(select 1 from pg_indexes where indexname='idx_assessments_period_assessor')),
  ('0008', 'kebijakan RLS kpi_write',                        exists(select 1 from pg_policies where tablename='kpi_scores' and policyname='kpi_write')),
  ('0009', 'kebijakan RLS fr_read',                          exists(select 1 from pg_policies where tablename='final_reports' and policyname='fr_read')),
  ('0010', 'kolom periods.kpi_standard',                     exists(select 1 from information_schema.columns where table_name='periods' and column_name='kpi_standard')),
  ('0011', 'enum report_status berisi in_review',            exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='report_status' and e.enumlabel='in_review')),
  ('0012', 'kebijakan RLS asmt_read',                        exists(select 1 from pg_policies where tablename='assessments' and policyname='asmt_read')),
  ('0013', 'kolom employees.is_hrd_admin',                   exists(select 1 from information_schema.columns where table_name='employees' and column_name='is_hrd_admin')),
  ('0014', 'kolom relation_correction_requests.reviewed_at', exists(select 1 from information_schema.columns where table_name='relation_correction_requests' and column_name='reviewed_at')),
  ('0015', 'kolom mappings.is_adhoc',                        exists(select 1 from information_schema.columns where table_name='mappings' and column_name='is_adhoc')),
  ('0016', 'kolom employees.is_external',                    exists(select 1 from information_schema.columns where table_name='employees' and column_name='is_external')),
  ('0017', 'kolom periods.form_open',                        exists(select 1 from information_schema.columns where table_name='periods' and column_name='form_open')),
  ('0018', 'kolom employees.is_cross_reviewer',               exists(select 1 from information_schema.columns where table_name='employees' and column_name='is_cross_reviewer')),
  ('0019', 'kolom kpi_audit.action',                          exists(select 1 from information_schema.columns where table_name='kpi_audit' and column_name='action')),
  ('0020', 'kolom employees.joined_on',                       exists(select 1 from information_schema.columns where table_name='employees' and column_name='joined_on')),
  ('0021', 'kolom employees.is_coordinator',                  exists(select 1 from information_schema.columns where table_name='employees' and column_name='is_coordinator')),
  ('0022', 'assessment_indicator_scores.rating jadi numeric', exists(select 1 from information_schema.columns where table_name='assessment_indicator_scores' and column_name='rating' and data_type='numeric')),
  ('0023', 'kolom employees.hrd_sections',                    exists(select 1 from information_schema.columns where table_name='employees' and column_name='hrd_sections')),
  ('0024', 'tabel page_grants',                               to_regclass('public.page_grants') is not null),
  ('0025', 'kolom page_grants.can_edit',                      exists(select 1 from information_schema.columns where table_name='page_grants' and column_name='can_edit')),
  ('0026', 'rating presisi numeric(8,6)',                     exists(select 1 from information_schema.columns where table_name='assessment_indicator_scores' and column_name='rating' and numeric_scale=6)),
  ('0027', 'constraint page_grants_scope_check',              exists(select 1 from information_schema.table_constraints where table_name='page_grants' and constraint_name='page_grants_scope_check')),
  ('0028', 'kolom page_grants.scopes',                        exists(select 1 from information_schema.columns where table_name='page_grants' and column_name='scopes')),
  ('0029', 'constraint page_grants_scopes_valid',             exists(select 1 from information_schema.table_constraints where table_name='page_grants' and constraint_name='page_grants_scopes_valid')),
  ('0030', 'kolom employees.access_reviewed_at',              exists(select 1 from information_schema.columns where table_name='employees' and column_name='access_reviewed_at')),
  ('0031', 'tabel employee_weight_overrides',                 to_regclass('public.employee_weight_overrides') is not null),
  ('0032', 'kolom page_grants.can_finalize',                  exists(select 1 from information_schema.columns where table_name='page_grants' and column_name='can_finalize')),
  ('0034', 'kolom employees.nickname',                        exists(select 1 from information_schema.columns where table_name='employees' and column_name='nickname')),
  ('0035', 'kolom periods.mapping_published',                 exists(select 1 from information_schema.columns where table_name='periods' and column_name='mapping_published')),
  ('0036', 'kolom assessments.first_submitted_at',            exists(select 1 from information_schema.columns where table_name='assessments' and column_name='first_submitted_at')),
  ('0037', 'kolom assessments.exposure_status',               exists(select 1 from information_schema.columns where table_name='assessments' and column_name='exposure_status')),
  ('0038', 'kolom assessments.exposure_reason',                exists(select 1 from information_schema.columns where table_name='assessments' and column_name='exposure_reason')),
  ('0039', 'kolom assessment_indicator_scores.na_reason',      exists(select 1 from information_schema.columns where table_name='assessment_indicator_scores' and column_name='na_reason')),
  ('0040', 'kolom indicators.rating_key_points',               exists(select 1 from information_schema.columns where table_name='indicators' and column_name='rating_key_points')),
  ('0041', 'trigger trg_assessments_keep_submitted',           exists(select 1 from pg_trigger where tgname='trg_assessments_keep_submitted')),
  ('0042', 'fungsi kpi_assert_active_month',                   exists(select 1 from pg_proc where proname='kpi_assert_active_month')),
  ('0043', 'kolom late_penalty_waivers.points',                exists(select 1 from information_schema.columns where table_name='late_penalty_waivers' and column_name='points')),
  ('0044', 'trigger trg_assessments_block_exposure',           exists(select 1 from pg_trigger where tgname='trg_assessments_block_exposure')),
  ('0045', 'fungsi hrd_can',                                   exists(select 1 from pg_proc where proname='hrd_can')),
  ('0046', 'kolom assessments.invalidated_at',                 exists(select 1 from information_schema.columns where table_name='assessments' and column_name='invalidated_at')),
  ('0047', 'fungsi assessment_locked_after_deadline',         exists(select 1 from pg_proc where proname='assessment_locked_after_deadline')),
  ('0048', 'fungsi period_activate & period_delete',       exists(select 1 from pg_proc where proname='period_activate') and exists(select 1 from pg_proc where proname='period_delete')),
  ('0049', 'trigger trg_final_reports_block_self_acc',        exists(select 1 from pg_trigger where tgname='trg_final_reports_block_self_acc')),
  ('0050', 'tabel employee_report_folders',                  to_regclass('public.employee_report_folders') is not null),
  ('0051', 'bucket storage email-assets',                    exists(select 1 from storage.buckets where id = 'email-assets')),
  ('0052', 'tabel final_report_history (riwayat laporan)',    to_regclass('public.final_report_history') is not null),
  ('0053', 'tabel release_email_schedules (jadwal email rilis)', to_regclass('public.release_email_schedules') is not null),
  ('0054', 'tabel outside_mapping_notes (catatan di luar pemetaan)', to_regclass('public.outside_mapping_notes') is not null),
  ('0055', 'tabel development_plans (rencana pengembangan)', to_regclass('public.development_plans') is not null),
  ('0056', 'tabel development_plan_sessions (sesi 1-on-1)', to_regclass('public.development_plan_sessions') is not null),
  ('0057', 'fungsi dev_plan_replace_items & pengaman rencana', exists(select 1 from pg_proc where proname='dev_plan_replace_items') and exists(select 1 from pg_trigger where tgname='trg_dev_plan_items_guard')),
  ('0058', 'kolom outside_mapping_notes.incident_date (laporkan pelanggaran)', exists(select 1 from information_schema.columns where table_name='outside_mapping_notes' and column_name='incident_date')),
  ('0059', 'fungsi dev_plan_direksi_reads (baca Direksi = timnya)', exists(select 1 from pg_proc where proname='dev_plan_direksi_reads')),
  ('0060', 'tabel ai_settings (Pengaturan AI — eksperimen dev)', to_regclass('public.ai_settings') is not null),
  ('0061', 'kolom periods.violation_open & outside_mapping_notes.category (saklar laporkan pelanggaran)', exists(select 1 from information_schema.columns where table_name='periods' and column_name='violation_open') and exists(select 1 from information_schema.columns where table_name='outside_mapping_notes' and column_name='category')),
  ('0062', 'kolom outside_mapping_notes.reporter_ref & status (tindak lanjut laporkan pelanggaran)', exists(select 1 from information_schema.columns where table_name='outside_mapping_notes' and column_name='reporter_ref') and exists(select 1 from information_schema.columns where table_name='outside_mapping_notes' and column_name='status')),
  ('0063', 'kolom periods.pa_pdf (pengaturan PDF Pegawai)', exists(select 1 from information_schema.columns where table_name='periods' and column_name='pa_pdf')),
  ('0064', 'kolom ai_settings.rules_prompt & notes_prompt (Pengaturan AI — eksperimen dev)', exists(select 1 from information_schema.columns where table_name='ai_settings' and column_name='rules_prompt')),
  ('0065', 'kolom employees.coordinator_area (bidang koordinator)', exists(select 1 from information_schema.columns where table_name='employees' and column_name='coordinator_area')),
  ('0066', 'fungsi is_active_user (baca wajib login pegawai aktif)', exists(select 1 from pg_proc where proname='is_active_user')),
  ('0067', 'kebijakan no_oauth_token di SEMUA tabel (token Claude tak membuka database)', not exists(select 1 from pg_tables t where t.schemaname='public' and not exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=t.tablename and p.policyname='no_oauth_token'))),
  ('0068', 'tabel mcp_access & mcp_usage (koneksi Claude)', to_regclass('public.mcp_access') is not null and to_regclass('public.mcp_usage') is not null),
  ('0069', 'kolom mcp_access.can_write (izin Tulis koneksi Claude)', exists(select 1 from information_schema.columns where table_name='mcp_access' and column_name='can_write')),
  ('0070', 'summary_proposals & mcp_access.hrd_access (koneksi Claude HRD)', to_regclass('public.summary_proposals') is not null and exists(select 1 from information_schema.columns where table_name='mcp_access' and column_name='hrd_access')),
  ('0071', 'mcp_settings, plan_proposals & mcp_usage.subject_id (pengaman koneksi Claude)', to_regclass('public.mcp_settings') is not null and to_regclass('public.plan_proposals') is not null and exists(select 1 from information_schema.columns where table_name='mcp_usage' and column_name='subject_id')),
  ('0072', 'keterangan TIDAK DIPAKAI pada mcp_access.hrd_access & hrd_can_write', coalesce(col_description('public.mcp_access'::regclass, (select attnum from pg_attribute where attrelid='public.mcp_access'::regclass and attname='hrd_access')), '') like 'TIDAK DIPAKAI%'),
  ('0073', 'fungsi unlink_google_login (login Google)', exists(select 1 from pg_proc where proname='unlink_google_login')),
  ('0074', 'kolom outside_mapping_notes.for_leader (laporan pelanggaran ke atasan)', exists(select 1 from information_schema.columns where table_name='outside_mapping_notes' and column_name='for_leader')),
  ('0075', 'peran manager (user_role)', exists(select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname='user_role' and e.enumlabel='manager')),
  ('0076', 'kolom mcp_access.blocked_at (blokir koneksi Claude)', exists(select 1 from information_schema.columns where table_name='mcp_access' and column_name='blocked_at')),
  ('0077', 'tabel summary_rules (Aturan Penulisan Ringkasan)', to_regclass('public.summary_rules') is not null),
  ('0078', 'fungsi is_app_admin (Administrator Sistem)', exists(select 1 from pg_proc where proname='is_app_admin')),
  ('0079', 'trigger trg_assessments_guard_owner & kebijakan isi penilaian (pengetatan akses penilaian)', exists(select 1 from pg_trigger where tgname='trg_assessments_guard_owner') and not exists(select 1 from pg_policies where tablename in ('assessment_indicator_scores','assessment_qual_answers') and coalesce(qual,'') || coalesce(with_check,'') like '%progress%') and not exists(select 1 from pg_policies where tablename='assessments' and policyname in ('asmt_hrd','assessments_hrd_del'))),
  ('0080', 'fungsi final_report_merge_content, employee_set_boss, coordinator_set_team, coordinator_revoke', (select count(distinct proname) = 4 from pg_proc where proname in ('final_report_merge_content','employee_set_boss','coordinator_set_team','coordinator_revoke')))
) as t(migrasi, penanda_skema, applied)
order by migrasi;

-- 0033 (retire_cross_reviewer_to_grant) TIDAK ikut di atas — itu migrasi DATA
-- (memindahkan is_cross_reviewer=true ke baris page_grants), bukan perubahan
-- skema, jadi tak bisa dideteksi lewat information_schema. Cek manual:
--   select count(*) from employees where is_cross_reviewer = true;
-- Hasil 0 di database yang SUDAH lama dipakai (bukan database baru/kosong)
-- adalah tanda kuat 0033 sudah pernah dijalankan.
