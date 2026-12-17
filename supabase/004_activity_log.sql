-- ===========================================================================
-- 004_activity_log.sql - account detail edits from the phone, and the activity log.
--
-- 1. subscriber_edits: a reader edits a subscriber's details on the phone
--    (name, line status, meter status, remarks, opening reading). The phone
--    sends the edit here. No Admin approval: an Admin's browser applies it to
--    the website's lists AUTOMATICALLY (same way as phone readings, js/card.js),
--    and the bell shows it. The website marks each edit applied or skipped.
--    Why not change app_data here: app_data keeps each list as ONE row and an
--    office computer re-uploads its whole copy, which would silently undo an
--    edit written by the database (NEXT-STEPS-DATABASE.md).
-- 2. activity_log: every action on the phone (and the website's own apply /
--    undo), with the time it happened (occurred_at, the phone's clock) and the
--    time it arrived (received_at, the server's clock). Rows are never changed
--    or deleted. An Admin reads all rows; a reader reads only their own.
--
-- ONLY ADDS things. It never changes app_data (its structure, rows or rules):
-- the triggers below only READ app_data to find the subscriber.
-- Needs 001_readings.sql first (it uses brgy_key, my_role, my_brgy_ok).
-- Undo: run 004_activity_log_undo.sql. Checks: 004_activity_log_check.sql.
--
-- BEFORE RUNNING: website "Full Backup" + export app_data (Table Editor > app_data > Export).
-- Run it whole, in the Supabase SQL editor. To run it a second time, run the undo first.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. subscriber_edits
-- ---------------------------------------------------------------------------
create table if not exists public.subscriber_edits (
  uuid         uuid primary key,                -- made by the phone (a resend is ignored)
  web_id       text not null,                   -- subscriber id in wm_municipal_v1
  brgy         text not null,                   -- set by the trigger from wm_municipal_v1
  name         text not null,                   -- set by the trigger: the name when the edit arrived
  changes      jsonb not null,                  -- {"line": {"from": "Operational", "to": "Disconnected"}, ...}
                                                --   fields: name, line, meter, remarks, opening
  occurred_at  timestamptz not null,            -- the phone's time of the edit
  reader_name  text,                            -- the reader's name typed on the phone (for the bell)
  device_id    text,                            -- a random id made once per phone install
  sent_by      uuid,                            -- set by the trigger: the signed-in account
  received_at  timestamptz,                     -- set by the trigger
  status       text not null default 'pending'
               check (status in ('pending', 'applied', 'skipped', 'undone')),
  applied_at   timestamptz,                     -- set by the trigger when the website applies / skips / undoes
  applied_by   uuid,                            -- set by the trigger
  note         text                             -- from the website, e.g. 'the website had "Operational"'
);
create index if not exists subscriber_edits_status on public.subscriber_edits (status);
create index if not exists subscriber_edits_web_id on public.subscriber_edits (web_id, occurred_at);

alter table public.subscriber_edits enable row level security;

-- The guard: the phone cannot choose the barangay, the name, the sender, the
-- received time or the status; only the allowed fields may be changed; only an
-- Admin's browser may mark an edit applied, skipped or undone.
create or replace function public.subscriber_edits_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  sub jsonb;
  k   text;
  v   jsonb;
begin
  if tg_op = 'INSERT' then
    if jsonb_typeof(new.changes) is distinct from 'object' or new.changes = '{}'::jsonb then
      raise exception 'An edit must change at least one field' using errcode = '22023';
    end if;
    if octet_length(new.changes::text) > 4000 then
      raise exception 'This edit is too large' using errcode = '22023';
    end if;
    for k, v in select * from jsonb_each(new.changes) loop
      if k not in ('name', 'line', 'meter', 'remarks', 'opening') then
        raise exception 'The field "%" cannot be edited from the phone', k using errcode = '22023';
      end if;
      if jsonb_typeof(v) is distinct from 'object' or not (v ? 'to') then
        raise exception 'The field "%" has no new value', k using errcode = '22023';
      end if;
    end loop;
    if new.changes ? 'name' and btrim(coalesce(new.changes -> 'name' ->> 'to', '')) = '' then
      raise exception 'The name cannot be empty' using errcode = '22023';
    end if;
    if new.changes ? 'opening' and jsonb_typeof(new.changes -> 'opening' -> 'to') not in ('number', 'null') then
      raise exception 'The opening reading must be a number' using errcode = '22023';
    end if;

    -- the subscriber, from the website's Municipal list (read only)
    select x into sub
    from public.app_data d, jsonb_array_elements(d.value::jsonb) x
    where d.key = 'wm_municipal_v1' and x ->> 'id' = new.web_id
    limit 1;
    if sub is null then
      raise exception 'Subscriber % is not on the website', new.web_id using errcode = 'P0002';
    end if;
    new.brgy := coalesce(sub ->> 'brgy', '');
    new.name := coalesce(sub ->> 'name', '');
    new.sent_by := auth.uid();
    new.received_at := now();
    new.status := 'pending';
    new.applied_at := null;
    new.applied_by := null;
    new.note := null;
    return new;
  end if;

  -- UPDATE: only the website (an Admin) moves the status forward
  if public.my_role() is distinct from 'admin' then
    raise exception 'Only an Admin can change an edit' using errcode = '42501';
  end if;
  if not ((old.status = 'pending' and new.status in ('applied', 'skipped'))
       or (old.status = 'applied' and new.status = 'undone')) then
    return null;                                -- nothing else changes (a second apply is ignored)
  end if;

  -- these never change after the edit was sent
  new.uuid := old.uuid;
  new.web_id := old.web_id;
  new.brgy := old.brgy;
  new.name := old.name;
  new.changes := old.changes;
  new.occurred_at := old.occurred_at;
  new.reader_name := old.reader_name;
  new.device_id := old.device_id;
  new.sent_by := old.sent_by;
  new.received_at := old.received_at;
  new.applied_at := now();
  new.applied_by := auth.uid();
  return new;
end
$$;

drop trigger if exists subscriber_edits_guard on public.subscriber_edits;
create trigger subscriber_edits_guard before insert or update on public.subscriber_edits
  for each row execute function public.subscriber_edits_guard();

-- Who may do what (checked after the guard has set brgy)
create policy "read own barangays"   on public.subscriber_edits for select to authenticated
  using (public.my_brgy_ok(brgy));
create policy "insert own barangays" on public.subscriber_edits for insert to authenticated
  with check (public.my_brgy_ok(brgy));
create policy "admin updates"        on public.subscriber_edits for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
-- no delete policy: nobody can delete rows (the table is the history)

revoke all on public.subscriber_edits from anon;
revoke delete, truncate on public.subscriber_edits from authenticated;
grant select, insert, update on public.subscriber_edits to authenticated;

-- the website's bell hears new edits at once
alter publication supabase_realtime add table public.subscriber_edits;

-- ---------------------------------------------------------------------------
-- 2. activity_log
-- ---------------------------------------------------------------------------
create table if not exists public.activity_log (
  uuid             uuid primary key,            -- made by the phone (a resend is ignored)
  occurred_at      timestamptz not null,        -- when it happened (the phone's clock)
  received_at      timestamptz,                 -- set by the trigger: when it arrived (the server's clock)
  action           text not null
                   check (action ~ '^[a-z_]+\.[a-z_]+$' and length(action) <= 40),
                                                -- e.g. reading.save, account.edit, sync.fail
  web_id           text,                        -- the subscriber, when the action is about one
  brgy             text,                        -- set by the trigger from wm_municipal_v1
  subscriber_name  text,                        -- from wm_municipal_v1; the phone's value if no longer there
  details          jsonb not null default '{}'::jsonb
                   check (octet_length(details::text) <= 8000),
  reader_name      text,                        -- the reader's name typed on the phone
  device_id        text,                        -- a random id made once per phone install
  sent_by          uuid                         -- set by the trigger: the signed-in account
);
create index if not exists activity_log_occurred on public.activity_log (occurred_at desc);
create index if not exists activity_log_sent_by  on public.activity_log (sent_by, occurred_at desc);
create index if not exists activity_log_brgy     on public.activity_log (brgy, occurred_at desc);
create index if not exists activity_log_action   on public.activity_log (action, occurred_at desc);

alter table public.activity_log enable row level security;

-- The guard: the phone cannot choose the sender, the received time or the
-- barangay of a subscriber; a row never changes after it was sent.
create or replace function public.activity_log_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  sub jsonb;
begin
  if tg_op = 'UPDATE' then
    return null;                                -- rows never change
  end if;

  new.sent_by := auth.uid();
  new.received_at := now();
  new.brgy := null;
  if new.web_id is not null then
    select x into sub
    from public.app_data d, jsonb_array_elements(d.value::jsonb) x
    where d.key = 'wm_municipal_v1' and x ->> 'id' = new.web_id
    limit 1;
    if sub is not null then
      new.brgy := coalesce(sub ->> 'brgy', '');
      new.subscriber_name := coalesce(sub ->> 'name', new.subscriber_name);
    end if;
    -- not on the website any more (e.g. deleted after approval): the row is kept,
    -- with no barangay and the name the phone sent
  end if;
  return new;
end
$$;

drop trigger if exists activity_log_guard on public.activity_log;
create trigger activity_log_guard before insert or update on public.activity_log
  for each row execute function public.activity_log_guard();

-- Who may do what: an Admin reads all; a reader reads only their own rows;
-- anyone signed in adds their own rows, about subscribers of their barangays.
create policy "admin reads all, reader own" on public.activity_log for select to authenticated
  using (public.my_role() = 'admin' or sent_by = auth.uid());
create policy "insert own rows" on public.activity_log for insert to authenticated
  with check (sent_by = auth.uid() and (brgy is null or public.my_brgy_ok(brgy)));
-- no update or delete policy: rows never change and are never removed

revoke all on public.activity_log from anon;
revoke update, delete, truncate on public.activity_log from authenticated;
grant select, insert on public.activity_log to authenticated;
