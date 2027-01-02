-- PEMBATALAN 0079 — mengembalikan aturan penilaian 360° ke keadaan sebelum 0079. BUKAN migrasi: jalankan hanya bila
-- 0079 harus dibatalkan (TEKNIS.md §1). Tanpa perubahan data. Untuk memasang lagi, jalankan ulang 0079.
begin;
drop trigger if exists trg_assessments_guard_owner on assessments;
drop function if exists assessments_guard_owner();
drop policy if exists assessments_hrd_ins on assessments;
drop policy if exists assessments_hrd_upd on assessments;
drop policy if exists ais_del on assessment_indicator_scores;
create policy ais_del on assessment_indicator_scores for delete using ((hrd_can('progress'::text) OR assessment_writable(assessment_id)));
drop policy if exists ais_ins on assessment_indicator_scores;
create policy ais_ins on assessment_indicator_scores for insert with check ((hrd_can('progress'::text) OR assessment_writable(assessment_id)));
drop policy if exists ais_upd on assessment_indicator_scores;
create policy ais_upd on assessment_indicator_scores for update using ((hrd_can('progress'::text) OR assessment_writable(assessment_id))) with check ((hrd_can('progress'::text) OR assessment_writable(assessment_id)));
drop policy if exists aqa_del on assessment_qual_answers;
create policy aqa_del on assessment_qual_answers for delete using ((hrd_can('progress'::text) OR assessment_writable(assessment_id)));
drop policy if exists aqa_ins on assessment_qual_answers;
create policy aqa_ins on assessment_qual_answers for insert with check ((hrd_can('progress'::text) OR assessment_writable(assessment_id)));
drop policy if exists aqa_upd on assessment_qual_answers;
create policy aqa_upd on assessment_qual_answers for update using ((hrd_can('progress'::text) OR assessment_writable(assessment_id))) with check ((hrd_can('progress'::text) OR assessment_writable(assessment_id)));
drop policy if exists assessments_hrd_del on assessments;
create policy assessments_hrd_del on assessments for delete using (hrd_can('progress'::text));
drop policy if exists assessments_hrd_ins on assessments;
create policy assessments_hrd_ins on assessments for insert with check (hrd_can('progress'::text));
drop policy if exists assessments_hrd_upd on assessments;
create policy assessments_hrd_upd on assessments for update using (hrd_can('progress'::text)) with check (hrd_can('progress'::text));

CREATE OR REPLACE FUNCTION public.ais_guard_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a_status assessment_status;
  a_period uuid;
begin
  if auth.uid() is null or hrd_can('progress') then
    return coalesce(new, old);
  end if;
  select status, period_id into a_status, a_period from assessments
   where id = coalesce(new.assessment_id, old.assessment_id);
  if tg_op = 'DELETE' then
    -- Dari cascade hapus draf (induk sudah tiada) → izinkan; terkirim → tolak.
    if a_status = 'submitted' then
      raise exception 'Isi penilaian yang sudah terkirim tidak dapat dihapus' using errcode = '42501';
    end if;
    return old;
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
end $function$;

CREATE OR REPLACE FUNCTION public.aqa_guard_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a_status assessment_status;
  a_period uuid;
begin
  if auth.uid() is null or hrd_can('progress') then
    return coalesce(new, old);
  end if;
  select status, period_id into a_status, a_period from assessments
   where id = coalesce(new.assessment_id, old.assessment_id);
  if tg_op = 'DELETE' then
    if a_status = 'submitted' then
      raise exception 'Isi penilaian yang sudah terkirim tidak dapat dihapus' using errcode = '42501';
    end if;
    return old;
  end if;
  if not exists (select 1 from qualitative_questions q where q.id = new.question_id and q.period_id = a_period) then
    raise exception 'Pertanyaan esai tidak termasuk periode penilaian ini' using errcode = '42501';
  end if;
  if a_status = 'submitted' and length(trim(coalesce(new.answer, ''))) = 0 then
    raise exception 'Penilaian terkirim wajib menjawab semua esai' using errcode = '23514';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.assessments_guard_submit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  missing int;
begin
  if auth.uid() is null then
    return new;
  end if;
  -- Semua jalur pengguna (termasuk Paksa Selesai HRD): hanya pasangan yang dipetakan.
  if tg_op = 'INSERT' and not exists (
    select 1 from mappings m
    where m.period_id = new.period_id and m.assessor_id = new.assessor_id
      and m.target_id = new.target_id and m.is_active
  ) then
    raise exception 'Pasangan penilai → yang dinilai ini tidak punya pemetaan aktif' using errcode = '42501';
  end if;
  -- Paksa Selesai (HRD bagian Progress) sengaja boleh tanpa isi.
  if hrd_can('progress') then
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
end $function$;

CREATE OR REPLACE FUNCTION public.assessments_keep_submitted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or is_hrd() then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.status <> 'submitted' then
    raise exception 'Penilaian yang sudah terkirim tidak dapat dikembalikan ke draf' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and old.status = 'submitted' then
    raise exception 'Penilaian yang sudah terkirim tidak dapat dihapus' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $function$;

CREATE OR REPLACE FUNCTION public.assessments_guard_invalidation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or hrd_can('pemetaan') then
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
    raise exception 'Pembatalan validitas hanya dapat dilakukan HRD' using errcode = '42501';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.assessments_guard_deadline_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or hrd_can('progress') then
    return coalesce(new, old);
  end if;
  if assessment_locked_after_deadline(old.status::text, old.period_id) then
    raise exception 'Deadline sudah lewat — penilaian yang sudah terkirim tidak dapat diubah lagi' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $function$;
commit;
