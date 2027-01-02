-- ============================================================================
-- 0079 — Pengetatan akses: isi penilaian 360° hanya ditulis penilainya sendiri (audit 2027-01-02)
--
--  * Rating, komentar, dan esai: tambah/ubah/hapus hanya oleh PENILAINYA, dengan syarat yang sama untuk semua orang
--    (assessment_writable: periode aktif, form terbuka, pemetaan aktif, belum lewat deadline bila sudah terkirim).
--    HRD yang menjadi penilai mengikuti aturan yang sama seperti pegawai lain.
--  * Kepala penilaian orang lain: satu-satunya perubahan yang tersisa adalah PAKSA SELESAI (bagian Progress) — dari
--    belum ada/draf menjadi terkirim, pada periode aktif & pemetaan aktif. Tetap ditulis atas nama HRD yang menekan
--    tombol, karena penanda forced_by_hrd (0036) dikenali dari sana.
--  * Penilai, yang dinilai, dan periode sebuah penilaian tak pernah berganti setelah dibuat.
--  * BACA tidak berubah (asmt_read/ais_read/aqa_read, 0042).
--  * service_role (auth.uid() kosong: hapus draf, batalkan/pulihkan validitas, hapus periode, restore) tidak berubah.
--
-- Aturan ditegakkan di kebijakan RLS DAN trigger: trigger juga berlaku untuk penghapusan berantai.
-- Idempoten. Tanpa perubahan data. Kode lama & baru sama-sama jalan → boleh diterapkan sebelum rilis kode.
-- ⚠️ Jangan menjalankan ulang 0036–0047 sesudah ini (mengembalikan aturan lama); bila terlanjur, jalankan 0079 lagi.
-- Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

-- 1) Kepala penilaian: jalur HRD dipersempit menjadi Paksa Selesai --------------
drop policy if exists asmt_hrd on assessments;
drop policy if exists assessments_hrd_ins on assessments;
drop policy if exists assessments_hrd_upd on assessments;
drop policy if exists assessments_hrd_del on assessments;

create policy assessments_hrd_ins on assessments for insert with check (
  hrd_can('progress') and assessor_id <> auth.uid() and status = 'submitted'
);
create policy assessments_hrd_upd on assessments for update
  using (hrd_can('progress') and assessor_id <> auth.uid() and status = 'draft')
  with check (hrd_can('progress') and assessor_id <> auth.uid() and status = 'submitted');

create or replace function assessments_guard_owner() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  -- Diisi trigger lain (0036, 0044) atau memang berubah saat dikirim.
  free constant text[] := array['status', 'submitted_at', 'first_submitted_at', 'forced_by_hrd',
                                'exposure_status', 'exposure_confirmed_at', 'exposure_reason'];
begin
  if uid is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if old.assessor_id <> uid then
      raise exception 'Penilaian milik penilai lain tidak dapat dihapus' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and (new.id, new.period_id, new.assessor_id, new.target_id)
       is distinct from (old.id, old.period_id, old.assessor_id, old.target_id) then
    raise exception 'Penilai, yang dinilai, dan periode penilaian tidak dapat diganti' using errcode = '42501';
  end if;

  if new.assessor_id = uid then
    return new; -- miliknya sendiri: aturan pegawai biasa (asmt_write + trigger lain)
  end if;

  -- Milik orang lain: hanya Paksa Selesai.
  if not hrd_can('progress') or new.status <> 'submitted'
     or (tg_op = 'UPDATE' and old.status <> 'draft') then
    raise exception 'Penilaian milik penilai lain tidak dapat diubah' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Penilaian milik penilai lain tidak dapat diubah' using errcode = '42501';
  end if;
  if not exists (
    select 1 from mappings m join periods p on p.id = m.period_id
    where m.period_id = new.period_id and m.assessor_id = new.assessor_id
      and m.target_id = new.target_id and m.is_active and p.status = 'active'
  ) then
    raise exception 'Paksa Selesai hanya untuk pemetaan aktif di periode aktif' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_assessments_guard_owner on assessments;
create trigger trg_assessments_guard_owner
  before insert or update or delete on assessments
  for each row execute function assessments_guard_owner();

-- 2) Rating, komentar, dan esai: hanya penilainya --------------------------------
drop policy if exists ais_ins on assessment_indicator_scores;
drop policy if exists ais_upd on assessment_indicator_scores;
drop policy if exists ais_del on assessment_indicator_scores;
create policy ais_ins on assessment_indicator_scores for insert
  with check (assessment_writable(assessment_id));
create policy ais_upd on assessment_indicator_scores for update
  using (assessment_writable(assessment_id)) with check (assessment_writable(assessment_id));
create policy ais_del on assessment_indicator_scores for delete
  using (assessment_writable(assessment_id));

drop policy if exists aqa_ins on assessment_qual_answers;
drop policy if exists aqa_upd on assessment_qual_answers;
drop policy if exists aqa_del on assessment_qual_answers;
create policy aqa_ins on assessment_qual_answers for insert
  with check (assessment_writable(assessment_id));
create policy aqa_upd on assessment_qual_answers for update
  using (assessment_writable(assessment_id)) with check (assessment_writable(assessment_id));
create policy aqa_del on assessment_qual_answers for delete
  using (assessment_writable(assessment_id));

-- Isi = 0045, tanpa pengecualian HRD, ditambah pemeriksaan pemilik. Kepala yang sudah tak ada (a_assessor kosong)
-- = ikut terhapus bersama kepalanya, yang sudah diperiksa assessments_guard_owner.
create or replace function ais_guard_row() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  a_status assessment_status;
  a_period uuid;
  a_assessor uuid;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  select status, period_id, assessor_id into a_status, a_period, a_assessor from assessments
   where id = coalesce(new.assessment_id, old.assessment_id);
  if a_assessor <> auth.uid() then
    raise exception 'Isi penilaian hanya dapat diubah penilainya' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    if a_status = 'submitted' then
      raise exception 'Isi penilaian yang sudah terkirim tidak dapat dihapus' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and new.assessment_id <> old.assessment_id then
    raise exception 'Isi penilaian tidak dapat dipindahkan' using errcode = '42501';
  end if;
  if not exists (
    select 1 from indicators i join culture_aspects ca on ca.id = i.aspect_id
    where i.id = new.indicator_id and ca.period_id = a_period and i.is_active
  ) then
    raise exception 'Indikator tidak termasuk periode penilaian ini' using errcode = '42501';
  end if;
  if a_status = 'submitted' and (
       new.rating is null or new.rating < 1 or new.rating > 5
    or length(trim(coalesce(new.comment, ''))) < 20) then
    raise exception 'Penilaian terkirim wajib rating 1–5 dan evidence minimal 20 karakter' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function aqa_guard_row() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  a_status assessment_status;
  a_period uuid;
  a_assessor uuid;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  select status, period_id, assessor_id into a_status, a_period, a_assessor from assessments
   where id = coalesce(new.assessment_id, old.assessment_id);
  if a_assessor <> auth.uid() then
    raise exception 'Isi penilaian hanya dapat diubah penilainya' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    if a_status = 'submitted' then
      raise exception 'Isi penilaian yang sudah terkirim tidak dapat dihapus' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and new.assessment_id <> old.assessment_id then
    raise exception 'Isi penilaian tidak dapat dipindahkan' using errcode = '42501';
  end if;
  if not exists (select 1 from qualitative_questions q where q.id = new.question_id and q.period_id = a_period) then
    raise exception 'Pertanyaan esai tidak termasuk periode penilaian ini' using errcode = '42501';
  end if;
  if a_status = 'submitted' and length(trim(coalesce(new.answer, ''))) = 0 then
    raise exception 'Penilaian terkirim wajib menjawab semua esai' using errcode = '23514';
  end if;
  return new;
end $$;

-- 3) Penjaga lain: HRD sebagai penilai mengikuti aturan pegawai biasa ------------
-- Kelengkapan saat kirim (0045): hanya Paksa Selesai (milik orang lain, sudah diperiksa di atas) yang boleh kosong.
create or replace function assessments_guard_submit() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  missing int;
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' and not exists (
    select 1 from mappings m
    where m.period_id = new.period_id and m.assessor_id = new.assessor_id
      and m.target_id = new.target_id and m.is_active
  ) then
    raise exception 'Pasangan penilai → yang dinilai ini tidak punya pemetaan aktif' using errcode = '42501';
  end if;
  if new.assessor_id <> auth.uid() then
    return new;
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
    select count(*) into missing
      from indicators i join culture_aspects ca on ca.id = i.aspect_id
     where ca.period_id = new.period_id and i.is_active
       and not exists (
         select 1 from assessment_indicator_scores s
          where s.assessment_id = new.id and s.indicator_id = i.id
            and s.rating between 1 and 5
            and length(trim(coalesce(s.comment, ''))) >= 20);
    if missing > 0 then
      raise exception 'Lengkapi rating & evidence semua indikator sebelum mengirim (% belum lengkap)', missing using errcode = '23514';
    end if;
    select count(*) into missing
      from qualitative_questions q
     where q.period_id = new.period_id
       and not exists (
         select 1 from assessment_qual_answers x
          where x.assessment_id = new.id and x.question_id = q.id
            and length(trim(coalesce(x.answer, ''))) > 0);
    if missing > 0 then
      raise exception 'Jawab semua pertanyaan esai sebelum mengirim (% belum dijawab)', missing using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- Penilaian terkirim tak diturunkan/dihapus (0041).
create or replace function assessments_keep_submitted() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.status <> 'submitted' then
    raise exception 'Penilaian yang sudah terkirim tidak dapat dikembalikan ke draf' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and old.status = 'submitted' then
    raise exception 'Penilaian yang sudah terkirim tidak dapat dihapus' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

-- Batalkan/pulihkan validitas (0046) hanya lewat aplikasi (service_role).
create or replace function assessments_guard_invalidation() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.status::text = 'invalidated' then
      raise exception 'Penilaian yang dibatalkan validitasnya tidak dapat dihapus' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status::text = 'invalidated' then
    raise exception 'Penilaian ini telah dibatalkan validitasnya oleh HRD' using errcode = '42501';
  end if;
  if new.status::text = 'invalidated'
     or new.invalidated_at is not null or new.invalidated_by is not null or new.invalid_reason is not null then
    raise exception 'Pembatalan validitas hanya dapat dilakukan lewat aplikasi' using errcode = '42501';
  end if;
  return new;
end $$;

-- Terkirim + lewat deadline = terkunci (0047).
create or replace function assessments_guard_deadline_lock() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if assessment_locked_after_deadline(old.status::text, old.period_id) then
    raise exception 'Deadline sudah lewat — penilaian yang sudah terkirim tidak dapat diubah lagi' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
