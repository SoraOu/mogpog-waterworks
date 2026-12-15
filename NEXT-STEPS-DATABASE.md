# Next steps: sending readings from the phone to the website (database fix)

Written 2026-12-16. Read this first when you pick the work up again.

## Where the work is (it is NOT on `main`)

The app work is on the branch **`offline-sync`**, pushed to GitHub. `main` does not have it yet.

```
main
 └─ update_encrypted_export   (encrypted export - pushed, not merged)
     └─ offline-sync          (everything below - pushed, not merged)
```

To continue: `git fetch` then `git switch offline-sync`.

### What `offline-sync` already does (tested on the phone 2026-12-16)
- **Login** with the admin website's accounts (Supabase Auth). Stays signed in until Log out, also offline.
- **Roles like the website:** Meter Reader sees only the barangays in their account's `app_metadata.brgys`;
  Admin / no role sees all; Maintenance cannot sign in. Import tab is Admin-only.
- **Download from the website** (read-only): subscribers (`wm_municipal_v1`), register-card readings
  (`wm_cards_v1`, only fills months the phone has no reading for), rates (`wm_tariff_v1`). Website wins on
  subscriber details. Nothing is ever written to `app_data`.
- **Billing follows the website's formula** (`js/card.js`), also in the Excel export. Website defaults until
  the real rates are decided. Every saved reading is recalculated when the rates change.
- **Outbox:** every reading has a permanent `uuid` and a "not sent yet" mark (SQLite triggers). The upload
  goes to a **pretend server** (`lib/syncRemote.ts`) that sends nothing and marks nothing as sent, so no
  reading is lost before the real upload exists.

## The goal now

Readers send readings from the phone to the website, **without risking the website as it works today**.

### Why not write into `app_data`?
`app_data` keeps each list as ONE row (the whole register-card list in `wm_cards_v1`). A phone writing it
would have to send the whole list, and any office computer with unsent changes re-uploads its whole copy on
the next page load, which can silently wipe readings the phones sent. Readings are billing data, so they get
their own table instead.

### Rules for the database work
1. **Never change `app_data`** (structure, rows or its security rules) as part of this work.
2. **Only add** new tables/functions. Undo = drop what was added; the website never notices.
3. Back up first: the website's **Full Backup** button + export `app_data` from the Supabase Table Editor.
4. Keep every SQL change as a file in the repo (e.g. `supabase/001_readings.sql`), run it in the Supabase
   SQL editor, and note the date here.
5. The website (`admin-system`): work on a branch, never push or merge to its `main` without asking
   (its `CLAUDE.md`).

## Step 1 - the `readings` table in Supabase (SQL)

DRAFT - check it line by line before running. Names are suggestions.

```sql
-- Same barangay key as the website (nkB in js/auth.js) and the app (db/scope.ts):
-- "Brgy. Bangbang II" -> "BANGBANG2"
create or replace function public.brgy_key(t text) returns text
language sql immutable as $$
  select regexp_replace(
           regexp_replace(regexp_replace(regexp_replace(
             regexp_replace(upper(coalesce(t, '')), '\m(BRGY|BARANGAY|BGY)\M\.?', ' ', 'g'),
           '\mIII\M', '3', 'g'), '\mII\M', '2', 'g'), '\mI\M', '1', 'g'),
         '[^A-Z0-9Ñ]+', '', 'g')
$$;

create table if not exists public.readings (
  uuid            uuid primary key,              -- the phone's readings.uuid
  web_id          text not null,                 -- subscriber id in wm_municipal_v1 (= register card id)
  brgy            text not null,                 -- barangay name, for the access rule
  month           text not null check (month ~ '^\d{4}-\d{2}$'),
  present_reading numeric,
  previous_reading numeric,
  consumption     numeric,
  amount          numeric,
  remark          text,                          -- No issue / Blurred meter / No occupant / ...
  notes           text,
  recorded_by     text,
  date_recorded   text,
  updated_at      timestamptz not null,          -- the phone's updated_at
  deleted_at      timestamptz,                   -- deleting on the phone sets this (no hard delete)
  sent_by         uuid not null default auth.uid(),
  received_at     timestamptz not null default now()
);
create index if not exists readings_web_id_month on public.readings (web_id, month);

alter table public.readings enable row level security;

-- helpers: the signed-in account's role and barangays (same app_metadata as the website)
create or replace function public.my_role() returns text language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', 'admin')
$$;
create or replace function public.my_brgy_ok(b text) returns boolean language sql stable as $$
  select public.my_role() = 'admin'
      or (public.my_role() = 'reader' and exists (
            select 1 from jsonb_array_elements_text(coalesce(auth.jwt() -> 'app_metadata' -> 'brgys', '[]'::jsonb)) x
            where public.brgy_key(x) = public.brgy_key(b)))
$$;

create policy "read own barangays"   on public.readings for select to authenticated using (public.my_brgy_ok(brgy));
create policy "insert own barangays" on public.readings for insert to authenticated with check (public.my_brgy_ok(brgy));
create policy "update own barangays" on public.readings for update to authenticated
  using (public.my_brgy_ok(brgy)) with check (public.my_brgy_ok(brgy));
-- no delete policy: nobody can delete rows (deleted_at is used instead)
```

Check after running: signed in as a reader, inserting a row for another barangay must fail; as admin, works.

## Step 2 - the app sends readings (this repo, branch `offline-sync`)

- `lib/syncRemote.ts`: add a `SupabaseRemote` (`isReal = true`) and make it the `activeRemote`.
  - `push()`: `POST /rest/v1/readings?on_conflict=uuid` with headers `apikey`, `Authorization: Bearer <token
    from lib/auth.ts getAccessToken()>`, `Prefer: resolution=merge-duplicates,return=minimal`.
  - Only readings whose account has a `web_id` (came from the website) can be sent; send `brgy` and `web_id`
    with each. Accounts created only on the phone: decide (show them as "not on the website yet").
  - Accounts in the outbox: the website owns subscriber details, so do not upload them; just mark them sent.
  - Deletions (`sync_deletions`): `PATCH readings?uuid=eq.<uuid>` with `deleted_at`.
  - Return only what the server accepted; `markSent()` already keeps readings edited mid-upload pending.
- Do not overwrite a newer row: send `updated_at` and only upsert when the phone's is newer (or accept
  "last write wins" - decide).
- Test with a reader account and a test barangay first.

## Step 3 - the website shows the readings (`admin-system`, on a branch)

- In the register card (`js/card.js`), load `readings` for the card's subscriber id (`web_id`) with the
  logged-in session and show phone readings for months the card has no PRESENT reading yet
  (e.g. in another colour, with "from the phone").
- Decide: does the office **accept** a phone reading into the card (copy into `wm_cards_v1` by the staff,
  one click), or does the card simply display it? Accepting keeps the office in control of billing.
- Optional: a list "readings received today" on the dashboard.

## Decisions still open
- Phone reading vs. a different reading already on the website card for the same month: which wins?
- Real rates and late penalty (then set them in the website's "Rates & Penalty"; the app downloads them).
- The private key file `mogpog-admin-private.key.json` and `admin-tool/pass.txt` are committed to this repo:
  remove them from git and make a new key (see `CHANGES-encrypted-export.md`).
- Store the login in the phone's secure storage (`expo-secure-store`, needs a rebuild) before wide rollout.
- Write `CHANGES-offline-sync.md` for whoever installs the update (amounts change on first launch).
- Merge `update_encrypted_export` and `offline-sync` into `main` once tested.
