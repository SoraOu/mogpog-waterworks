-- ===========================================================================
-- Undo 002_account_requests.sql. Removes ONLY what it added; app_data and the
-- readings table are not touched.
-- WARNING: deletes the history of delete requests. Export the
-- account_requests table first (Table Editor > Export) if it is still needed.
-- ===========================================================================
drop policy if exists "read own barangays"   on public.account_requests;
drop policy if exists "insert own barangays" on public.account_requests;
drop policy if exists "update own barangays" on public.account_requests;
drop trigger if exists account_requests_guard on public.account_requests;
drop table if exists public.account_requests;
drop function if exists public.account_requests_guard();
