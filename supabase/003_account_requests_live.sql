-- ===========================================================================
-- 003_account_requests_live.sql - let the website's bell hear new delete
-- requests at once (Supabase Realtime), instead of checking once a minute.
-- Needs 002_account_requests.sql first. Only adds the table to the live feed;
-- Row Level Security still applies (an Admin hears all, a reader only their barangays).
-- Undo: 003_account_requests_live_undo.sql
-- ===========================================================================
alter publication supabase_realtime add table public.account_requests;
