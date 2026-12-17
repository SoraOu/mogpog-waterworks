-- ===========================================================================
-- Undo 004_activity_log.sql. Removes ONLY what it added; app_data, readings
-- and account_requests are not touched.
-- WARNING: deletes the history of phone edits and the whole activity log.
-- Export the subscriber_edits and activity_log tables first
-- (Table Editor > Export) if they are still needed.
-- Edits already applied by the website stay in the website's lists.
-- ===========================================================================
alter publication supabase_realtime drop table public.subscriber_edits;

drop policy if exists "read own barangays"   on public.subscriber_edits;
drop policy if exists "insert own barangays" on public.subscriber_edits;
drop policy if exists "admin updates"        on public.subscriber_edits;
drop trigger if exists subscriber_edits_guard on public.subscriber_edits;
drop table if exists public.subscriber_edits;
drop function if exists public.subscriber_edits_guard();

drop policy if exists "admin reads all, reader own" on public.activity_log;
drop policy if exists "insert own rows"             on public.activity_log;
drop trigger if exists activity_log_guard on public.activity_log;
drop table if exists public.activity_log;
drop function if exists public.activity_log_guard();
