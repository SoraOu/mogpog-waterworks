-- ===========================================================================
-- Undo 001_readings.sql. Removes ONLY what it added; app_data is not touched.
-- WARNING: deletes every reading the phones have sent. Export the readings
-- table first (Table Editor > readings > Export) if any are still needed.
-- ===========================================================================
drop policy if exists "read own barangays"   on public.readings;
drop policy if exists "insert own barangays" on public.readings;
drop policy if exists "update own barangays" on public.readings;
drop trigger if exists readings_guard on public.readings;
drop table if exists public.readings;
drop function if exists public.readings_guard();
drop function if exists public.my_brgy_ok(text);
drop function if exists public.my_role();
drop function if exists public.brgy_key(text);
