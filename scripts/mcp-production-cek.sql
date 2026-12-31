-- ============================================================================
-- Koneksi Claude di PRODUCTION — pemeriksaan database (hanya membaca). Jalankan di SQL Editor.
--   Bagian A: SEBELUM 0067 — tabel yang aturan aksesnya (RLS) MATI. 0067 menyalakan RLS di SEMUA tabel publik;
--             tabel di daftar ini akan tertutup untuk login biasa bila tak punya kebijakan. Daftar kosong = aman.
--   Bagian B: SESUDAH 0067–0072 + 0076 + 0077 — tabel tanpa pagar token Claude, dan tabel/kolom Koneksi Claude.
--             Semua baris harus 'OK'.
-- ============================================================================

-- A. Tabel publik dengan RLS mati (harus kosong sebelum menjalankan 0067)
select c.relname as tabel_rls_mati
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
order by 1;

-- A2. Tabel yang RLS-nya menyala TANPA kebijakan apa pun (hanya bisa dibaca server; informasi)
select c.relname as tabel_tanpa_kebijakan
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
order by 1;

-- B. Sesudah migrasi
select 'pagar token di semua tabel' as cek,
       case when count(*) = 0 then 'OK' else 'KURANG: ' || string_agg(c.relname, ', ') end as hasil
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
                  and p.policyname = 'no_oauth_token' and p.permissive = 'RESTRICTIVE')
union all
select 'tabel ' || t, case when to_regclass('public.' || t) is not null then 'OK' else 'BELUM ADA' end
from unnest(array['mcp_access', 'mcp_usage', 'mcp_settings', 'summary_proposals', 'plan_proposals', 'summary_rules']) t
union all
select 'kolom mcp_access.' || col,
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mcp_access' and column_name = col)
            then 'OK' else 'BELUM ADA' end
from unnest(array['can_write', 'blocked_at', 'blocked_by']) col
union all
select 'kolom mcp_usage.subject_id',
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mcp_usage' and column_name = 'subject_id')
            then 'OK' else 'BELUM ADA' end;
