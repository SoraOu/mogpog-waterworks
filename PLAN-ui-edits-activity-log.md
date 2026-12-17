# Plan: new look (Material 3 tonal), account edits that reach the website, activity log

Status: decided with the owner 2026-12-17.
Built 2026-12-17, all three parts:
- SQL `004` (run on Supabase, check script passed).
- Phone, parts B and C: tested on the owner's phone.
- Phone, part A: M3 tonal colors with dark mode (follows the phone) and sunlight
  mode, Roboto bundled (assets/fonts, one file per weight, applied by `makeStyles`),
  lucide icons instead of emoji, every screen moved to the M3 look and color names,
  Meter drop icon and navy splash. Checked on the owner's phone.
- Website, parts B and C (`admin-system` branch `phone-edits-activity-log`, not on
  `main` yet): `js/phone-edits.js` applies phone edits on every Admin page, shows
  them in the bell with Undo and logs `website.apply_edit` / `website.undo_edit` /
  `website.skip_edit`; `activity.html` is the Activity Log page (everything, and
  account changes with Undo; filters, pages of 100, CSV, clock warning). Not yet
  tried in a browser signed in as an Admin.
- SQL `005_staff_directory.sql` (not run yet): lets the website show the login's
  name instead of the name typed on the phone.
Repos: `mogpog-waterworks` (phone app, branch `offline-sync`) and `admin-system` (website).
Order of work: part B (edits) and C (log) first, then part A (new look). Section 9.

## 1. What we are building

A. **A new look for the phone app**: Material 3 tonal, with a sunlight mode, a new logo
   and line icons instead of emoji.
B. **Account detail edits reach the website.** An edit on the phone is applied to the
   website's subscriber list on the next Sync, with **no Admin approval**. The website
   bell shows every edit.
C. **An activity log.** Every action on the phone is logged with the time it happened
   and sent to the website on Sync. The website has one combined log of all readers.
   Each reader can see their own history on the phone.

## 2. Why (premise)

- Today an edit on the phone is lost: it is saved on the phone only, `push()` reports it
  as sent without sending it, and the next download puts the website's values back
  ("WEBSITE WINS", `db/websiteImport.ts`). Readers think they changed something; they
  did not.
- The office has no record of who did what on the phones, or when.
- The current look uses emoji as icons, small text and colors that are hard to read
  outdoors; the current app icon is busy and its digits cannot be read at small sizes.

## 3. How it flows

```
 PHONE edit (name, line, meter, remarks, opening reading)
   ├─ phone row changes at once (as today)
   ├─ queued in account_edits  {field: {from, to}}
   └─ logged in activity_log   (account.edit)
            │
          Sync: 1. send edits ─▶ subscriber_edits (pending) ─▶ live feed ─▶ WEBSITE bell
                                       │
                       Admin's browser (page open / every 5 min / live feed):
                       apply to Municipal list + card ─▶ status applied (or skipped)
                2. send log rows (500 a batch) ─▶ activity_log
                3. download (skips fields that still have an edit waiting)

 WEBSITE Activity Log page ◀── all readers' rows, newest first, filters, CSV
 PHONE "My history" screen ◀── the reader's own rows (from the phone's own table)
```

## 4. Part A: the new look

Mockups: design canvas "Mogpog Waterworks UI draft"
(https://claude.ai/artifact/HinqVmVPw6t3e1ExfBjZ7E), row "Draft 2: Material 3 tonal".
Logo options: canvas "Mogpog Waterworks logo options"
(https://claude.ai/artifact/4TPMr9HDN6mGWzQCVKL6Vz).

### Style decision

- Chosen: **Material 3 tonal** with high-contrast rules for outdoor use.
- Not chosen: neumorphism (high accessibility risk, low contrast, unclear tap targets),
  glassmorphism (blur is slow on cheap Android phones, contrast changes with the
  background), claymorphism (toy-like). Flat high contrast (draft 1) is the fallback.

### Rules

- Text contrast 7:1 or better for numbers and main text; never below 4.5:1.
- Status = icon + color, never color alone (check = read, alert = issue,
  clock = waiting, meter = not read).
- One tinted surface level for cards, no drop shadows.
- Reading screen: present reading 36 px, amount 28 px, number keys 60 px tall,
  Save button 56 px. Every touch target at least 48 px.
- Font: Roboto (Android default), tabular digits.
- **Sunlight mode**: a toggle (Settings and the sun button on the reading screen)
  that switches to pure black on white, 2 px borders, no tints.

### Tokens (`constants/theme.ts`, semantic names)

| Token | Value | Token | Value |
|---|---|---|---|
| primary | `#1B4F72` | onPrimary | `#FFFFFF` |
| primaryContainer | `#CFE5F5` | onPrimaryContainer | `#0A2E47` |
| secondaryContainer | `#D3E9E3` | onSecondaryContainer | `#0B3B32` |
| surface | `#F7F9FC` | surfaceContainerLow | `#EEF3F8` |
| surfaceContainer | `#E6EDF4` | surfaceContainerHigh | `#DCE6EF` |
| onSurface | `#14202B` | onSurfaceVariant | `#3F4F5C` |
| outline | `#6F7F8C` | outlineVariant | `#C3CFD9` |
| success / container | `#1B6E3A` / `#CDEBD6` | warning / container | `#7A4A00` / `#FFE2B8` |
| danger / container | `#A4262C` / `#FADAD8` | | |

The sunlight set replaces these with black, white and borders.

### Logo

Four options on the logo canvas: A Meter drop, B Morion drop, C M wave, D Ripple.
**Chosen: A, Meter drop** (white drop with a meter dial on navy `#1B4F72`). Make `assets/icon.png`, `android-icon-foreground.png`,
`android-icon-background.png`, `android-icon-monochrome.png`, `splash-icon.png`,
`favicon.png`, and set the splash `backgroundColor` in `app.json` to match.

### Steps

1. Tokens in `constants/theme.ts` (keep the old names as aliases until every screen
   is moved, then remove them).
2. Icons: `npx expo install react-native-svg` then add `lucide-react-native`
   (neither is installed today). Replace every emoji: tab bar, settings, receipt,
   calendar, "Delete waiting".
3. Shared components: `Card`, `Chip` (icon + label), `Button` (filled / tonal / text),
   `NumKey`, `TopBar`, `NavBar`.
4. Screens, in this order: Read meter, Barangay list, Account, Home, then the rest
   (login, settings, import, export, receipt).
5. Sunlight mode setting (`settings` table) and the toggle.
6. Check: contrast, touch targets, a test outdoors on the cheapest phone in use.

Note: `package.json` has Expo `~54`, but `AGENTS.md` points to the v56 docs. Check
which one is right before adding packages.

## 5. Part B: account edits without approval

### Rules (owner, 2026-12-17)

- Fields a reader can edit: **name, line status, meter status, remarks, opening
  reading**. No Admin approval.
- Every edit rings the **website bell**. An edit of the **opening reading** or the
  **name** is shown in red (opening reading changes bills; the name is how people are
  found).
- If the website's value changed before the edit arrived, the edit still applies (the
  latest change wins) and the bell item says "the website had X".
- The Admin can **Undo** an edit from the bell or the log page. Undo is an edit too,
  and is logged.

### Supabase (`supabase/004_activity_log.sql`, with undo and check files) - written 2026-12-17

Changed from the first draft (a database function writing `app_data`): `app_data` keeps
each list as ONE row and an office computer re-uploads its whole copy
(`admin-system/js/supabase-sync.js`), so an edit written by the database could be
silently undone. Edits get their own table instead, and an Admin's browser applies
them automatically, the same way phone readings are placed (`js/card.js` autoPlace).
Still no approval click. The rule "the phone never writes `app_data`" stays.

- Table `subscriber_edits`: `uuid` (made by the phone), `web_id`, `brgy` and `name`
  (set by the trigger from `wm_municipal_v1`), `changes` (`{field: {from, to}}`),
  `occurred_at`, `reader_name`, `device_id`, `sent_by` and `received_at` (trigger),
  `status` (`pending`, `applied`, `skipped`, `undone`), `applied_at`, `applied_by`,
  `note`.
- The trigger accepts only the fields `name`, `line`, `meter`, `remarks`, `opening`;
  refuses an empty edit, an empty name and an opening reading that is not a number;
  refuses subscribers not on the website (`P0002`).
- RLS: read and insert in own barangays; only an Admin updates, and only
  `pending` to `applied` or `skipped`, `applied` to `undone`. Nobody deletes.
- On the live feed (`supabase_realtime`) for the bell.

### Website applies edits (`admin-system`, new code)

- When the Municipal page opens, every 5 minutes, and on a live-feed insert: take
  `pending` edits oldest first (`occurred_at`), change the subscriber in the
  Municipal list (`name`, `line`, `meter`, `remarks`) and the register card's
  `initial` (`opening`), save through the website's normal save, then mark the edit
  `applied` with a `note` when the website's value was not the edit's `from`
  ("the website had X"). Subscriber gone: mark `skipped`.
- The phone's values must be mapped to the website's words for line and meter status
  (the phone has its own list in `types/index.ts`; the website uses the sheet's
  words). Check both lists before building.
- The website also writes `activity_log` rows for its own apply and undo
  (`website.apply_edit`, `website.undo_edit`).

### Phone

- New table `account_edits`: `uuid`, `account_id`, `web_id`, `changes` (JSON),
  `occurred_at`, `sent`, `user_id`. An edit is sent and checked only while the login
  that made it is signed in (found in the phone test 2026-12-17: another reader's
  login was refused for the first reader's barangay). An edit the server accepted is
  never resent, even when this login cannot see it.
- `updateAccountDetails()` keeps changing the phone row and also queues one edit with
  only the fields that changed. Accounts not on the website (no `web_id`) do not queue.
- Sync order changes to: **send edits, send log, then download**. If sending fails,
  the download still runs, but `applyWebsiteData()` skips every field that still has
  an edit waiting, so the website cannot put the old value back. "Waiting" lasts
  until the website has marked the edit `applied` or `skipped` (the phone reads the
  status of its sent edits on each Sync, like delete requests), not only until it
  was sent.
- Fix `push()` (`lib/syncRemote.ts`): it must not report accounts as accepted when it
  sent nothing.
- The account screen shows "Not sent yet" next to a field with an edit waiting.

### Website (`admin-system`)

- Bell: new item type `account.edit`, from the live feed on `subscriber_edits`:
  "Maria changed Line of Dela Cruz, Juan: Operational → Disconnected · Dec 17, 10:14 AM".
  Red for name and opening reading; a mark when the website had another value.
  Read/unread kept per Admin.
- Undo button on the item and on the log row.

## 6. Part C: activity log

### What is logged

| Area | Actions |
|---|---|
| Login | `auth.login`, `auth.logout` |
| Sync | `sync.ok`, `sync.fail` (with the error) - only when the person tapped Sync, something moved, or the error is new; not every 5-minute auto sync |
| Readings | `reading.save`, `reading.edit`, `reading.delete`, `reading.no_reading` |
| Receipts | `receipt.share` (the receipt screen shares an image; there is no print) |
| Accounts | `account.edit`, `account.delete` (phone-only name), `account.delete_request`, `account.delete_cancel` |
| Files | `import.run`, `export.run` |
| Settings | `settings.change` (reader name; sunlight mode once part A is built) |

Where: readings, account edits and delete requests are logged in `db/queries.ts`
(so every screen is covered); login/logout in `lib/auth.ts`; sync in `lib/sync.ts`;
receipt, export, phone-only delete and the reader name in their screens.
Rows logged under one login are sent only while that login is signed in.

Never logged: passwords, tokens, keys.

### Timestamps

- `occurred_at`: the phone's time when it happened (UTC, ISO 8601). This is the time
  shown first.
- `received_at`: the server's time when the row arrived.
- The phone's clock can be wrong: rows where the two differ by more than 10 minutes
  (beyond normal offline delay, i.e. `occurred_at` is later than `received_at`) get a
  warning icon on the website.

### Supabase (same file `004_activity_log.sql`)

Table `activity_log`, add-only:

| Column | Notes |
|---|---|
| `uuid` | primary key, made by the phone; a resend is ignored |
| `occurred_at` | phone time |
| `received_at` | set by the trigger (`now()`) |
| `action` | from the list above |
| `web_id`, `brgy`, `subscriber_name` | when the action is about a person |
| `details` | jsonb (edit changes, amounts, error text) |
| `sent_by` | set by the trigger: the signed-in account |
| `reader_name` | the name typed on the phone |
| `device_id` | a random id made once per phone install |

- RLS: a reader may insert only their own rows, in their own barangays; a reader may
  read **only their own rows**; the Admin reads all; nobody updates or deletes.
- Indexes on `occurred_at`, `sent_by`, `brgy`, `action`.
- Not on the live feed (the bell listens to `subscriber_edits`; the log page loads on
  open and on Refresh).

### Phone

- New table `activity_log`, same columns plus `sent`.
- One helper `logActivity(action, account?, details?)` in `db/activity.ts`, called
  from the places in the table above.
- Sync sends unsent rows, 500 a batch, upsert with ignore-duplicates.
- Sent rows older than 90 days are deleted from the phone.
- **"My history" screen** (from Settings): the reader's own rows, newest first, with a
  filter by action and a "Not sent yet" mark. Read from the phone's table, so it works
  offline.

### Website

- New page **Activity Log**: columns time it happened, time received, reader,
  barangay, subscriber, action, details. Filters: reader, barangay, action, date range.
  Newest first, in pages. CSV export. Clock warning icon as above.

## 7. Errors and what the user sees

| Case | Phone shows |
|---|---|
| Edit refused (other barangay) | "The website refused this change: not your barangay." The edit stays on the phone, marked. |
| Person no longer on the website | Edit dropped; the name is removed on download (as today). |
| Log not reachable (SQL not run yet) | Nothing; rows wait and are sent later. |
| Offline | Edits and log rows wait; "N not sent" line includes them. |

## 8. Tests

- Phone: edit offline, queued, sent, applied; resend creates nothing new; download does
  not overwrite a waiting edit; log rows sent in batches, resends ignored; 90-day
  clean-up; sync order; "My history" shows only own rows.
- Supabase check script: a reader cannot read others' rows, cannot insert for another
  barangay, cannot update or delete; `subscriber_edits` refuses other barangays,
  other fields, empty names and text opening readings; only an Admin moves an edit
  to applied / skipped / undone (`supabase/004_activity_log_check.sql`, 18 checks).
- Website: bell shows a new edit live; red for name and opening reading; Undo works and
  is logged; log filters and CSV.
- Look: contrast, touch targets, sunlight mode outdoors.

## 9. Rollout

1. SQL `004_activity_log.sql`, then its check script.
2. Website: bell item, Undo, Activity Log page.
3. Phone APK with part B and C. An old APK keeps working; it just sends no edits and no
   log.
4. Phone APK with part A (new look), after the logo is picked.

Undo: `004_activity_log_undo.sql`; website revert commit; previous APK.

## 10. Decisions (owner, 2026-12-17)

- D1. Account edits need no Admin approval; every edit rings the website bell.
- D2. All detail fields are editable on the phone, the opening reading included
  (shown in red in the bell).
- D3. Every action on the phone is logged with the time it happened and sent to the
  website; the website has one combined log of all readers.
- D4. The Admin sees all logs; each reader sees their own history on the phone.
- D5. New look: Material 3 tonal with a sunlight mode.
- D6. Logo: A, Meter drop.
- D7. Edits are applied by the website's browser (own table `subscriber_edits`), not
  by a database function writing `app_data`. Still no approval click.

## 11. Still open

- Expo version: `~54` in `package.json` vs the v56 docs named in `AGENTS.md`.
- Where the website keeps the opening reading (`wm_cards_v1` `initial` only, or also in
  `wm_municipal_v1`).

## NOT in scope

- Push notifications to phones.
- Separate logins per staff member.
- Editing a subscriber's barangay or type from the phone.
