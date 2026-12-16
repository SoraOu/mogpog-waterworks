-- Undo 003_account_requests_live.sql: the bell goes back to checking once a minute.
alter publication supabase_realtime drop table public.account_requests;
