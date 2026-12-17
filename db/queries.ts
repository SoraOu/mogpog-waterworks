import { getDb, SQL_NOW, SQL_UUID } from './schema';
import { Account, Barangay, Reading, ImportLog, StatusColor } from '../types';
import { billingStatus } from '../lib/billing';
import { scopeSql } from './scope';
import { logActivity } from './activity';
import { AccountChanges, queueAccountEdit } from './accountEdits';
import { lineToSheet, meterToSheet } from '../excel/format';

// --- Settings ------------------------------------------------------------
export function getSetting(key: string): string | null {
  const db = getDb();
  const row = db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
}

// --- Month helpers -------------------------------------------------------
export function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// --- Previous-reading model ----------------------------------------------
// Readings store the PRESENT value. "Previous" is not kept as a rolling number
// on the account; it is derived:
//   1. the present reading of the latest EARLIER month that has one, otherwise
//   2. the account's opening reading (accounts.previous_reading).
// This matches the official workbook, where each month's PAST is the previous
// month's PRESENT and only January's PAST is typed in.

// SQL fragment: derived previous for account alias `a`, for the month bound to
// its single `?` placeholder.
const DERIVED_PREVIOUS_SQL = `COALESCE(
  (SELECT r2.present_reading FROM readings r2
   WHERE r2.account_id = a.id AND r2.month < ? AND r2.present_reading IS NOT NULL
   ORDER BY r2.month DESC LIMIT 1),
  a.previous_reading
)`;

export function getPreviousReading(accountId: number, month: string): number | null {
  const db = getDb();
  const earlier = db.getFirstSync<{ present_reading: number }>(
    `SELECT present_reading FROM readings
     WHERE account_id = ? AND month < ? AND present_reading IS NOT NULL
     ORDER BY month DESC LIMIT 1`,
    [accountId, month]
  );
  if (earlier) return earlier.present_reading;

  const acc = db.getFirstSync<{ previous_reading: number | null }>(
    'SELECT previous_reading FROM accounts WHERE id = ?',
    [accountId]
  );
  return acc?.previous_reading ?? null;
}

/** Amount to store for a reading: the tariff amount, or null when there is nothing to bill. */
function amountToStore(
  accountId: number,
  consumption: number | null,
  presentReading: number | null,
  remark: string | null
): number | null {
  const db = getDb();
  const acc = db.getFirstSync<{ type: string }>('SELECT type FROM accounts WHERE id = ?', [accountId]);
  const bill = billingStatus(acc?.type, consumption, presentReading, remark);
  return bill.kind === 'amount' ? bill.amount : null;
}

// After a reading is saved/deleted (or the opening reading changes), the next
// later reading that has a present value must pick up its new previous value.
// Only that one row can change: later rows depend on present values, which are
// untouched. Pass '' to start from the beginning.
function rechainAfter(accountId: number, afterMonth: string): void {
  const db = getDb();
  const next = db.getFirstSync<{ id: number; month: string; present_reading: number; remark: string | null }>(
    `SELECT id, month, present_reading, remark FROM readings
     WHERE account_id = ? AND month > ? AND present_reading IS NOT NULL
     ORDER BY month ASC LIMIT 1`,
    [accountId, afterMonth]
  );
  if (!next) return;

  const prev = getPreviousReading(accountId, next.month);
  const consumption = prev !== null ? next.present_reading - prev : null;
  const amount = amountToStore(accountId, consumption, next.present_reading, next.remark);
  db.runSync('UPDATE readings SET previous_reading = ?, consumption = ?, amount = ? WHERE id = ?', [
    prev,
    consumption,
    amount,
    next.id,
  ]);
}

// --- Barangays -----------------------------------------------------------
export function getAllBarangays(): Barangay[] {
  const db = getDb();
  const month = currentMonth();

  const rows = db.getAllSync<{
    id: number;
    name: string;
    total: number;
    done: number;
    issues: number;
  }>(`
    SELECT
      b.id,
      b.name,
      COUNT(a.id) AS total,
      COUNT(r.id) AS done,
      SUM(
        CASE WHEN r.remark IN ('Blurred meter','No occupant','No reading')
        THEN 1 ELSE 0 END
      ) AS issues
    FROM barangays b
    LEFT JOIN accounts a ON a.barangay_id = b.id
    LEFT JOIN readings r ON r.account_id = a.id AND r.month = ?
    WHERE ${scopeSql()}
    GROUP BY b.id
    ORDER BY b.name
  `, [month]);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    totalAccounts: r.total,
    doneCount: r.done,
    issueCount: r.issues,
    pendingCount: r.total - r.done,
  }));
}

// --- Accounts ------------------------------------------------------------
function deriveStatus(remark: string | null, hasReading: boolean, consumption: number | null): StatusColor {
  if (!hasReading) return 'gray';
  if (remark === 'Blurred meter' || remark === 'No occupant' || remark === 'No reading') return 'orange';
  return 'green';
}

export type SortField = 'name' | 'status';
export type SortDir = 'asc' | 'desc';

interface AccountRow {
  id: number;
  barangay_id: number;
  barangay_name: string;
  subscriber_name: string;
  type: string;
  line_status: string;
  meter_status: string;
  year_last_payment: string | null;
  month_last_payment: string | null;
  remaining_balance: number | null;
  previous_reading: number | null; // opening reading
  remarks: string | null;
  web_id: string | null;
  delete_requested_at: string | null;
  derived_previous: number | null;
  remark: string | null; // this month's reading remark
  consumption: number | null;
  has_reading: number;
}

function mapAccount(r: AccountRow): Account {
  return {
    id: r.id,
    barangayId: r.barangay_id,
    barangayName: r.barangay_name,
    subscriberName: r.subscriber_name,
    type: r.type as Account['type'],
    lineStatus: r.line_status as Account['lineStatus'],
    meterStatus: r.meter_status as Account['meterStatus'],
    yearLastPayment: r.year_last_payment,
    monthLastPayment: r.month_last_payment,
    remainingBalance: r.remaining_balance,
    previousReading: r.derived_previous,
    openingReading: r.previous_reading,
    remarks: r.remarks,
    webId: r.web_id,
    deleteRequestedAt: r.delete_requested_at,
    currentMonthStatus: deriveStatus(r.remark, !!r.has_reading, r.consumption),
    currentMonthRemark: r.has_reading ? ((r.remark as Account['currentMonthRemark']) ?? null) : null,
  };
}

const ACCOUNT_SELECT = `
  SELECT
    a.*,
    b.name AS barangay_name,
    ${DERIVED_PREVIOUS_SQL} AS derived_previous,
    r.remark,
    r.consumption,
    CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END AS has_reading
  FROM accounts a
  JOIN barangays b ON b.id = a.barangay_id
  LEFT JOIN readings r ON r.account_id = a.id AND r.month = ?
`;

export function getAccountsByBarangay(
  barangayId: number,
  sortField: SortField = 'name',
  sortDir: SortDir = 'asc'
): Account[] {
  const db = getDb();
  const month = currentMonth();

  const orderClause =
    sortField === 'status'
      ? `has_reading ${sortDir}, a.subscriber_name ASC, a.id ASC`
      : `a.subscriber_name ${sortDir}, a.id ASC`;

  const rows = db.getAllSync<AccountRow>(
    `${ACCOUNT_SELECT}
     WHERE a.barangay_id = ? AND ${scopeSql()}
     ORDER BY ${orderClause}`,
    [month, month, barangayId]
  );

  return rows.map(mapAccount);
}

export function searchAllAccounts(query: string): Account[] {
  const db = getDb();
  const month = currentMonth();

  const rows = db.getAllSync<AccountRow>(
    `${ACCOUNT_SELECT}
     WHERE a.subscriber_name LIKE ? AND ${scopeSql()}
     ORDER BY a.subscriber_name ASC, a.id ASC`,
    [month, month, `%${query}%`]
  );

  return rows.map(mapAccount);
}

export function getAccount(accountId: number): Account | null {
  const db = getDb();
  const month = currentMonth();

  const row = db.getFirstSync<AccountRow>(
    `${ACCOUNT_SELECT}
     WHERE a.id = ?`,
    [month, month, accountId]
  );

  return row ? mapAccount(row) : null;
}

export function updateAccountStatus(accountId: number, lineStatus: string, meterStatus: string): void {
  const a = getDb().getFirstSync<{ subscriber_name: string; previous_reading: number | null }>(
    'SELECT subscriber_name, previous_reading FROM accounts WHERE id = ?',
    [accountId]
  );
  if (!a) return;
  // same path as the edit screen, so the change also goes to the website
  updateAccountDetails(accountId, {
    subscriberName: a.subscriber_name,
    lineStatus,
    meterStatus,
    previousReading: a.previous_reading,
  });
}

// `previousReading` here is the account's OPENING reading (used only for the
// first month that has no earlier reading). `remarks` is left alone when omitted.
// A name that is on the website also gets an edit queued for the website
// (db/accountEdits.ts; applied there without approval), and every edit is logged.
export function updateAccountDetails(accountId: number, params: {
  subscriberName: string;
  lineStatus: string;
  meterStatus: string;
  previousReading: number | null;
  remarks?: string | null;
}): void {
  const db = getDb();
  const old = db.getFirstSync<{
    subscriber_name: string;
    line_status: string;
    meter_status: string;
    previous_reading: number | null;
    remarks: string | null;
    web_id: string | null;
  }>(
    'SELECT subscriber_name, line_status, meter_status, previous_reading, remarks, web_id FROM accounts WHERE id = ?',
    [accountId]
  );
  if (!old) return;

  // What changed, in the website's words (its lists keep line / meter status in capitals)
  const changes: AccountChanges = {};
  if (old.subscriber_name !== params.subscriberName) {
    changes.name = { from: old.subscriber_name, to: params.subscriberName };
  }
  if (old.line_status !== params.lineStatus) {
    changes.line = { from: lineToSheet(old.line_status), to: lineToSheet(params.lineStatus) };
  }
  if (old.meter_status !== params.meterStatus) {
    changes.meter = { from: meterToSheet(old.meter_status), to: meterToSheet(params.meterStatus) };
  }
  if ((old.previous_reading ?? null) !== params.previousReading) {
    changes.opening = { from: old.previous_reading ?? null, to: params.previousReading };
  }
  if (params.remarks !== undefined && (old.remarks ?? null) !== params.remarks) {
    changes.remarks = { from: old.remarks ?? null, to: params.remarks };
  }
  if (!Object.keys(changes).length) return;

  db.withTransactionSync(() => {
    db.runSync(
      'UPDATE accounts SET subscriber_name = ?, line_status = ?, meter_status = ?, previous_reading = ? WHERE id = ?',
      [params.subscriberName, params.lineStatus, params.meterStatus, params.previousReading, accountId]
    );
    if (params.remarks !== undefined) {
      db.runSync('UPDATE accounts SET remarks = ? WHERE id = ?', [params.remarks, accountId]);
    }
    if (old.web_id) queueAccountEdit(accountId, old.web_id, changes);
  });

  if (changes.opening) {
    rechainAfter(accountId, '');
  }
  logActivity('account.edit', { accountId, details: { changes, onWebsite: !!old.web_id } });
}

export function deleteAccount(accountId: number): void {
  const db = getDb();
  db.runSync('DELETE FROM readings WHERE account_id = ?', [accountId]);
  db.runSync('DELETE FROM account_edits WHERE account_id = ?', [accountId]);
  db.runSync('DELETE FROM accounts WHERE id = ?', [accountId]);
}

/**
 * Remove an account and its readings from this phone only, without telling the
 * server (no sync_deletions rows): used when the website no longer has the
 * subscriber, or the Admin approved its delete request. Call inside a transaction
 * or alone.
 */
export function removeAccountLocally(accountId: number): void {
  const db = getDb();
  const uuids = db
    .getAllSync<{ uuid: string | null }>(
      'SELECT uuid FROM readings WHERE account_id = ? UNION ALL SELECT uuid FROM accounts WHERE id = ?',
      [accountId, accountId]
    )
    .map((r) => r.uuid)
    .filter((u): u is string => !!u);
  deleteAccount(accountId);
  for (const u of uuids) db.runSync('DELETE FROM sync_deletions WHERE uuid = ?', [u]);
}

/** Ask the website Admin to delete this subscriber. The name stays until the Admin approves. */
export function requestAccountDelete(accountId: number): void {
  const res = getDb().runSync(
    `UPDATE accounts SET delete_request_uuid = ${SQL_UUID}, delete_requested_at = ${SQL_NOW}, delete_request_sent = 0
     WHERE id = ? AND web_id IS NOT NULL AND delete_request_uuid IS NULL`,
    [accountId]
  );
  if (res.changes) logActivity('account.delete_request', { accountId });
}

/** Cancel a delete request. If the server already has it, it is withdrawn on the next Sync. */
export function cancelAccountDelete(accountId: number): void {
  const db = getDb();
  db.withTransactionSync(() => {
    const row = db.getFirstSync<{ u: string | null; sent: number }>(
      'SELECT delete_request_uuid AS u, delete_request_sent AS sent FROM accounts WHERE id = ?',
      [accountId]
    );
    if (row?.u && row.sent) db.runSync('INSERT OR IGNORE INTO request_withdrawals (uuid) VALUES (?)', [row.u]);
    db.runSync(
      `UPDATE accounts SET delete_request_uuid = NULL, delete_requested_at = NULL, delete_request_sent = 0 WHERE id = ?`,
      [accountId]
    );
  });
  logActivity('account.delete_cancel', { accountId });
}

export function getAllBarangayNames(): { id: number; name: string }[] {
  const db = getDb();
  return db.getAllSync<{ id: number; name: string }>(`SELECT b.id, b.name FROM barangays b WHERE ${scopeSql()} ORDER BY b.name`);
}

export function createBarangay(name: string): number {
  const db = getDb();
  db.runSync('INSERT OR IGNORE INTO barangays (name) VALUES (?)', [name]);
  const row = db.getFirstSync<{ id: number }>('SELECT id FROM barangays WHERE name = ?', [name]);
  return row!.id;
}

// --- Readings ------------------------------------------------------------
interface ReadingRow {
  id: number;
  account_id: number;
  month: string;
  previous_reading: number | null;
  present_reading: number | null;
  consumption: number | null;
  amount: number | null;
  remark: string | null;
  notes: string | null;
  recorded_by: string | null;
  date_recorded: string | null;
}

function mapReading(r: ReadingRow): Reading {
  return {
    id: r.id,
    accountId: r.account_id,
    month: r.month,
    previousReading: r.previous_reading,
    presentReading: r.present_reading,
    consumption: r.consumption,
    amount: r.amount,
    remark: r.remark as Reading['remark'],
    notes: r.notes,
    recordedBy: r.recorded_by,
    dateRecorded: r.date_recorded,
  };
}

export function getReadingsForAccount(accountId: number): Reading[] {
  const db = getDb();
  const rows = db.getAllSync<ReadingRow>(
    'SELECT * FROM readings WHERE account_id = ? ORDER BY month DESC',
    [accountId]
  );
  return rows.map(mapReading);
}

export function getReading(readingId: number): Reading | null {
  const db = getDb();
  const r = db.getFirstSync<ReadingRow>('SELECT * FROM readings WHERE id = ?', [readingId]);
  return r ? mapReading(r) : null;
}

// Saves (or replaces) the reading for an account + month. The caller should pass
// previousReading = getPreviousReading(accountId, month). Saving no longer
// overwrites the account's opening reading; instead the next later reading is
// re-chained so its previous/consumption stay correct.
export function saveReading(params: {
  accountId: number;
  month: string;
  previousReading: number | null;
  presentReading: number | null;
  consumption: number | null;
  remark: Reading['remark'];
  notes: string | null;
  recordedBy: string | null;
  dateRecorded?: string | null;
}, action?: string): void {
  const db = getDb();
  const now = params.dateRecorded ?? new Date().toISOString();
  const amount = amountToStore(params.accountId, params.consumption, params.presentReading, params.remark);
  const before = db.getFirstSync<{ present_reading: number | null; remark: string | null }>(
    'SELECT present_reading, remark FROM readings WHERE account_id = ? AND month = ?',
    [params.accountId, params.month]
  );

  db.runSync(`
    INSERT INTO readings (account_id, month, previous_reading, present_reading, consumption, amount, remark, notes, recorded_by, date_recorded)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, month) DO UPDATE SET
      previous_reading = excluded.previous_reading,
      present_reading = excluded.present_reading,
      consumption = excluded.consumption,
      amount = excluded.amount,
      remark = excluded.remark,
      notes = excluded.notes,
      recorded_by = excluded.recorded_by,
      date_recorded = excluded.date_recorded
  `, [
    params.accountId,
    params.month,
    params.previousReading,
    params.presentReading,
    params.consumption,
    amount,
    params.remark,
    params.notes,
    params.recordedBy,
    now,
  ]);

  rechainAfter(params.accountId, params.month);
  logActivity(action ?? (before ? 'reading.edit' : 'reading.save'), {
    accountId: params.accountId,
    details: {
      month: params.month,
      previous: params.previousReading,
      present: params.presentReading,
      consumption: params.consumption,
      amount,
      remark: params.remark,
      ...(before ? { before: { present: before.present_reading, remark: before.remark } } : {}),
    },
  });
}

export function deleteReading(accountId: number, month: string): void {
  const db = getDb();
  const before = db.getFirstSync<{ present_reading: number | null; remark: string | null }>(
    'SELECT present_reading, remark FROM readings WHERE account_id = ? AND month = ?',
    [accountId, month]
  );
  db.runSync('DELETE FROM readings WHERE account_id = ? AND month = ?', [accountId, month]);
  rechainAfter(accountId, month);
  if (before) {
    logActivity('reading.delete', {
      accountId,
      details: { month, present: before.present_reading, remark: before.remark },
    });
  }
}

export function markNoReading(accountId: number, month: string, recordedBy: string | null): void {
  saveReading({
    accountId,
    month,
    previousReading: getPreviousReading(accountId, month),
    presentReading: null,
    consumption: null,
    remark: 'No reading',
    notes: null,
    recordedBy,
  }, 'reading.no_reading');
}

// Years that have at least one saved reading (newest first), for the export year picker.
export function getReadingYears(): number[] {
  const db = getDb();
  const rows = db.getAllSync<{ y: string }>(
    'SELECT DISTINCT substr(month, 1, 4) AS y FROM readings ORDER BY y DESC'
  );
  return rows.map((r) => Number(r.y)).filter((y) => Number.isFinite(y));
}

// --- Import log ------------------------------------------------------------
export function logImport(filename: string, accountsLoaded: number, fileHash: string): void {
  const db = getDb();
  db.runSync(
    'INSERT INTO import_log (filename, imported_at, accounts_loaded, file_hash) VALUES (?, ?, ?, ?)',
    [filename, new Date().toISOString(), accountsLoaded, fileHash]
  );
  logActivity('import.run', { details: { filename, accounts: accountsLoaded } });
}

export function getImportLog(): ImportLog[] {
  const db = getDb();
  return db.getAllSync<ImportLog>(
    'SELECT id, filename, imported_at AS importedAt, accounts_loaded AS accountsLoaded FROM import_log ORDER BY imported_at DESC'
  );
}

export function isFileAlreadyImported(hash: string): boolean {
  const db = getDb();
  const row = db.getFirstSync<{ id: number }>(
    'SELECT id FROM import_log WHERE file_hash = ?', [hash]
  );
  return !!row;
}

// --- Export ----------------------------------------------------------------
// Everything the official workbook export needs, for one calendar year:
// one entry per account, with the 12 PRESENT readings and January's PAST.
// Months without a saved present reading are null (left blank in the sheet).
export interface ExportAccount {
  id: number;
  barangay: string;
  subscriberName: string;
  type: string;
  lineStatus: string;
  meterStatus: string;
  yearLastPayment: string | null;
  monthLastPayment: string | null;
  remainingBalance: number | null;
  remarks: string | null;
  januaryPast: number | null;
  present: (number | null)[]; // index 0 = January ... 11 = December
  /** Flat amount of each "Blurred meter" month (no PRESENT is saved for those), else null. */
  flatAmount: (number | null)[];
  /** The most recent month in the year that has a remark (reading notes), for the REMARKS cell. */
  monthRemark: { monthIndex: number; text: string } | null;
}

export function getAccountsForExport(year: number, barangayId?: number): ExportAccount[] {
  const db = getDb();
  const first = `${year}-01`;
  const last = `${year}-12`;

  const accParams: (string | number)[] = [first];
  let where = `WHERE ${scopeSql()}`;
  if (barangayId != null) {
    where += ' AND a.barangay_id = ?';
    accParams.push(barangayId);
  }

  const accounts = db.getAllSync<{
    id: number;
    barangay_name: string;
    subscriber_name: string;
    type: string;
    line_status: string;
    meter_status: string;
    year_last_payment: string | null;
    month_last_payment: string | null;
    remaining_balance: number | null;
    remarks: string | null;
    january_past: number | null;
  }>(`
    SELECT
      a.id, b.name AS barangay_name, a.subscriber_name, a.type, a.line_status, a.meter_status,
      a.year_last_payment, a.month_last_payment, a.remaining_balance, a.remarks,
      ${DERIVED_PREVIOUS_SQL} AS january_past
    FROM accounts a
    JOIN barangays b ON b.id = a.barangay_id
    ${where}
    ORDER BY b.name COLLATE NOCASE, a.subscriber_name COLLATE NOCASE, a.id
  `, accParams);

  const readParams: (string | number)[] = [first, last];
  let readWhere = '';
  if (barangayId != null) {
    readWhere = 'AND a.barangay_id = ?';
    readParams.push(barangayId);
  }
  const readings = db.getAllSync<{ account_id: number; month: string; present_reading: number }>(`
    SELECT r.account_id, r.month, r.present_reading
    FROM readings r
    JOIN accounts a ON a.id = r.account_id
    WHERE r.month >= ? AND r.month <= ? AND r.present_reading IS NOT NULL
    ${readWhere}
  `, readParams);

  const byAccount = new Map<number, (number | null)[]>();
  for (const r of readings) {
    const idx = parseInt(r.month.slice(5, 7), 10) - 1;
    if (idx < 0 || idx > 11) continue;
    let arr = byAccount.get(r.account_id);
    if (!arr) {
      arr = new Array<number | null>(12).fill(null);
      byAccount.set(r.account_id, arr);
    }
    arr[idx] = r.present_reading;
  }

  const flats = db.getAllSync<{ account_id: number; month: string; amount: number }>(`
    SELECT r.account_id, r.month, r.amount
    FROM readings r
    JOIN accounts a ON a.id = r.account_id
    WHERE r.month >= ? AND r.month <= ? AND r.remark = 'Blurred meter' AND r.amount IS NOT NULL
    ${readWhere}
  `, readParams);
  const flatByAccount = new Map<number, (number | null)[]>();
  for (const r of flats) {
    const idx = parseInt(r.month.slice(5, 7), 10) - 1;
    if (idx < 0 || idx > 11) continue;
    let arr = flatByAccount.get(r.account_id);
    if (!arr) {
      arr = new Array<number | null>(12).fill(null);
      flatByAccount.set(r.account_id, arr);
    }
    arr[idx] = r.amount;
  }

  const noteParams: (string | number)[] = [first, last];
  let noteWhere = '';
  if (barangayId != null) {
    noteWhere = 'AND a.barangay_id = ?';
    noteParams.push(barangayId);
  }
  const notes = db.getAllSync<{ account_id: number; month: string; notes: string }>(`
    SELECT r.account_id, r.month, r.notes
    FROM readings r
    JOIN accounts a ON a.id = r.account_id
    WHERE r.month >= ? AND r.month <= ? AND r.notes IS NOT NULL AND TRIM(r.notes) <> ''
    ${noteWhere}
    ORDER BY r.month ASC
  `, noteParams);
  const latestNote = new Map<number, { monthIndex: number; text: string }>();
  for (const n of notes) {
    const idx = parseInt(n.month.slice(5, 7), 10) - 1;
    if (idx < 0 || idx > 11) continue;
    latestNote.set(n.account_id, { monthIndex: idx, text: n.notes.trim() }); // ascending order: last one wins
  }

  return accounts.map((a) => ({
    id: a.id,
    barangay: a.barangay_name,
    subscriberName: a.subscriber_name,
    type: a.type,
    lineStatus: a.line_status,
    meterStatus: a.meter_status,
    yearLastPayment: a.year_last_payment,
    monthLastPayment: a.month_last_payment,
    remainingBalance: a.remaining_balance,
    remarks: a.remarks,
    januaryPast: a.january_past,
    present: byAccount.get(a.id) ?? new Array<number | null>(12).fill(null),
    flatAmount: flatByAccount.get(a.id) ?? new Array<number | null>(12).fill(null),
    monthRemark: latestNote.get(a.id) ?? null,
  }));
}

export function getAllBarangaysForExport(): { id: number; name: string }[] {
  const db = getDb();
  return db.getAllSync<{ id: number; name: string }>(`SELECT b.id, b.name FROM barangays b WHERE ${scopeSql()} ORDER BY b.name`);
}

// --- Stats ---------------------------------------------------------------
export function getOverallProgress(month: string): { total: number; done: number } {
  const db = getDb();
  const row = db.getFirstSync<{ total: number; done: number }>(`
    SELECT
      COUNT(a.id) AS total,
      COUNT(r.id) AS done
    FROM accounts a
    JOIN barangays b ON b.id = a.barangay_id
    LEFT JOIN readings r ON r.account_id = a.id AND r.month = ?
    WHERE ${scopeSql()}
  `, [month]);
  return row ?? { total: 0, done: 0 };
}
