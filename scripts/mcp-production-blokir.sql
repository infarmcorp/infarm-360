-- ============================================================================
-- Koneksi Claude — UJI COBA TERBATAS lewat blokir (pemilik 2026-12-30). MENGUBAH DATA (tabel mcp_access saja).
-- Jalankan di SQL Editor production SETELAH migrasi 0068 + 0076 dan SEBELUM MCP_ENABLED dinyalakan di Vercel:
-- semua pegawai aktif internal diblokir KECUALI kode pegawai di `peserta`. Tidak menyentuh data lain.
--
-- 1. Ganti 'GANTI-KODE' dengan kode pegawai peserta (boleh lebih dari satu: ('FT2026-041'), ('FT2026-027')).
-- 2. Jalankan seluruh berkas. Bila tak satu pun kode peserta cocok dengan pegawai aktif, berhenti tanpa mengubah apa pun.
-- Membuka peserta berikutnya: Manajemen Akses → Koneksi Claude → pilih orangnya → Buka blokir.
-- Pegawai yang ditambahkan SETELAH ini tidak otomatis diblokir — blokir dari halaman yang sama bila perlu.
-- ============================================================================

do $$
declare
  peserta text[] := array['GANTI-KODE'];
  cocok int;
  diblokir int;
begin
  select count(*) into cocok from employees
  where is_active and not is_external and upper(emp_code) = any (select upper(x) from unnest(peserta) x);
  if cocok = 0 then
    raise exception 'Tidak ada kode peserta yang cocok dengan pegawai aktif. Ganti GANTI-KODE dulu. Tidak ada yang diubah.';
  end if;

  insert into mcp_access (employee_id, blocked_at, can_write)
  select e.id, now(), false from employees e
  where e.is_active and not e.is_external and upper(e.emp_code) <> all (select upper(x) from unnest(peserta) x)
  on conflict (employee_id) do update set blocked_at = coalesce(mcp_access.blocked_at, excluded.blocked_at), can_write = false;
  get diagnostics diblokir = row_count;

  -- Peserta dipastikan tidak terblokir.
  update mcp_access set blocked_at = null, blocked_by = null
  where employee_id in (select id from employees where upper(emp_code) = any (select upper(x) from unnest(peserta) x));

  raise notice 'Peserta: % orang. Diblokir: % pegawai.', cocok, diblokir;
end $$;

-- Periksa hasilnya: hanya peserta yang "boleh".
select e.emp_code, e.name, e.dept,
       case when a.blocked_at is null then 'boleh' else 'diblokir' end as koneksi_claude
from employees e left join mcp_access a on a.employee_id = e.id
where e.is_active and not e.is_external
order by (a.blocked_at is null) desc, e.name;
