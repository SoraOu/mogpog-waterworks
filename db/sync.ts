// ---------------------------------------------------------------------------
// The outbox: what has changed on this phone and not been sent to the server.
// Rows are marked 'pending' by triggers in schema.ts (addSyncTracking); this
// file only reads that list and marks rows as sent.
// ---------------------------------------------------------------------------
import { getDb } from './schema';
import { removeAccountLocally } from './queries';

export interface PendingAccount {
  uuid: string;
  barangay: string;
  subscriberName: string;
  type: string;
  lineStatus: string;
  meterStatus: string;
  yearLastPayment: string | null;
  monthLastPayment: string | null;
  remainingBalance: number | null;
  openingReading: number | null;
  remarks: string | null;
  updatedAt: string;
}

export interface PendingReading {
  uuid: string;
  accountUuid: string;
  /** The subscriber's id on the website; null = the account is only on this phone. */
  webId: string | null;
  month: string;
  previousReading: number | null;
  presentReading: number | null;
  consumption: number | null;
  amount: number | null;
  remark: string | null;
  notes: string | null;
  recordedBy: string | null;
  dateRecorded: string | null;
  updatedAt: string;
}

export interface PendingDeletion {
  id: number;
  entity: 'account' | 'reading';
  uuid: string;
  deletedAt: string;
}

export interface Outbox {
  accounts: PendingAccount[];
  readings: PendingReading[];
  deletions: PendingDeletion[];
}

/**
 * Number of changes waiting to be sent (for the "X not sent yet" line).
 * `notOnWebsite`: pending readings of accounts that are not on the website
 * (added on this phone only); they cannot be sent until the office adds the subscriber.
 */
export function countUnsent(): {
  accounts: number;
  readings: number;
  deletions: number;
  notOnWebsite: number;
  /** Delete requests and cancellations not sent yet. */
  requests: number;
  /** Names marked "Delete waiting" (sent or not). */
  waitingDeletes: number;
  /** Account edits not sent yet. */
  edits: number;
  total: number;
} {
  const db = getDb();
  const n = (sql: string) => db.getFirstSync<{ n: number }>(sql)?.n ?? 0;
  const accounts = n(`SELECT COUNT(*) AS n FROM accounts WHERE sync_status = 'pending'`);
  const readings = n(`SELECT COUNT(*) AS n FROM readings WHERE sync_status = 'pending'`);
  const deletions = n(`SELECT COUNT(*) AS n FROM sync_deletions`);
  const notOnWebsite = n(`
    SELECT COUNT(*) AS n FROM readings r JOIN accounts a ON a.id = r.account_id
    WHERE r.sync_status = 'pending' AND a.web_id IS NULL`);
  const requests =
    n(`SELECT COUNT(*) AS n FROM accounts WHERE delete_request_uuid IS NOT NULL AND delete_request_sent = 0`) +
    n(`SELECT COUNT(*) AS n FROM request_withdrawals`);
  const waitingDeletes = n(`SELECT COUNT(*) AS n FROM accounts WHERE delete_request_uuid IS NOT NULL`);
  // account edits not sent yet (db/accountEdits.ts); the account rows they belong to
  // are already counted in `accounts` until the edit is sent, so not added to the total
  const edits = n(`SELECT COUNT(*) AS n FROM account_edits WHERE sent = 0`);
  return {
    accounts, readings, deletions, notOnWebsite, requests, waitingDeletes, edits,
    total: accounts + readings + deletions + requests,
  };
}

/** Everything waiting to be sent. Accounts come first so a reading's account is known to the server. */
export function getOutbox(): Outbox {
  const db = getDb();
  const accounts = db.getAllSync<PendingAccount>(`
    SELECT a.uuid, b.name AS barangay, a.subscriber_name AS subscriberName, a.type,
           a.line_status AS lineStatus, a.meter_status AS meterStatus,
           a.year_last_payment AS yearLastPayment, a.month_last_payment AS monthLastPayment,
           a.remaining_balance AS remainingBalance, a.previous_reading AS openingReading,
           a.remarks, a.updated_at AS updatedAt
    FROM accounts a JOIN barangays b ON b.id = a.barangay_id
    WHERE a.sync_status = 'pending'
    ORDER BY a.updated_at`);
  const readings = db.getAllSync<PendingReading>(`
    SELECT r.uuid, a.uuid AS accountUuid, a.web_id AS webId, r.month,
           r.previous_reading AS previousReading, r.present_reading AS presentReading,
           r.consumption, r.amount, r.remark, r.notes,
           r.recorded_by AS recordedBy, r.date_recorded AS dateRecorded, r.updated_at AS updatedAt
    FROM readings r JOIN accounts a ON a.id = r.account_id
    WHERE r.sync_status = 'pending'
    ORDER BY r.updated_at`);
  const deletions = db.getAllSync<PendingDeletion>(`
    SELECT id, entity, uuid, deleted_at AS deletedAt FROM sync_deletions ORDER BY id`);
  return { accounts, readings, deletions };
}

/**
 * Mark what the server accepted as sent. A row is only marked 'synced' when it
 * has not changed since it was read from the outbox (same updated_at), so an
 * edit made while an upload was running is sent next time instead of being lost.
 */
export function markSent(sent: {
  accounts: { uuid: string; updatedAt: string }[];
  readings: { uuid: string; updatedAt: string }[];
  deletionIds: number[];
}): void {
  const db = getDb();
  db.withTransactionSync(() => {
    for (const a of sent.accounts) {
      db.runSync(`UPDATE accounts SET sync_status = 'synced' WHERE uuid = ? AND updated_at = ?`, [a.uuid, a.updatedAt]);
    }
    for (const r of sent.readings) {
      db.runSync(`UPDATE readings SET sync_status = 'synced' WHERE uuid = ? AND updated_at = ?`, [r.uuid, r.updatedAt]);
    }
    for (const id of sent.deletionIds) {
      db.runSync(`DELETE FROM sync_deletions WHERE id = ?`, [id]);
    }
  });
}

// ---------------------------------------------------------------------------
// Delete requests (supabase/002_account_requests.sql).
//
//   Delete tapped ─▶ marked (sent = 0) ─Sync─▶ server has it (sent = 1)
//                         │                          │ next Syncs: read its status
//          Cancel ◀───────┘ (if sent: withdrawn      ├─ approved ─▶ name removed here
//                           on the next Sync)        ├─ rejected ─▶ mark cleared, "office kept"
//                                                    └─ pending  ─▶ wait
// ---------------------------------------------------------------------------

export interface DeleteRequest {
  accountId: number;
  uuid: string;
  webId: string;
  name: string;
  requestedAt: string;
  sent: boolean;
}

/** A request as the server has it. */
export interface ServerRequest {
  uuid: string;
  web_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  decided_at: string | null;
}

export function getDeleteRequests(): { requests: DeleteRequest[]; withdrawals: string[] } {
  const db = getDb();
  const requests = db
    .getAllSync<{ accountId: number; uuid: string; webId: string; name: string; requestedAt: string; sent: number }>(`
      SELECT id AS accountId, delete_request_uuid AS uuid, web_id AS webId, subscriber_name AS name,
             delete_requested_at AS requestedAt, delete_request_sent AS sent
      FROM accounts WHERE delete_request_uuid IS NOT NULL AND web_id IS NOT NULL`)
    .map((r) => ({ ...r, sent: !!r.sent }));
  const withdrawals = db.getAllSync<{ uuid: string }>('SELECT uuid FROM request_withdrawals').map((r) => r.uuid);
  return { requests, withdrawals };
}

/** The server has these requests now (or a waiting one from another phone for the same person). */
export function markRequestsSent(uuids: string[]): void {
  const db = getDb();
  for (const u of uuids) db.runSync('UPDATE accounts SET delete_request_sent = 1 WHERE delete_request_uuid = ?', [u]);
}

export function markWithdrawalsSent(uuids: string[]): void {
  const db = getDb();
  for (const u of uuids) db.runSync('DELETE FROM request_withdrawals WHERE uuid = ?', [u]);
}

/** The subscribers of these requests are no longer on the website: remove them here. */
export function removeRequestedAccounts(uuids: string[]): void {
  const db = getDb();
  db.withTransactionSync(() => {
    for (const u of uuids) {
      const id = db.getFirstSync<{ id: number }>('SELECT id FROM accounts WHERE delete_request_uuid = ?', [u])?.id;
      if (id !== undefined) removeAccountLocally(id);
    }
  });
}

/**
 * Apply what the server says about the sent requests (all rows for their subscribers).
 * Returns the names the office decided to keep, for a message.
 */
export function applyRequestStatuses(rows: ServerRequest[]): { removed: number; kept: string[] } {
  const db = getDb();
  const kept: string[] = [];
  let removed = 0;
  const sent = getDeleteRequests().requests.filter((r) => r.sent);
  db.withTransactionSync(() => {
    for (const r of sent) {
      const forPerson = rows.filter((x) => x.web_id === r.webId);
      const mine = forPerson.find((x) => x.uuid === r.uuid);
      const clear = () =>
        db.runSync(
          `UPDATE accounts SET delete_request_uuid = NULL, delete_requested_at = NULL, delete_request_sent = 0 WHERE id = ?`,
          [r.accountId]
        );
      if (forPerson.some((x) => x.status === 'approved')) {
        removeAccountLocally(r.accountId);
        removed++;
      } else if (mine) {
        if (mine.status === 'rejected') {
          clear();
          kept.push(r.name);
        } else if (mine.status === 'withdrawn') {
          clear();
        } // pending: wait
      } else if (forPerson.some((x) => x.status === 'pending')) {
        // another phone's request for the same person is waiting: wait with it
      } else if (forPerson.some((x) => x.status === 'rejected' && x.decided_at && x.decided_at >= r.requestedAt)) {
        clear();
        kept.push(r.name);
      } else {
        // the server has nothing for it: send it again
        db.runSync('UPDATE accounts SET delete_request_sent = 0 WHERE id = ?', [r.accountId]);
      }
    }
  });
  return { removed, kept };
}
