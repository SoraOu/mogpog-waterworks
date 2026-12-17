-- Check 005_staff_directory.sql. Every row should say ok = true.
-- (In the SQL editor nobody is signed in, so the function itself returns no rows
-- here; that is expected. Signed in as an Admin on the website it lists the logins.)
select 'function exists' as check, count(*) = 1 as ok
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'staff_directory'
union all
select 'runs with its owner''s rights (can read auth.users)', bool_and(p.prosecdef)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'staff_directory'
union all
select 'visitors who are not signed in cannot call it', not has_function_privilege('anon', 'public.staff_directory()', 'execute')
union all
select 'signed-in staff can call it', has_function_privilege('authenticated', 'public.staff_directory()', 'execute')
union all
select 'gives nothing when not an Admin', (select count(*) from public.staff_directory()) = 0;
