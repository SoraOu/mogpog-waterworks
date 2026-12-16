-- ===========================================================================
-- 002_account_requests.sql - delete requests sent from the phone app.
--
-- A meter reader taps Delete on a name in the phone app. The phone does not
-- delete it: it sends a request here. A website Admin approves or rejects it
-- in the bell. Only an Admin can approve (checked here, not only on the page).
--
-- ONLY ADDS things. It never changes app_data (its structure, rows or rules):
-- the trigger below only READS app_data to find the subscriber.
-- Needs 001_readings.sql first (it uses brgy_key, my_role, my_brgy_ok).
-- Undo: run 002_account_requests_undo.sql.
--
-- BEFORE RUNNING: website "Full Backup" + export app_data (Table Editor > app_data > Export).
-- Run it whole, in the Supabase SQL editor. To run it a second time, run the undo first.
-- ===========================================================================

create table if not exists public.account_requests (
  uuid         uuid primary key,                -- made by the phone
  kind         text not null default 'delete' check (kind in ('delete')),
  web_id       text not null,                   -- subscriber id in wm_municipal_v1
  brgy         text not null,                   -- set by the trigger from wm_municipal_v1
  name         text not null,                   -- set by the trigger from wm_municipal_v1
  status       text not null default 'pending'
               check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  sent_name    text,                            -- the reader's name typed on the phone (for the bell)
  updated_at   timestamptz not null,            -- the phone's time of the last change
  sent_by      uuid,                            -- set by the trigger: the signed-in account
  received_at  timestamptz,                     -- set by the trigger
  decided_at   timestamptz,                     -- set by the trigger on approve / reject / withdraw
  decided_by   uuid,                            -- set by the trigger
  reason       text                             -- optional, given by the Admin on reject
);
-- one waiting request per person: two phones asking for the same person make one bell item
create unique index if not exists account_requests_one_pending
  on public.account_requests (web_id) where status = 'pending';
create index if not exists account_requests_status on public.account_requests (status);

alter table public.account_requests enable row level security;

-- The guard: the phone cannot choose the barangay, the name, the sender or the
-- times; only an Admin can approve or reject; only the sender can withdraw;
-- a decided request never changes again.
create or replace function public.account_requests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  sub jsonb;
begin
  if tg_op = 'INSERT' then
    -- the subscriber, from the website's Municipal list (read only)
    select x into sub
    from public.app_data d, jsonb_array_elements(d.value::jsonb) x
    where d.key = 'wm_municipal_v1' and x ->> 'id' = new.web_id
    limit 1;
    if sub is null then
      raise exception 'Subscriber % is not on the website', new.web_id using errcode = 'P0002';
    end if;
    new.kind := 'delete';
    new.brgy := coalesce(sub ->> 'brgy', '');
    new.name := coalesce(sub ->> 'name', '');
    new.status := 'pending';
    new.sent_by := auth.uid();
    new.received_at := now();
    new.decided_at := null;
    new.decided_by := null;
    new.reason := null;
    return new;
  end if;

  -- UPDATE
  if old.status <> 'pending' then
    return null;                                -- decided: nothing changes (a late resend is ignored)
  end if;
  if new.status = 'pending' then
    return null;                                -- the phone sent the same request again
  end if;

  if new.status in ('approved', 'rejected') then
    if public.my_role() is distinct from 'admin' then
      raise exception 'Only an Admin can approve or reject' using errcode = '42501';
    end if;
  elsif new.status = 'withdrawn' then
    if auth.uid() is distinct from old.sent_by then
      raise exception 'Only the sender can cancel this request' using errcode = '42501';
    end if;
    new.reason := null;
  end if;

  -- these never change after the request was sent
  new.uuid := old.uuid;
  new.kind := old.kind;
  new.web_id := old.web_id;
  new.brgy := old.brgy;
  new.name := old.name;
  new.sent_name := old.sent_name;
  new.sent_by := old.sent_by;
  new.received_at := old.received_at;
  new.updated_at := greatest(old.updated_at, new.updated_at);
  new.decided_at := now();
  new.decided_by := auth.uid();
  return new;
end
$$;

drop trigger if exists account_requests_guard on public.account_requests;
create trigger account_requests_guard before insert or update on public.account_requests
  for each row execute function public.account_requests_guard();

-- Who may do what (checked after the guard has set brgy)
create policy "read own barangays"   on public.account_requests for select to authenticated
  using (public.my_brgy_ok(brgy));
create policy "insert own barangays" on public.account_requests for insert to authenticated
  with check (public.my_brgy_ok(brgy));
create policy "update own barangays" on public.account_requests for update to authenticated
  using (public.my_brgy_ok(brgy)) with check (public.my_brgy_ok(brgy));
-- no delete policy: nobody can delete rows (the table is the history)

revoke all on public.account_requests from anon;
revoke delete, truncate on public.account_requests from authenticated;
grant select, insert, update on public.account_requests to authenticated;
