-- ===========================================================================
-- Checks for 001_readings.sql. Run in the Supabase SQL editor AFTER it.
-- Everything runs inside a transaction that is rolled back at the end:
-- nothing is saved. Replace the two ids below first:
--   mxfh7liggevef   = an id from wm_municipal_v1 in the test barangay
--   mxfh7lig7zv89 = an id from wm_municipal_v1 in another barangay
-- Find ids: select x->>'id', x->>'brgy' from app_data, jsonb_array_elements(value::jsonb) x
--           where key = 'wm_municipal_v1' limit 20;
-- Each check prints PASS or raises an error saying what failed.
-- ===========================================================================
begin;

-- app_data before (compare at the end)
create temp table _before as select key, updated_at from public.app_data;

-- pretend to be a signed-in Meter Reader for 'ANAPOG SIBUCAO'
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated","app_metadata":{"role":"reader","brgys":["ANAPOG SIBUCAO"]}}', true);
set local role authenticated;

do $$
declare n int;
begin
  -- 1. own barangay: allowed; fake sent_by is replaced
  insert into public.readings (uuid, web_id, brgy, month, present_reading, updated_at, sent_by)
  values ('11111111-1111-1111-1111-111111111111', 'mxfh7liggevef', 'ANYTHING', '2026-12', 100, '2026-12-16T10:00:00Z',
          '99999999-9999-9999-9999-999999999999');
  select count(*) into n from public.readings
   where uuid = '11111111-1111-1111-1111-111111111111' and sent_by = '00000000-0000-0000-0000-000000000001';
  if n <> 1 then raise exception 'FAIL 1: own barangay insert or sent_by'; end if;
  raise notice 'PASS 1: own barangay insert, sent_by set by the server';

  -- 2. another barangay: refused even when the phone claims its own barangay
  begin
    insert into public.readings (uuid, web_id, brgy, month, present_reading, updated_at)
    values ('22222222-2222-2222-2222-222222222222', 'mxfh7lig7zv89', 'ANAPOG SIBUCAO', '2026-12', 100, now());
    raise exception 'FAIL 2: another barangay was allowed';
  exception when insufficient_privilege then raise notice 'PASS 2: another barangay refused';
  end;

  -- 3. unknown subscriber: refused
  begin
    insert into public.readings (uuid, web_id, brgy, month, present_reading, updated_at)
    values ('33333333-3333-3333-3333-333333333333', 'no-such-id', 'Test Brgy', '2026-12', 100, now());
    raise exception 'FAIL 3: unknown subscriber was allowed';
  exception when sqlstate 'P0002' then raise notice 'PASS 3: unknown subscriber refused';
  end;

  -- 4. older update does not overwrite
  update public.readings set present_reading = 50, updated_at = '2026-12-16T09:00:00Z'
   where uuid = '11111111-1111-1111-1111-111111111111';
  select count(*) into n from public.readings where uuid = '11111111-1111-1111-1111-111111111111' and present_reading = 100;
  if n <> 1 then raise exception 'FAIL 4: older update overwrote the reading'; end if;
  raise notice 'PASS 4: older update ignored';

  -- 5. accept: only the mark changes, accepted_by = signed-in account
  update public.readings set accepted_at = now(), accepted_by = '99999999-9999-9999-9999-999999999999'
   where uuid = '11111111-1111-1111-1111-111111111111';
  select count(*) into n from public.readings where uuid = '11111111-1111-1111-1111-111111111111'
     and accepted_by = '00000000-0000-0000-0000-000000000001' and present_reading = 100;
  if n <> 1 then raise exception 'FAIL 5: accept'; end if;
  raise notice 'PASS 5: accept';

  -- 6. newer change from the phone: saved, and shown to the office again
  update public.readings set present_reading = 120, updated_at = '2026-12-16T11:00:00Z'
   where uuid = '11111111-1111-1111-1111-111111111111';
  select count(*) into n from public.readings where uuid = '11111111-1111-1111-1111-111111111111'
     and present_reading = 120 and accepted_at is null;
  if n <> 1 then raise exception 'FAIL 6: newer change'; end if;
  raise notice 'PASS 6: newer change saved, accept mark cleared';

  -- 7. delete: refused (0 rows or permission error)
  begin
    delete from public.readings where uuid = '11111111-1111-1111-1111-111111111111';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.readings where uuid = '11111111-1111-1111-1111-111111111111';
  if n <> 1 then raise exception 'FAIL 7: delete was allowed'; end if;
  raise notice 'PASS 7: delete refused';
end $$;

reset role;

-- 8. app_data untouched
do $$
begin
  if exists (select 1 from public.app_data a full join _before b using (key)
             where a.updated_at is distinct from b.updated_at) then
    raise exception 'FAIL 8: app_data changed';
  end if;
  raise notice 'PASS 8: app_data untouched';
end $$;

rollback;
