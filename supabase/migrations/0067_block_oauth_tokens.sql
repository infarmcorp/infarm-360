-- ============================================================================
-- 0067 — Token OAuth (koneksi Claude/MCP) tak boleh membuka database langsung
--
-- Token yang diterbitkan OAuth Server Supabase untuk aplikasi luar (Claude) adalah JWT pengguna biasa: tanpa
-- pagar ini, pemegang token bisa membaca/menulis semua yang diizinkan RLS untuk pengguna itu lewat REST API —
-- untuk HRD termasuk komentar 360° beserta penilainya. Data hanya boleh keluar lewat alat MCP di server.
--
-- Pembeda: token OAuth memuat klaim `client_id`; sesi login aplikasi tidak. Kebijakan RESTRICTIVE di-AND-kan
-- dengan kebijakan lain, jadi sesi biasa tak berubah. service_role melewati RLS → server tak terpengaruh.
--
-- TABEL BARU wajib ikut: jalankan ulang file ini (idempoten) setelah membuat tabel.
-- Terapkan ke STAGING dulu (TEKNIS.md §1). Aman dijalankan sebelum OAuth Server dinyalakan.
-- ============================================================================

do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('alter table public.%I enable row level security', t.relname);
    execute format('drop policy if exists no_oauth_token on public.%I', t.relname);
    execute format(
      'create policy no_oauth_token on public.%I as restrictive for all to public
         using ((select auth.jwt() ->> ''client_id'') is null)
         with check ((select auth.jwt() ->> ''client_id'') is null)', t.relname);
  end loop;
end $$;
