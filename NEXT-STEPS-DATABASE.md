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
  goes to the website's new `readings` table (`SupabaseRemote` in `lib/syncRemote.ts`, added 2026-12-16).
  A reading is only marked sent when the server saved it. See "Status" below.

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

## Decisions (2026-12-16)
- The phone writes only to the new `readings` table. The office **accepts** each phone reading into the
  register card with one click (Accept). The phone never writes the card (`wm_cards_v1`).
- If the card already has a present reading for that month, **the card wins**; the phone reading shows as
  "⚠ phone: N" and staff change the card by hand if the phone is right.

## Status

| Step | Where | State |
|------|-------|-------|
| 0. Backup | website Full Backup + export `app_data` | **to do, before step 1** |
| 1. SQL | `supabase/001_readings.sql` (undo: `001_readings_undo.sql`, checks: `001_readings_check.sql`) | **run 2026-12-16, checks passed** |
| 2. Phone sends readings | this repo, branch `offline-sync` (`SupabaseRemote` in `lib/syncRemote.ts`) | **tested on the phone 2026-12-16** |
| 3. Card shows + Accept | `admin-system` `js/card.js` (merged to its `main`) | **live 2026-12-16, Accept tested** |

Run date of `001_readings.sql`: **2026-12-16**. Checks (`001_readings_check.sql`): all passed 2026-12-16.

## Step 1 - run the SQL
1. Back up (step 0).
2. Supabase > SQL editor: paste `supabase/001_readings.sql`, Run.
3. Open `supabase/001_readings_check.sql`, put in two real subscriber ids and the test barangay name, Run.
   Every line must say PASS. It rolls back: nothing is saved.
4. Table Editor > `readings`: confirm `authenticated` can select / insert / update and `anon` nothing.

What the SQL does (only adds; `app_data` is only READ by the trigger):
- `readings` table, Row Level Security: Admin all barangays, Meter Reader only `app_metadata.brgys`,
  Maintenance nothing, nobody deletes.
- Trigger `readings_guard`: sets `brgy` from the subscriber in `wm_municipal_v1` (the phone cannot choose
  it; unknown subscriber is refused), sets `sent_by` / `received_at` / `accepted_by` itself, keeps the newer
  reading by `updated_at`, and clears `accepted_at` when the phone changes an accepted reading.

## Step 2 - the phone (done on `offline-sync`)
- `SupabaseRemote` is the active server. Until step 1 is run, Sync says "The website is not ready to
  receive readings yet." and keeps every reading on the phone.
- Readings of subscribers added only on the phone (no `web_id`) are not sent; the sync bar says
  "not on the website yet" until the office adds the subscriber and the phone downloads it.
- Accounts are not uploaded (the website owns subscriber details).
- A refused row (e.g. subscriber deleted on the website) stays "not sent" with a message; the others go.

## Step 3 - the website (done on `admin-system` branch `phone-readings`)
- Register card loads the subscriber's unaccepted phone readings (`readings`, by `web_id`).
- Under Present Reading: "📱 N  [Accept]" for an empty month; "⚠ phone: N" when the card differs;
  nothing when equal. Accept needs ✎ Edit; it fills Present Reading, adds the phone remark to Remarks
  (never replaces), saves, and marks the reading `accepted_at` on the server.
- `js/supabase-sync.js` exposes `window.SB_REST` (address + logged-in headers) for this.

## Test end to end (after step 1)
1. Phone: sign in as a test Meter Reader, save a reading, Sync now: row appears in Table Editor > `readings`,
   sync bar says "All sent". Airplane mode: reading stays "not sent", goes on reconnect.
2. Website (branch, local): open that subscriber's card: "📱 N Accept". ✎ Edit > Accept: amount is computed,
   row gets `accepted_at`. A month that already has a different reading shows "⚠ phone: N", card unchanged.

## Known limits / review notes
- From 2027 the app's receipts do not include the card's balance brought forward (`CARRY_FROM` in card.js);
  single-month amounts match.
- `app_data` RLS (website README) only tells logged in from not: a logged-in reader can still read and
  rewrite whole lists of every barangay. Not fixed by this work.
- Role / barangay changes reach the database when the login refreshes (up to 1 hour).
- Phone readings for a subscriber deleted on the website stay in `readings` (never shown: no card).

## Decisions still open
- Real rates and late penalty (then set them in the website's "Rates & Penalty"; the app downloads them).
- The private key file `mogpog-admin-private.key.json` and `admin-tool/pass.txt` were committed to this repo.
  Removed from git and ignored on 2026-12-16, but they are still in the git history on GitHub: make a new key
  and passphrase (see `CHANGES-encrypted-export.md`) and put the new public key in `constants/adminKey.ts`.
- Store the login in the phone's secure storage (`expo-secure-store`, needs a rebuild) before wide rollout.
- Write `CHANGES-offline-sync.md` for whoever installs the update (amounts change on first launch).
- Merge `update_encrypted_export` and `offline-sync` into `main` once tested; `phone-readings` into the
  website's `main` only after asking.
