// ---------------------------------------------------------------------------
// The outbox: what has changed on this phone and not been sent to the server.
// Rows are marked 'pending' by triggers in schema.ts (addSyncTracking); this
// file only reads that list and marks rows as sent.
// ---------------------------------------------------------------------------
import { getDb } from './schema';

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
  return { accounts, readings, deletions, notOnWebsite, total: accounts + readings + deletions };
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
