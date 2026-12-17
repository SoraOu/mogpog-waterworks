-- 005_staff_directory.sql
-- The names of the logins, for the website's Activity Log and bell.
--
-- Why: activity_log and subscriber_edits keep sent_by (the login's id). The name
-- typed on the phone (reader_name) is a phone setting, so two readers sharing one
-- phone both show as the same name. The website cannot read Supabase's list of
-- logins (auth.users) by itself; this function gives an Admin the id, email and
-- display name of every login, and gives everyone else nothing.
--
-- Adds one function. Changes no table and no data; app_data is not touched.
-- Undo: 005_staff_directory_undo.sql. Check: 005_staff_directory_check.sql.
-- Run it whole, in the Supabase SQL editor. Safe to run again.

create or replace function public.staff_directory()
returns table (id uuid, email text, name text)
language sql stable security definer set search_path = '' as $$
  select u.id,
         u.email::text,
         coalesce(nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
                  nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
                  split_part(u.email::text, '@', 1)) as name
  from auth.users u
  where public.my_role() = 'admin'               -- anyone else gets no rows
  order by 3
$$;

revoke all on function public.staff_directory() from public;
revoke all on function public.staff_directory() from anon;
grant execute on function public.staff_directory() to authenticated;
