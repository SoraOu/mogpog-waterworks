// ---------------------------------------------------------------------------
// Account detail edits made on this phone, for the website
// (supabase/004_activity_log.sql, table subscriber_edits). No Admin approval:
// an Admin's browser applies them to the website's lists automatically.
//
//   Edit saved ─▶ row here (sent = 0) ─Sync─▶ server has it (sent = 1)
//                                                 │ next Syncs: read its status
//                                                 ├─ applied / skipped ─▶ row removed
//                                                 └─ pending ─▶ wait
//
// While a row is here, the download keeps the phone's value of the edited fields
// (db/websiteImport.ts), so the website cannot put the old value back before it
// has applied the edit.
// ---------------------------------------------------------------------------
import { getDb, SQL_NOW, SQL_UUID } from './schema';
import { signedInUserId } from './activity';

export type EditField = 'name' | 'line' | 'meter' | 'remarks' | 'opening';
export type EditValue = string | number | null;
export type AccountChanges = Partial<Record<EditField, { from: EditValue; to: EditValue }>>;

export interface PendingEdit {
  uuid: string;
  accountId: number;
  webId: string;
  changes: AccountChanges;
  occurredAt: string;
  sent: boolean;
}

/** Queue an edit of a website name. Call inside the transaction that changes the account. */
export function queueAccountEdit(accountId: number, webId: string, changes: AccountChanges): void {
  if (!Object.keys(changes).length) return;
  getDb().runSync(
    `INSERT INTO account_edits (uuid, account_id, web_id, changes, occurred_at, sent, user_id)
     VALUES (${SQL_UUID}, ?, ?, ?, ${SQL_NOW}, 0, ?)`,
    [accountId, webId, JSON.stringify(changes), signedInUserId()]
  );
}

function parse(changes: string): AccountChanges {
  try {
    const c = JSON.parse(changes);
    return c && typeof c === 'object' ? (c as AccountChanges) : {};
  } catch {
    return {};
  }
}

/**
 * All waiting edits, or with `userId` only those this login may send and check:
 * its own, and edits made before edits remembered their login (user_id NULL).
 */
export function getAccountEdits(userId?: string): PendingEdit[] {
  const mine = userId !== undefined;
  return getDb()
    .getAllSync<{ uuid: string; accountId: number; webId: string; changes: string; occurredAt: string; sent: number }>(
      `SELECT uuid, account_id AS accountId, web_id AS webId, changes, occurred_at AS occurredAt, sent
       FROM account_edits ${mine ? 'WHERE user_id = ? OR user_id IS NULL' : ''} ORDER BY occurred_at`,
      mine ? [userId] : []
    )
    .map((r) => ({ ...r, changes: parse(r.changes), sent: !!r.sent }));
}

export function countUnsentEdits(): number {
  return getDb().getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM account_edits WHERE sent = 0')?.n ?? 0;
}

/** The server has these edits now. */
export function markEditsSent(uuids: string[]): void {
  const db = getDb();
  db.withTransactionSync(() => {
    for (const u of uuids) db.runSync('UPDATE account_edits SET sent = 1 WHERE uuid = ?', [u]);
  });
}

/** Applied or skipped by the website, or refused: nothing more to do. */
export function finishEdits(uuids: string[]): void {
  const db = getDb();
  db.withTransactionSync(() => {
    for (const u of uuids) db.runSync('DELETE FROM account_edits WHERE uuid = ?', [u]);
  });
}

/** Fields per account that still have an edit waiting (the download must not overwrite them). */
export function protectedFields(): Map<number, Set<EditField>> {
  const out = new Map<number, Set<EditField>>();
  for (const e of getAccountEdits()) {
    const set = out.get(e.accountId) ?? new Set<EditField>();
    for (const f of Object.keys(e.changes) as EditField[]) set.add(f);
    out.set(e.accountId, set);
  }
  return out;
}

/** For the account screen: the fields of this account still waiting for the website. */
export function waitingEditFields(accountId: number): EditField[] {
  return [...(protectedFields().get(accountId) ?? [])];
}

/**
 * Accounts are not uploaded (the website owns subscriber details); their changes
 * travel as edits. Mark accounts 'synced' once no edit of theirs is waiting to be
 * sent, so the "not sent yet" count is right. Phone-only accounts (no web_id) have
 * nothing to send and are marked too, as before.
 */
export function markAccountsCarried(): void {
  getDb().runSync(
    `UPDATE accounts SET sync_status = 'synced'
     WHERE sync_status = 'pending' AND id NOT IN (SELECT account_id FROM account_edits WHERE sent = 0)`
  );
}
