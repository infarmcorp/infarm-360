-- ============================================================================
-- 0080 — Simpan utuh: ringkasan laporan digabung per isian, susunan tim diganti dalam satu transaksi (audit 2027-01-02)
--
--  1) final_report_merge_content  — gabungkan HANYA isian yang berubah ke final_reports.content. Tiap isian membawa
--     nilai lama yang terakhir dilihat penulisnya (base): bila isi di database sudah lain, isian itu TIDAK ditimpa dan
--     isi terbarunya dikembalikan. Bagian content lain tak tersentuh. Laporan Final tak berubah.
--  2) employee_set_boss           — ganti atasan (+ lepas dari tim koordinator bila diminta).
--  3) coordinator_set_team        — ganti seluruh anggota tim seorang koordinator.
--  4) coordinator_revoke          — cabut peran koordinator sekaligus kosongkan timnya.
--  Gagal di langkah mana pun = semuanya batal, susunan lama utuh.
--
-- SECURITY INVOKER: hak tulis tetap ditentukan RLS pemanggil (tak ada izin baru). Penghapusan yang ditolak RLS
-- secara diam-diam (0 baris) dianggap GAGAL, bukan berhasil.
--
-- Aditif & idempoten (create or replace). Kode lama tak memanggilnya → terapkan SEBELUM rilis kode; kode baru punya
-- cadangan cara lama (rpcMissing). Terapkan ke STAGING dulu (TEKNIS.md §1).
-- ============================================================================

-- p_changes: {"aspectSummaries": {"<kunci>": {"base": "...", "value": "..."}}, "qualSummaries": {...}, "pdfNotes": {...}}
-- p_create : boleh membuat baris draf bila laporan belum ada (Skor Akhir awal = p_final_score).
-- Hasil    : {"locked": bool, "saved": <jumlah isian berubah>, "conflicts": {"<kelompok>": {"<kunci>": "<isi terbaru>"}}}
create or replace function final_report_merge_content(
  p_employee uuid, p_period uuid, p_changes jsonb, p_create boolean, p_final_score numeric
) returns jsonb
  language plpgsql security invoker set search_path = public as $$
declare
  v_id        uuid;
  v_status    text;
  v_content   jsonb;
  v_group     text;
  v_items     jsonb;
  v_cur       jsonb;
  v_key       text;
  v_change    jsonb;
  v_now       text;
  v_base      text;
  v_new       text;
  v_saved     integer := 0;
  v_conflicts jsonb := '{}';
begin
  if p_create then
    -- Dua penyimpan pertama bersamaan: yang kedua menunggu, lalu menggabung ke baris yang sama.
    insert into final_reports (employee_id, period_id, final_score, status, content)
    values (p_employee, p_period, p_final_score, 'draft', '{}')
    on conflict (employee_id, period_id) do nothing;
  end if;

  select id, status::text, content into v_id, v_status, v_content
    from final_reports where employee_id = p_employee and period_id = p_period for update;
  if not found then
    raise exception 'akses ditolak atau laporan tidak ditemukan' using errcode = '42501';
  end if;
  if v_status = 'finalized' then
    return jsonb_build_object('locked', true, 'saved', 0, 'conflicts', v_conflicts);
  end if;
  v_content := coalesce(v_content, '{}');

  for v_group, v_items in select key, value from jsonb_each(p_changes) loop
    if v_group not in ('aspectSummaries', 'qualSummaries', 'pdfNotes') then
      raise exception 'Bagian laporan tidak dikenal' using errcode = '22023';
    end if;
    v_cur := case when jsonb_typeof(v_content -> v_group) = 'object' then v_content -> v_group else '{}' end;
    for v_key, v_change in select key, value from jsonb_each(v_items) loop
      v_now  := btrim(replace(coalesce(v_cur ->> v_key, ''), chr(13), ''), E' \t\n');
      v_base := btrim(replace(coalesce(v_change ->> 'base', ''), chr(13), ''), E' \t\n');
      v_new  := btrim(replace(coalesce(v_change ->> 'value', ''), chr(13), ''), E' \t\n');
      if v_new = v_now then
        continue; -- sudah sama (mis. dua orang menulis hal yang sama, atau simpanan yang diulang)
      end if;
      if v_now <> v_base then
        v_conflicts := v_conflicts
          || jsonb_build_object(v_group, coalesce(v_conflicts -> v_group, '{}') || jsonb_build_object(v_key, v_now));
        continue;
      end if;
      v_cur := case when v_new = '' then v_cur - v_key else v_cur || jsonb_build_object(v_key, v_new) end;
      v_saved := v_saved + 1;
    end loop;
    v_content := v_content || jsonb_build_object(v_group, v_cur);
  end loop;

  if v_saved > 0 then
    update final_reports set content = v_content where id = v_id;
    if not found then
      raise exception 'akses ditolak atau laporan tidak ditemukan' using errcode = '42501';
    end if;
  end if;
  return jsonb_build_object('locked', false, 'saved', v_saved, 'conflicts', v_conflicts);
end $$;

create or replace function employee_set_boss(p_employee uuid, p_boss uuid, p_leave_coordinator boolean) returns void
  language plpgsql security invoker set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('team_links'));
  if p_leave_coordinator then
    delete from coordinator_team_members where employee_id = p_employee;
    if exists (select 1 from coordinator_team_members where employee_id = p_employee) then
      raise exception 'pegawai ini masih di tim koordinator dan hanya HRD berakses penuh yang dapat melepasnya' using errcode = '42501';
    end if;
  end if;
  delete from spv_team_members where employee_id = p_employee and spv_id is distinct from p_boss;
  if exists (select 1 from spv_team_members where employee_id = p_employee and spv_id is distinct from p_boss) then
    raise exception 'akses ditolak' using errcode = '42501';
  end if;
  if p_boss is not null and not exists (select 1 from spv_team_members where employee_id = p_employee and spv_id = p_boss) then
    insert into spv_team_members (spv_id, employee_id) values (p_boss, p_employee);
  end if;
end $$;

create or replace function coordinator_set_team(p_coordinator uuid, p_members uuid[]) returns integer
  language plpgsql security invoker set search_path = public as $$
declare
  v_members uuid[] := array(select distinct m from unnest(coalesce(p_members, '{}')) m where m is not null and m <> p_coordinator);
  v_count   integer;
begin
  perform pg_advisory_xact_lock(hashtext('team_links'));
  if not exists (select 1 from employees where id = p_coordinator and is_coordinator) then
    raise exception 'pegawai ini bukan Koordinator' using errcode = '42501';
  end if;
  -- Diperiksa lagi di dalam kunci: dua HRD bisa menyimpan dua tim pada saat yang sama.
  if exists (select 1 from coordinator_team_members where employee_id = any(v_members) and coordinator_id <> p_coordinator) then
    raise exception 'sebagian pegawai baru saja dimasukkan ke tim koordinator lain' using errcode = '23505';
  end if;
  delete from coordinator_team_members where coordinator_id = p_coordinator and employee_id <> all(v_members);
  insert into coordinator_team_members (coordinator_id, employee_id)
    select p_coordinator, m from unnest(v_members) m
     where not exists (select 1 from coordinator_team_members c where c.coordinator_id = p_coordinator and c.employee_id = m);
  select count(*) into v_count from coordinator_team_members where coordinator_id = p_coordinator;
  if v_count <> cardinality(v_members) then
    raise exception 'akses ditolak' using errcode = '42501';
  end if;
  return v_count;
end $$;

create or replace function coordinator_revoke(p_coordinator uuid) returns void
  language plpgsql security invoker set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('team_links'));
  update employees set is_coordinator = false where id = p_coordinator;
  if not found then
    raise exception 'akses ditolak atau pegawai tidak ditemukan' using errcode = '42501';
  end if;
  delete from coordinator_team_members where coordinator_id = p_coordinator;
  if exists (select 1 from coordinator_team_members where coordinator_id = p_coordinator) then
    raise exception 'akses ditolak' using errcode = '42501';
  end if;
end $$;

revoke all on function final_report_merge_content(uuid, uuid, jsonb, boolean, numeric) from public, anon;
revoke all on function employee_set_boss(uuid, uuid, boolean) from public, anon;
revoke all on function coordinator_set_team(uuid, uuid[]) from public, anon;
revoke all on function coordinator_revoke(uuid) from public, anon;
grant execute on function final_report_merge_content(uuid, uuid, jsonb, boolean, numeric) to authenticated, service_role;
grant execute on function employee_set_boss(uuid, uuid, boolean) to authenticated, service_role;
grant execute on function coordinator_set_team(uuid, uuid[]) to authenticated, service_role;
grant execute on function coordinator_revoke(uuid) to authenticated, service_role;
