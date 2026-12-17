-- ===========================================================================
-- Checks for 004_activity_log.sql. Run in the Supabase SQL editor AFTER it.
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

-- ---------------------------------------------------------------------------
-- subscriber_edits
-- ---------------------------------------------------------------------------
do $$
declare n int;
begin
  -- 1. own barangay: allowed; barangay, name, sender, status set by the server
  insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at, sent_by, status)
  values ('a1111111-1111-1111-1111-111111111111', 'mxfh7liggevef', 'FAKE', 'FAKE',
          '{"line": {"from": "Operational", "to": "Disconnected"}}', '2026-12-17T10:00:00Z',
          '99999999-9999-9999-9999-999999999999', 'applied');
  select count(*) into n from public.subscriber_edits
   where uuid = 'a1111111-1111-1111-1111-111111111111' and status = 'pending' and brgy <> 'FAKE'
     and name <> 'FAKE' and sent_by = '00000000-0000-0000-0000-000000000001' and received_at is not null;
  if n <> 1 then raise exception 'FAIL 1: own barangay edit'; end if;
  raise notice 'PASS 1: edit saved as pending; barangay, name, sender set by the server';

  -- 2. another barangay: refused
  begin
    insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
    values ('a2222222-2222-2222-2222-222222222222', 'mxfh7lig7zv89', 'ANAPOG SIBUCAO', 'x',
            '{"line": {"to": "Disconnected"}}', now());
    raise exception 'FAIL 2: another barangay was allowed';
  exception when insufficient_privilege then raise notice 'PASS 2: another barangay refused';
  end;

  -- 3. unknown subscriber: refused
  begin
    insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
    values ('a3333333-3333-3333-3333-333333333333', 'no-such-id', 'x', 'x', '{"line": {"to": "x"}}', now());
    raise exception 'FAIL 3: unknown subscriber was allowed';
  exception when sqlstate 'P0002' then raise notice 'PASS 3: unknown subscriber refused';
  end;

  -- 4. a field that may not be edited (type, barangay): refused
  begin
    insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
    values ('a4444444-4444-4444-4444-444444444444', 'mxfh7liggevef', 'x', 'x', '{"brgy": {"to": "OTHER"}}', now());
    raise exception 'FAIL 4: field brgy was allowed';
  exception when sqlstate '22023' then raise notice 'PASS 4: other fields refused';
  end;

  -- 5. empty change, empty name, opening reading that is not a number: refused
  begin
    insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
    values ('a5555555-5555-5555-5555-555555555555', 'mxfh7liggevef', 'x', 'x', '{}', now());
    raise exception 'FAIL 5a: empty edit was allowed';
  exception when sqlstate '22023' then null;
  end;
  begin
    insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
    values ('a5555555-5555-5555-5555-555555555556', 'mxfh7liggevef', 'x', 'x', '{"name": {"to": "  "}}', now());
    raise exception 'FAIL 5b: empty name was allowed';
  exception when sqlstate '22023' then null;
  end;
  begin
    insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
    values ('a5555555-5555-5555-5555-555555555557', 'mxfh7liggevef', 'x', 'x', '{"opening": {"to": "abc"}}', now());
    raise exception 'FAIL 5c: opening reading as text was allowed';
  exception when sqlstate '22023' then null;
  end;
  raise notice 'PASS 5: empty edit, empty name and text opening reading refused';

  -- 6. a resend of the same edit is ignored (what the phone sends: on conflict do nothing)
  insert into public.subscriber_edits (uuid, web_id, brgy, name, changes, occurred_at)
  values ('a1111111-1111-1111-1111-111111111111', 'mxfh7liggevef', 'x', 'x', '{"line": {"to": "Disconnected"}}', now())
  on conflict (uuid) do nothing;
  select count(*) into n from public.subscriber_edits where web_id = 'mxfh7liggevef';
  if n <> 1 then raise exception 'FAIL 6: resend made a second row'; end if;
  raise notice 'PASS 6: resend ignored';

  -- 7. a reader cannot mark an edit applied (no update rule: 0 rows change)
  update public.subscriber_edits set status = 'applied' where uuid = 'a1111111-1111-1111-1111-111111111111';
  select count(*) into n from public.subscriber_edits
   where uuid = 'a1111111-1111-1111-1111-111111111111' and status = 'pending';
  if n <> 1 then raise exception 'FAIL 7: reader changed the status'; end if;
  raise notice 'PASS 7: reader cannot change an edit';

  -- 8. delete: refused
  begin
    delete from public.subscriber_edits where uuid = 'a1111111-1111-1111-1111-111111111111';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.subscriber_edits where uuid = 'a1111111-1111-1111-1111-111111111111';
  if n <> 1 then raise exception 'FAIL 8: delete was allowed'; end if;
  raise notice 'PASS 8: delete refused';
end $$;

-- ---------------------------------------------------------------------------
-- activity_log, as the same reader
-- ---------------------------------------------------------------------------
do $$
declare n int;
begin
  -- 9. own row: sender, received time and barangay set by the server
  insert into public.activity_log (uuid, occurred_at, action, web_id, brgy, subscriber_name, details, sent_by, received_at)
  values ('b1111111-1111-1111-1111-111111111111', '2026-12-17T10:00:00Z', 'reading.save', 'mxfh7liggevef',
          'FAKE', 'FAKE', '{"present": 2125}', '99999999-9999-9999-9999-999999999999', '2000-01-01T00:00:00Z');
  select count(*) into n from public.activity_log
   where uuid = 'b1111111-1111-1111-1111-111111111111' and sent_by = '00000000-0000-0000-0000-000000000001'
     and brgy <> 'FAKE' and subscriber_name <> 'FAKE' and received_at > '2026-01-01';
  if n <> 1 then raise exception 'FAIL 9: own log row'; end if;
  raise notice 'PASS 9: log row saved; sender, received time, barangay set by the server';

  -- 10. a row with no subscriber (e.g. sync.ok): allowed
  insert into public.activity_log (uuid, occurred_at, action, details)
  values ('b2222222-2222-2222-2222-222222222222', now(), 'sync.ok', '{"sent": 3}');
  raise notice 'PASS 10: row with no subscriber saved';

  -- 11. about a subscriber of another barangay: refused
  begin
    insert into public.activity_log (uuid, occurred_at, action, web_id)
    values ('b3333333-3333-3333-3333-333333333333', now(), 'reading.save', 'mxfh7lig7zv89');
    raise exception 'FAIL 11: another barangay was allowed';
  exception when insufficient_privilege then raise notice 'PASS 11: another barangay refused';
  end;

  -- 12. a bad action name: refused
  begin
    insert into public.activity_log (uuid, occurred_at, action)
    values ('b4444444-4444-4444-4444-444444444444', now(), 'Drop Table');
    raise exception 'FAIL 12: bad action name was allowed';
  exception when check_violation then raise notice 'PASS 12: bad action name refused';
  end;

  -- 13. update and delete: refused (row unchanged)
  begin
    update public.activity_log set action = 'sync.fail' where uuid = 'b2222222-2222-2222-2222-222222222222';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.activity_log where uuid = 'b2222222-2222-2222-2222-222222222222';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.activity_log
   where uuid = 'b2222222-2222-2222-2222-222222222222' and action = 'sync.ok';
  if n <> 1 then raise exception 'FAIL 13: log row changed or deleted'; end if;
  raise notice 'PASS 13: log rows cannot be changed or deleted';
end $$;

-- another reader of the same barangay: cannot read the first reader's log rows
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated","app_metadata":{"role":"reader","brgys":["ANAPOG SIBUCAO"]}}', true);
do $$
declare n int;
begin
  select count(*) into n from public.activity_log
   where uuid in ('b1111111-1111-1111-1111-111111111111', 'b2222222-2222-2222-2222-222222222222');
  if n <> 0 then raise exception 'FAIL 14: a reader read another reader''s log'; end if;
  raise notice 'PASS 14: a reader sees only their own log rows';
end $$;

-- now an Admin (no role in app_metadata = admin)
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated","app_metadata":{}}', true);
do $$
declare n int;
begin
  -- 15. the Admin reads every reader's log rows
  select count(*) into n from public.activity_log
   where uuid in ('b1111111-1111-1111-1111-111111111111', 'b2222222-2222-2222-2222-222222222222');
  if n <> 2 then raise exception 'FAIL 15: Admin cannot read all log rows'; end if;
  raise notice 'PASS 15: Admin reads all log rows';

  -- 16. the website applies an edit: applied_by = the Admin; only the fields it may set change
  update public.subscriber_edits
     set status = 'applied', note = 'the website had "Operational"', changes = '{}', applied_by = null
   where uuid = 'a1111111-1111-1111-1111-111111111111' and status = 'pending';
  select count(*) into n from public.subscriber_edits
   where uuid = 'a1111111-1111-1111-1111-111111111111' and status = 'applied' and changes <> '{}'
     and applied_by = '00000000-0000-0000-0000-0000000000aa' and applied_at is not null;
  if n <> 1 then raise exception 'FAIL 16: Admin apply'; end if;
  raise notice 'PASS 16: website applied the edit';

  -- 17. applied cannot go back to pending or to skipped; it can only be undone
  update public.subscriber_edits set status = 'skipped' where uuid = 'a1111111-1111-1111-1111-111111111111';
  select count(*) into n from public.subscriber_edits
   where uuid = 'a1111111-1111-1111-1111-111111111111' and status = 'applied';
  if n <> 1 then raise exception 'FAIL 17a: applied edit changed to skipped'; end if;
  update public.subscriber_edits set status = 'undone' where uuid = 'a1111111-1111-1111-1111-111111111111';
  select count(*) into n from public.subscriber_edits
   where uuid = 'a1111111-1111-1111-1111-111111111111' and status = 'undone';
  if n <> 1 then raise exception 'FAIL 17b: Admin undo'; end if;
  raise notice 'PASS 17: an applied edit can only be undone';
end $$;

reset role;

-- 18. app_data untouched
do $$
begin
  if exists (select 1 from public.app_data a full join _before b using (key)
             where a.updated_at is distinct from b.updated_at) then
    raise exception 'FAIL 18: app_data changed';
  end if;
  raise notice 'PASS 18: app_data untouched';
end $$;

rollback;
