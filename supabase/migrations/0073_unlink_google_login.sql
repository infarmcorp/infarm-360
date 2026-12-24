-- ============================================================================
-- 0073 — Login Google: lepas sambungan akun Google lama saat HRD mengganti email pegawai (2026-12-24)
--
-- Supabase mengenali login Google dari ID akun Google-nya, BUKAN dari email. Tanpa ini Gmail lama tetap bisa membuka
-- akun pegawai setelah emailnya diganti. Fungsi ini menghapus sambungan Google + semua sesi login pegawai itu.
-- Login sandi, data pegawai, dan penilaian tidak tersentuh. Hanya service_role (Server Action updateEmployee).
-- Idempoten. Hanya menambah satu fungsi. Terapkan ke STAGING dulu (TEKNIS.md §1), sebelum login Google dinyalakan.
-- ============================================================================

create or replace function public.unlink_google_login(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from auth.identities where user_id = p_user and provider = 'google';
  get diagnostics n = row_count;
  if n > 0 then
    delete from auth.sessions where user_id = p_user;
  end if;
  return n;
end;
$$;

revoke all on function public.unlink_google_login(uuid) from public, anon, authenticated;
grant execute on function public.unlink_google_login(uuid) to service_role;
