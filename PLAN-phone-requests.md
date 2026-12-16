# Plan: phone deletes names only with Admin approval; no adding on the phone; readings with no Accept

Status: reviewed (CEO review, hold scope, 2026-12-16, revision 2). Decisions in section 11.
Built 2026-12-16 (not yet tested on Supabase or the phone).
Repos: `mogpog-waterworks` (phone app, branch `offline-sync`) and `admin-system` (website).

## 1. What we are building

1. **No adding names on the phone.** The "+ Add" button and the Add Account screen are
   removed. Excel import may update people already in the app, but no longer creates
   new ones. Names come only from the website (downloaded on Sync).
2. **Old phone-only names are removed.** Names that are not on the website are deleted
   from the phone, together with their readings (owner's decision D5; see F1 for the
   safety rule).
3. **Delete a name on the phone = a delete request.** The name is not removed at once:
   it is marked "⏳ Delete waiting". On Sync the request goes to Supabase. The website
   Admin sees it in the bell and clicks Approve or Reject.
   - Approve: the website removes the person and their register card (same as today's
     `execDelete`). The phone removes the name on its next Sync.
   - Reject: nothing is deleted; the phone clears the mark on its next Sync.
4. **Readings need no Accept.** A reading sent by a phone is put on the register card by
   the website automatically.

Rule kept from before: the phone never writes the website's lists (`app_data`).

## 2. Why (premise)

- Names typed on phones never reached the website, and caused confusion and duplicates.
  One source of names (the website) is simpler and safer.
- Deleting on the phone today does nothing on the website.
- Clicking Accept for every reading is slow.

## 3. How it flows

```
 WEBSITE list ──Sync (download)──▶ PHONE names (linked by web_id)
                                     └─ after a good download: delete names with no web_id (F1)

 PHONE "Delete" ─▶ mark ⏳ ─Sync─▶ account_requests (kind=delete, pending)
                                         │
                                         ▼
                          WEBSITE bell (Admin): "Juan wants to delete X"
                          Approve ─▶ claim (status=eq.pending) ─▶ execDelete (list + card)
                          Reject  ─▶ status=rejected
                                         │
 PHONE next Sync ◀── reads its requests ─┘
   approved ─▶ remove name + its readings      rejected ─▶ clear ⏳ mark

 PHONE reading ─Sync─▶ readings ─▶ Admin page open / every 5 min ─▶ placed on card (no click)
```

Request states:

```
 pending ──Approve──▶ approved
    │  └──Reject───▶ rejected
    └──staff taps "Cancel delete" on the phone──▶ withdrawn
```

## 4. Supabase (`supabase/002_account_requests.sql`, new; undo and check files too)

Only adds things. Never changes `app_data` or its rules.

- Table `account_requests`: `uuid` (key, made by the phone), `kind` (only `delete` for
  now; kept as a column so the table is clear), `web_id`, `brgy`, `name`, `status`
  (pending | approved | rejected | withdrawn), `sent_by`, `sent_name`, `received_at`,
  `updated_at`, `decided_at`, `decided_by`, `reason`.
- Guard trigger (like `readings_guard`):
  - `web_id` must exist in the website list; `brgy` and `name` are taken from there
    (the phone cannot fake them), and the barangay must be one of the sender's.
  - `sent_by`, `received_at` set by the server.
  - Only an Admin (`my_role() = 'admin'`) may set approved / rejected.
  - The sender may only withdraw their own request, and only while it is pending.
  - One pending request per `web_id` (unique partial index), so two phones asking to
    delete the same person make one bell item.
- Row Level Security: read and insert within your barangays; no delete.
- `readings`: reuse `accepted_at` / `accepted_by` as "placed on the card"; used by the
  website's claim (section 6).

## 5. Phone (`offline-sync`)

- Remove: `app/account/add.tsx`, its route in `app/_layout.tsx`, the "+ Add" button in
  `app/barangay/[id].tsx`. `createAccount` stays only if tests or imports still need it.
- Excel import (`db/officialImport.ts`, `excel/importPlan.ts`): rows for unknown people
  are skipped and counted ("12 names not in the app were skipped"); known people are
  still updated.
- Cleanup (D5, F1): after a successful website download, delete names that have no
  `web_id`, with their readings. Never runs if the download failed or returned an empty
  list. Shows "Removed 3 names that are not on the website" once.
- Delete button on a linked name: asks "Ask the office to delete X?", then sets
  `delete_requested_at` (new column). List and account page show "⏳ Delete waiting",
  with a "Cancel delete" button. Readings can still be entered while waiting.
- Sync push: each marked name becomes an upsert to `account_requests`; cancel becomes
  `withdrawn`.
- Sync pull: read this phone's requests:
  approved → remove the name and its readings locally (no new deletion records);
  rejected → clear the mark; show "The office kept X" once.
- Sync bar: "N deletes waiting for the office".

## 6. Website (`admin-system`, new branch; ask before pushing to `main`)

- Bell (Admin): delete requests from phones, with Approve / Reject, beside the existing
  website delete requests. Badge counts them. Shows who asked and when.
- Approve: claim (`PATCH account_requests?uuid=eq.X&status=eq.pending`), then the same
  `execDelete` the website uses today. If the person is already gone, just mark approved.
- Reject: claim, set rejected (optional reason).
- Readings, no Accept: when an Admin page opens and every 5 minutes, fetch readings not
  yet placed; claim each (`accepted_at=is.null`); put on the card month; save. The card
  shows it normally with a small "from phone" mark. The Accept button is removed.
- Conflict (card month already has a different reading): the card wins (D1).

## 7. Errors and what the user sees

| Where | Problem | What happens / what the user sees |
|---|---|---|
| Phone | No internet | Mark stays; request sent next Sync. |
| Phone | SQL not run yet (404) | "The website is not ready for delete requests yet." Mark stays. |
| Phone | Person already deleted on the website | Request treated as approved; name removed. |
| Phone | Website download failed | No cleanup runs (F1); old names stay until a good download. |
| Phone | Login expired | Existing sign-in refresh; else "Sign in again". |
| Phone | Excel row for an unknown person | Skipped and counted on the import summary. |
| Website | Two Admins approve together | Only the first claim works; the other sees "Already decided". |
| Website | Saving the list fails (browser storage full) | Request stays pending; red message. |
| Website | Reading for a deleted subscriber | Not placed; listed as "subscriber no longer on the list". |
| Website | Reading for a year the card does not have | The year is created, as Accept does today. |

## 8. Security

- The phone still only reads `app_data`. It writes only readings and delete requests.
- Delete needs an Admin; enforced in Supabase, not only on the page.
- Barangay and name in a request come from the website list, not from the phone.

## 9. Tests

- SQL check file: reader requests delete in own barangay ok, other barangay refused,
  unknown `web_id` refused; reader cannot approve; Admin can; second pending request
  for the same person refused; sender cannot withdraw after a decision.
- Phone (mocked): cleanup runs only after a good download and never on an empty list;
  Excel skips unknown people; mark, cancel, approved removal, rejected clearing;
  no "+ Add" button.
- Website (by hand with a test user): approve, reject, two tabs approving, already-gone
  person, reading auto-placed, conflict case.

## 10. Rollout

1. Back up (website Full Backup + `app_data` CSV).
2. **Before installing the new app on a staff phone:** Sync it once with the old app, and
   export its readings to Excel, because phone-only names and their readings will be
   deleted (D5).
3. Run the SQL; run the check file.
4. Website branch, then push to `main` after asking.
5. Rebuild the app; install on your phone; test; then staff phones.
Undo: website revert commit; `002_account_requests_undo.sql`; old APK (deleted names do
not come back).

## 11. Decisions (owner, 2026-12-16)

- D1 Reading conflict: **the card wins**; the phone number shows as "⚠ phone: 1312".
- D3 Approver: **Admin only**, enforced in Supabase.
- D5 Phone-only names (not on the website): **deleted when the new app syncs**, with
  their readings.
- D6 Adding: **removed** from the phone, including new names from Excel import.
- (Old D2 "rejected add" and F1 "duplicate add" are dropped: there are no adds now.)

## 12. Review findings

- F1 Wipe risk: a phone that never downloaded the website list has no linked names, so
  "delete all unlinked" would erase everything. Cleanup therefore runs only right after
  a successful download that returned subscribers, and only for that phone's barangays.
- F2 Approved delete while the phone has unsent readings for that person: removed
  without new deletion records, so no error stays on the Sync bar.
- F3 Readings are placed only by an Admin's browser on the **Municipal** page (where the
  cards live), when it opens and every 5 minutes, and only while no register card is open:
  the page keeps its own copy of the cards, so it re-reads them from storage first and never
  saves an old copy over another computer's changes. If saving fails, the readings are
  given back (claim undone) and tried again later.
- F4 History: the bell keeps decided requests (who, when, result); Supabase keeps all.
- F5 Website pushed before the SQL: the missing table (404) is ignored quietly.
- F6 Two phones ask to delete the same person: one pending request (unique index); the
  second phone just shows the same waiting mark.
- Still open: TEST ZZZ reached the website from a staff phone without any add feature.
  With adding removed, check that phone once anyway.

## NOT in scope

- Editing a name's details from the phone (website still wins).
- Push notifications to phones.
- Separate logins per staff member.
