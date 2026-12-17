// ---------------------------------------------------------------------------
// The activity log: every action on this phone, with the time it happened.
// Sent to the website's `activity_log` table on Sync (supabase/004_activity_log.sql);
// the website shows one log of all readers, each reader sees their own history
// on the phone (app/settings/history.tsx).
//
// logActivity() never throws: a failed log line must never stop the real work.
// Never put passwords, tokens or keys in `details`.
// ---------------------------------------------------------------------------
import { getDb, SQL_NOW, SQL_UUID } from './schema';

/** The server refuses `details` over 8000 bytes; keep well under it. */
const MAX_DETAILS = 6000;
/** Sent rows older than this are removed from the phone. */
const KEEP_DAYS = 90;

export interface LogRow {
  uuid: string;
  occurredAt: string;
  action: string;
  accountId: number | null;
  webId: string | null;
  subscriberName: string | null;
  barangay: string | null;
  /** JSON text */
  details: string;
  readerName: string | null;
  /** 0 = not sent yet, 1 = sent, 2 = refused by the server */
  sent: number;
}

function setting(key: string): string | null {
  return getDb().getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])?.value ?? null;
}

/** The signed-in account's id, read from the stored login (lib/auth.ts keeps it in settings). */
export function signedInUserId(): string | null {
  try {
    const raw = setting('auth_session');
    if (!raw) return null;
    const id = (JSON.parse(raw) as { user?: { id?: unknown } }).user?.id;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

/** A random id made once per install, so the website can tell phones apart. */
export function deviceId(): string {
  const db = getDb();
  const have = setting('device_id');
  if (have) return have;
  db.runSync(`INSERT OR IGNORE INTO settings (key, value) VALUES ('device_id', ${SQL_UUID})`);
  return setting('device_id') ?? '';
}

/**
 * Write one log line. `action` is `area.what` in lower case (e.g. reading.save);
 * the server refuses other shapes. Call BEFORE deleting an account, so its name is kept.
 */
export function logActivity(
  action: string,
  opts: { accountId?: number | null; details?: Record<string, unknown> } = {}
): void {
  try {
    const db = getDb();
    let webId: string | null = null;
    let name: string | null = null;
    let barangay: string | null = null;
    if (opts.accountId != null) {
      const a = db.getFirstSync<{ web_id: string | null; subscriber_name: string; brgy: string | null }>(
        `SELECT a.web_id, a.subscriber_name, b.name AS brgy
         FROM accounts a LEFT JOIN barangays b ON b.id = a.barangay_id WHERE a.id = ?`,
        [opts.accountId]
      );
      if (a) {
        webId = a.web_id;
        name = a.subscriber_name;
        barangay = a.brgy;
      }
    }
    let details = JSON.stringify(opts.details ?? {});
    if (details.length > MAX_DETAILS) details = JSON.stringify({ truncated: true });
    db.runSync(
      `INSERT INTO activity_log
         (uuid, occurred_at, action, account_id, web_id, subscriber_name, barangay, details, reader_name, user_id)
       VALUES (${SQL_UUID}, ${SQL_NOW}, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [action, opts.accountId ?? null, webId, name, barangay, details, setting('reader_name'), signedInUserId()]
    );
  } catch (e) {
    console.warn('[activity] could not log', action, e);
  }
}

const SELECT_ROW = `
  SELECT uuid, occurred_at AS occurredAt, action, account_id AS accountId, web_id AS webId,
         subscriber_name AS subscriberName, barangay, details, reader_name AS readerName, sent
  FROM activity_log`;

/** Rows to send with this login: its own rows, and rows logged while nobody was signed in. */
export function getUnsentLog(userId: string, limit: number): LogRow[] {
  return getDb().getAllSync<LogRow>(
    `${SELECT_ROW} WHERE sent = 0 AND (user_id = ? OR user_id IS NULL) ORDER BY occurred_at LIMIT ?`,
    [userId, limit]
  );
}

export function countUnsentLog(userId: string | null): number {
  if (!userId) return 0;
  return (
    getDb().getFirstSync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM activity_log WHERE sent = 0 AND (user_id = ? OR user_id IS NULL)',
      [userId]
    )?.n ?? 0
  );
}

/** state 1 = the server has them; 2 = the server refused them (kept on the phone, never resent). */
export function markLogSent(uuids: string[], state: 1 | 2): void {
  const db = getDb();
  db.withTransactionSync(() => {
    for (const u of uuids) db.runSync('UPDATE activity_log SET sent = ? WHERE uuid = ?', [state, u]);
  });
}

/** Remove sent rows older than 90 days, so the phone's database does not keep growing. */
export function cleanupLog(): void {
  getDb().runSync(
    `DELETE FROM activity_log WHERE sent <> 0 AND occurred_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    [`-${KEEP_DAYS} days`]
  );
}

/** "My history": this login's rows (and rows from while nobody was signed in), newest first. */
export function getHistory(userId: string | null, areas: string[] | null, limit = 300): LogRow[] {
  const where: string[] = ['(user_id = ? OR user_id IS NULL)'];
  const args: (string | number | null)[] = [userId];
  if (areas && areas.length) {
    where.push(`(${areas.map(() => 'action LIKE ?').join(' OR ')})`);
    for (const a of areas) args.push(`${a}.%`);
  }
  args.push(limit);
  return getDb().getAllSync<LogRow>(
    `${SELECT_ROW} WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC LIMIT ?`,
    args
  );
}
