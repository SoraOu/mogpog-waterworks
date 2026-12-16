-- ===========================================================================
-- 001_readings.sql - readings sent from the phone app (mogpog-waterworks).
--
-- ONLY ADDS things. It never changes app_data (its structure, rows or rules):
-- the trigger below only READS app_data to find a subscriber's barangay.
-- Undo: run 001_readings_undo.sql. The website does not use this table until
-- the register card is changed to read it, so it notices nothing either way.
--
-- BEFORE RUNNING: website "Full Backup" + export app_data (Table Editor > app_data > Export).
-- Run it whole, in the Supabase SQL editor. Safe to run again (create or replace / if not exists),
-- except the policies: drop them first (see 001_readings_undo.sql) to run it a second time.
-- ===========================================================================

-- Barangay key, the same as the website (nkB in admin-system js/auth.js) and the app (db/scope.ts):
-- "Brgy. Nangka II" -> "NANGKA2"
create or replace function public.brgy_key(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(
           regexp_replace(regexp_replace(regexp_replace(
             regexp_replace(upper(coalesce(t, '')), '\m(BRGY|BARANGAY|BGY)\M\.?', ' ', 'g'),
           '\mIII\M', '3', 'g'), '\mII\M', '2', 'g'), '\mI\M', '1', 'g'),
         '[^A-Z0-9Ñ]+', '', 'g')
$$;

create table if not exists public.readings (
  uuid             uuid primary key,              -- the phone's readings.uuid
  web_id           text not null,                 -- subscriber id in wm_municipal_v1 (= register card id)
  brgy             text not null,                 -- set by the trigger from wm_municipal_v1, never by the phone
  month            text not null check (month ~ '^\d{4}-\d{2}$'),
  present_reading  numeric,
  previous_reading numeric,
  consumption      numeric,
  amount           numeric,
  remark           text,                          -- No issue / Blurred meter / No occupant / ...
  notes            text,
  recorded_by      text,
  date_recorded    text,
  updated_at       timestamptz not null,          -- the phone's updated_at
  deleted_at       timestamptz,                   -- deleting on the phone sets this (no hard delete)
  sent_by          uuid,                          -- set by the trigger: the signed-in account
  received_at      timestamptz,                   -- set by the trigger
  accepted_at      timestamptz,                   -- set by the website when the office copies it into the card
  accepted_by      uuid                           -- set by the trigger when accepted_at is set
);
create index if not exists readings_web_id_month on public.readings (web_id, month);

alter table public.readings enable row level security;

-- The signed-in account's role, the same as the website (roleOf in js/auth.js): no role = admin.
-- Not signed in = null (nothing allowed).
create or replace function public.my_role() returns text
language sql stable set search_path = '' as $$
  select case when auth.uid() is null then null
              else coalesce(auth.jwt() -> 'app_metadata' ->> 'role', 'admin') end
$$;

-- May the signed-in account see / send readings for barangay b?
-- Admin: all. Reader: only the barangays in app_metadata.brgys. Maintenance / other: none.
create or replace function public.my_brgy_ok(b text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(public.my_role() = 'admin', false)
      or (public.my_role() = 'reader' and exists (
            select 1
            from jsonb_array_elements_text(coalesce(auth.jwt() -> 'app_metadata' -> 'brgys', '[]'::jsonb)) x
            where public.brgy_key(x) = public.brgy_key(b)))
$$;

-- The guard: the phone cannot choose the barangay, the sender or the times,
-- and an older upload never overwrites a newer one.
create or replace function public.readings_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  real_brgy text;
begin
  if tg_op = 'INSERT' then
    -- the subscriber's real barangay, from the website's Municipal list (read only)
    select x ->> 'brgy' into real_brgy
    from public.app_data d, jsonb_array_elements(d.value::jsonb) x
    where d.key = 'wm_municipal_v1' and x ->> 'id' = new.web_id
    limit 1;
    if real_brgy is null then
      raise exception 'Subscriber % is not on the website', new.web_id using errcode = 'P0002';
    end if;
    new.brgy := real_brgy;
    new.sent_by := auth.uid();
    new.received_at := now();
    new.accepted_at := null;
    new.accepted_by := null;
    return new;
  end if;

  -- UPDATE: the subscriber and barangay never change.
  new.web_id := old.web_id;
  new.brgy := old.brgy;

  if new.updated_at > old.updated_at then
    -- a newer change from the phone
    new.sent_by := auth.uid();
    new.received_at := now();
    -- the reading changed after the office accepted it: show it to the office again
    if (new.present_reading, new.month, new.deleted_at) is distinct from (old.present_reading, old.month, old.deleted_at) then
      new.accepted_at := null;
      new.accepted_by := null;
      return new;
    end if;
  else
    -- not newer (an old upload arriving late, or the website's Accept):
    -- keep every phone field as it is; only the accept mark may change
    new.month := old.month;
    new.present_reading := old.present_reading;
    new.previous_reading := old.previous_reading;
    new.consumption := old.consumption;
    new.amount := old.amount;
    new.remark := old.remark;
    new.notes := old.notes;
    new.recorded_by := old.recorded_by;
    new.date_recorded := old.date_recorded;
    new.updated_at := old.updated_at;
    new.deleted_at := old.deleted_at;
    new.sent_by := old.sent_by;
    new.received_at := old.received_at;
  end if;

  -- the accept mark: who accepted is always the signed-in account
  if new.accepted_at is null then
    new.accepted_by := null;
  elsif new.accepted_at is distinct from old.accepted_at then
    new.accepted_by := auth.uid();
  else
    new.accepted_by := old.accepted_by;
  end if;
  return new;
end
$$;

drop trigger if exists readings_guard on public.readings;
create trigger readings_guard before insert or update on public.readings
  for each row execute function public.readings_guard();

-- Who may do what (checked after the guard has set brgy)
create policy "read own barangays"   on public.readings for select to authenticated
  using (public.my_brgy_ok(brgy));
create policy "insert own barangays" on public.readings for insert to authenticated
  with check (public.my_brgy_ok(brgy));
create policy "update own barangays" on public.readings for update to authenticated
  using (public.my_brgy_ok(brgy)) with check (public.my_brgy_ok(brgy));
-- no delete policy: nobody can delete rows (deleted_at is used instead)

revoke all on public.readings from anon;
revoke delete, truncate on public.readings from authenticated;
grant select, insert, update on public.readings to authenticated;
