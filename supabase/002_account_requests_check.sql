-- ===========================================================================
-- Checks for 002_account_requests.sql. Run in the Supabase SQL editor AFTER it.
-- Everything runs inside a transaction that is rolled back at the end:
-- nothing is saved. The two ids are the same as in 001_readings_check.sql:
--   mxfh7liggevef = an id from wm_municipal_v1 in the test barangay (ANAPOG SIBUCAO)
--   mxfh7lig7zv89 = an id from wm_municipal_v1 in another barangay
-- Find ids: select x->>'id', x->>'brgy' from app_data, jsonb_array_elements(value::jsonb) x
--           where key = 'wm_municipal_v1' limit 20;
-- Each check prints PASS or raises an error saying what failed.
-- ===========================================================================
begin;

create temp table _before as select key, updated_at from public.app_data;

-- pretend to be a signed-in Meter Reader for 'ANAPOG SIBUCAO'
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated","app_metadata":{"role":"reader","brgys":["ANAPOG SIBUCAO"]}}', true);
set local role authenticated;

do $$
declare n int;
begin
  -- 1. own barangay: allowed; barangay, name and sender come from the server
  insert into public.account_requests (uuid, web_id, brgy, name, status, updated_at, sent_by)
  values ('11111111-1111-1111-1111-111111111111', 'mxfh7liggevef', 'FAKE', 'FAKE', 'approved',
          '2026-12-16T10:00:00Z', '99999999-9999-9999-9999-999999999999');
  select count(*) into n from public.account_requests
   where uuid = '11111111-1111-1111-1111-111111111111' and status = 'pending' and brgy <> 'FAKE'
     and name <> 'FAKE' and sent_by = '00000000-0000-0000-0000-000000000001';
  if n <> 1 then raise exception 'FAIL 1: own barangay request'; end if;
  raise notice 'PASS 1: request saved as pending; barangay, name, sender set by the server';

  -- 2. another barangay: refused
  begin
    insert into public.account_requests (uuid, web_id, brgy, name, updated_at)
    values ('22222222-2222-2222-2222-222222222222', 'mxfh7lig7zv89', 'ANAPOG SIBUCAO', 'x', now());
    raise exception 'FAIL 2: another barangay was allowed';
  exception when insufficient_privilege then raise notice 'PASS 2: another barangay refused';
  end;

  -- 3. unknown subscriber: refused
  begin
    insert into public.account_requests (uuid, web_id, brgy, name, updated_at)
    values ('33333333-3333-3333-3333-333333333333', 'no-such-id', 'x', 'x', now());
    raise exception 'FAIL 3: unknown subscriber was allowed';
  exception when sqlstate 'P0002' then raise notice 'PASS 3: unknown subscriber refused';
  end;

  -- 4. a second waiting request for the same person: refused
  begin
    insert into public.account_requests (uuid, web_id, brgy, name, updated_at)
    values ('44444444-4444-4444-4444-444444444444', 'mxfh7liggevef', 'x', 'x', now());
    raise exception 'FAIL 4: second waiting request was allowed';
  exception when unique_violation then raise notice 'PASS 4: second waiting request refused';
  end;

  -- 5. a reader cannot approve
  begin
    update public.account_requests set status = 'approved'
     where uuid = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL 5: reader approved';
  exception when insufficient_privilege then raise notice 'PASS 5: reader cannot approve';
  end;

  -- 6. delete: refused
  begin
    delete from public.account_requests where uuid = '11111111-1111-1111-1111-111111111111';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.account_requests where uuid = '11111111-1111-1111-1111-111111111111';
  if n <> 1 then raise exception 'FAIL 6: delete was allowed'; end if;
  raise notice 'PASS 6: delete refused';
end $$;

-- another reader of the same barangay cannot cancel someone else's request
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated","app_metadata":{"role":"reader","brgys":["ANAPOG SIBUCAO"]}}', true);
do $$
begin
  begin
    update public.account_requests set status = 'withdrawn'
     where uuid = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL 7: another reader cancelled the request';
  exception when insufficient_privilege then raise notice 'PASS 7: only the sender can cancel';
  end;
end $$;

-- now an Admin (no role in app_metadata = admin)
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated","app_metadata":{}}', true);
do $$
declare n int;
begin
  -- 8. Admin approves: decided_by = the Admin; the claim (status = pending) works once only
  update public.account_requests set status = 'approved', decided_by = null
   where uuid = '11111111-1111-1111-1111-111111111111' and status = 'pending';
  select count(*) into n from public.account_requests where uuid = '11111111-1111-1111-1111-111111111111'
     and status = 'approved' and decided_by = '00000000-0000-0000-0000-0000000000aa' and decided_at is not null;
  if n <> 1 then raise exception 'FAIL 8: Admin approve'; end if;
  raise notice 'PASS 8: Admin approved';

  -- 9. a decided request never changes again
  update public.account_requests set status = 'rejected'
   where uuid = '11111111-1111-1111-1111-111111111111';
  select count(*) into n from public.account_requests where uuid = '11111111-1111-1111-1111-111111111111'
     and status = 'approved';
  if n <> 1 then raise exception 'FAIL 9: decided request changed'; end if;
  raise notice 'PASS 9: decided request unchanged';
end $$;

-- the sender cannot cancel after the decision (the row stays approved)
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated","app_metadata":{"role":"reader","brgys":["ANAPOG SIBUCAO"]}}', true);
do $$
declare n int;
begin
  -- 10. after approval a new request for the same person is allowed again (only one waiting at a time)
  insert into public.account_requests (uuid, web_id, brgy, name, updated_at)
  values ('55555555-5555-5555-5555-555555555555', 'mxfh7liggevef', 'x', 'x', now());
  update public.account_requests set status = 'withdrawn'
   where uuid = '11111111-1111-1111-1111-111111111111';
  select count(*) into n from public.account_requests where uuid = '11111111-1111-1111-1111-111111111111'
     and status = 'approved';
  if n <> 1 then raise exception 'FAIL 10: sender changed a decided request'; end if;
  -- 11. the sender cancels their own waiting request
  update public.account_requests set status = 'withdrawn'
   where uuid = '55555555-5555-5555-5555-555555555555';
  select count(*) into n from public.account_requests where uuid = '55555555-5555-5555-5555-555555555555'
     and status = 'withdrawn';
  if n <> 1 then raise exception 'FAIL 11: sender cancel'; end if;
  raise notice 'PASS 10: decided request stays decided';
  raise notice 'PASS 11: sender cancelled their own waiting request';
end $$;

reset role;

-- 12. app_data untouched
do $$
begin
  if exists (select 1 from public.app_data a full join _before b using (key)
             where a.updated_at is distinct from b.updated_at) then
    raise exception 'FAIL 12: app_data changed';
  end if;
  raise notice 'PASS 12: app_data untouched';
end $$;

rollback;
