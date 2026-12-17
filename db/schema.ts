import * as SQLite from 'expo-sqlite';
import { billingStatus, computeAmount, DEFAULT_TARIFF, getTariff, parseTariff, setTariff, Tariff } from '../lib/billing';

let db: SQLite.SQLiteDatabase | null = null;

export function getDb(): SQLite.SQLiteDatabase {
  if (!db) {
    db = SQLite.openDatabaseSync('waterworks.db');
  }
  return db;
}

export function initDb(): void {
  const database = getDb();

  database.execSync(`
    CREATE TABLE IF NOT EXISTS barangays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barangay_id INTEGER NOT NULL,
      subscriber_name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'Residential',
      line_status TEXT NOT NULL DEFAULT 'Operational',
      meter_status TEXT NOT NULL DEFAULT 'In-service',
      year_last_payment TEXT,
      month_last_payment TEXT,
      remaining_balance REAL,
      previous_reading REAL,
      remarks TEXT,
      FOREIGN KEY (barangay_id) REFERENCES barangays(id)
    );

    CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      previous_reading REAL,
      present_reading REAL,
      consumption REAL,
      amount REAL,
      remark TEXT,
      notes TEXT,
      recorded_by TEXT,
      date_recorded TEXT,
      FOREIGN KEY (account_id) REFERENCES accounts(id),
      UNIQUE(account_id, month)
    );

    CREATE TABLE IF NOT EXISTS import_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      accounts_loaded INTEGER NOT NULL,
      file_hash TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Migration: add file_hash column to import_log for existing installs
  try {
    database.execSync(`ALTER TABLE import_log ADD COLUMN file_hash TEXT`);
  } catch {
    // column already exists, ignore
  }

  // Migration: the amount billed is saved with each reading
  try {
    database.execSync(`ALTER TABLE readings ADD COLUMN amount REAL`);
  } catch {
    // column already exists, ignore
  }

  // Migration: free-text account remarks (the REMARKS column of the official workbook)
  try {
    database.execSync(`ALTER TABLE accounts ADD COLUMN remarks TEXT`);
  } catch {
    // column already exists, ignore
  }

  // Migration: two subscribers may legitimately share a name (the official
  // workbook has such pairs), so name can no longer be a unique key. Account
  // `id` is the identity. Drop the old unique index if an earlier version
  // created it, and keep a plain (non-unique) index for fast name lookups.
  try {
    database.execSync(`DROP INDEX IF EXISTS idx_accounts_barangay_name`);
  } catch {
    console.warn('[initDb] Could not drop idx_accounts_barangay_name');
  }
  try {
    database.execSync(`
      CREATE INDEX IF NOT EXISTS idx_accounts_barangay_name_lookup
      ON accounts (barangay_id, subscriber_name);
    `);
  } catch {
    console.warn('[initDb] Could not create lookup index on accounts');
  }

  // Migration (runs once): readings now store PRESENT only and "previous" is
  // derived from the earlier month. accounts.previous_reading therefore means
  // "opening reading" (used only when an account has no earlier reading).
  // Before this change it was overwritten with the latest present reading on
  // every save, so restore it from the earliest saved reading's own previous
  // value, where one exists.
  try {
    const done = database.getFirstSync<{ value: string }>(
      `SELECT value FROM settings WHERE key = 'migrated_opening_reading_v1'`
    );
    if (!done) {
      database.execSync(`
        UPDATE accounts
        SET previous_reading = (
          SELECT r.previous_reading
          FROM readings r
          WHERE r.account_id = accounts.id
          ORDER BY r.month ASC
          LIMIT 1
        )
        WHERE (
          SELECT r.previous_reading
          FROM readings r
          WHERE r.account_id = accounts.id
          ORDER BY r.month ASC
          LIMIT 1
        ) IS NOT NULL;
      `);
      database.runSync(
        `INSERT OR REPLACE INTO settings (key, value) VALUES ('migrated_opening_reading_v1', '1')`
      );
    }
  } catch {
    console.warn('[initDb] Opening-reading migration failed; will retry on next launch');
  }

  // Migration (runs once): fill in the amount for readings saved before billing existed.
  try {
    const done = database.getFirstSync<{ value: string }>(
      `SELECT value FROM settings WHERE key = 'migrated_amount_v1'`
    );
    if (!done) {
      const rows = database.getAllSync<{ id: number; consumption: number; type: string }>(
        `SELECT r.id, r.consumption, a.type
         FROM readings r JOIN accounts a ON a.id = r.account_id
         WHERE r.amount IS NULL AND r.consumption IS NOT NULL AND r.consumption >= 0`
      );
      database.withTransactionSync(() => {
        for (const r of rows) {
          const amount = computeAmount(r.type, r.consumption);
          if (amount !== null) database.runSync('UPDATE readings SET amount = ? WHERE id = ?', [amount, r.id]);
        }
        database.runSync(
          `INSERT OR REPLACE INTO settings (key, value) VALUES ('migrated_amount_v1', '1')`
        );
      });
    }
  } catch {
    console.warn('[initDb] Amount backfill failed; will retry on next launch');
  }

  // Migration (runs once): readings remarked "Blurred meter" are billed the flat minimum.
  try {
    const done = database.getFirstSync<{ value: string }>(
      `SELECT value FROM settings WHERE key = 'migrated_blurred_amount_v1'`
    );
    if (!done) {
      const rows = database.getAllSync<{ id: number; type: string }>(
        `SELECT r.id, a.type
         FROM readings r JOIN accounts a ON a.id = r.account_id
         WHERE r.remark = 'Blurred meter'`
      );
      database.withTransactionSync(() => {
        for (const r of rows) {
          const bill = billingStatus(r.type, null, null, 'Blurred meter');
          if (bill.kind === 'amount') database.runSync('UPDATE readings SET amount = ? WHERE id = ?', [bill.amount, r.id]);
        }
        database.runSync(
          `INSERT OR REPLACE INTO settings (key, value) VALUES ('migrated_blurred_amount_v1', '1')`
        );
      });
    }
  } catch {
    console.warn('[initDb] Blurred-meter amount backfill failed; will retry on next launch');
  }

  // The admin website's own id for the subscriber (wm_municipal_v1 record id),
  // set when the account is downloaded from the website. Not unique-by-name.
  try {
    database.execSync(`ALTER TABLE accounts ADD COLUMN web_id TEXT`);
  } catch {
    // column already exists, ignore
  }
  try {
    database.execSync(`CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_web_id ON accounts (web_id) WHERE web_id IS NOT NULL`);
  } catch {
    console.warn('[initDb] Could not create the web_id index');
  }

  // Delete requests (supabase/002_account_requests.sql). Deleting a name that is
  // on the website only marks it here; the website Admin approves or rejects.
  //   delete_request_uuid   the request's id (also its id on the server)
  //   delete_requested_at   when the reader asked
  //   delete_request_sent   0 = not sent yet, 1 = the server has it
  // request_withdrawals: requests the reader cancelled after sending, to tell the server.
  // These are not data columns, so changing them does not mark the account 'pending'.
  for (const col of ['delete_request_uuid TEXT', 'delete_requested_at TEXT', 'delete_request_sent INTEGER NOT NULL DEFAULT 0']) {
    try {
      database.execSync(`ALTER TABLE accounts ADD COLUMN ${col}`);
    } catch {
      // column already exists, ignore
    }
  }
  try {
    database.execSync(`CREATE TABLE IF NOT EXISTS request_withdrawals (uuid TEXT PRIMARY KEY)`);
  } catch {
    console.warn('[initDb] Could not create request_withdrawals');
  }

  // Account detail edits and the activity log (supabase/004_activity_log.sql).
  // account_edits: an edit of a website name, made on this phone, waiting to be
  //   sent (sent = 0) or waiting for the website to apply it (sent = 1). The row
  //   is removed once the website has applied or skipped it. Until then the
  //   download does not overwrite the edited fields (db/websiteImport.ts).
  //   changes: JSON {field: {from, to}}, fields name/line/meter/remarks/opening,
  //   line and meter in the website's words (lineToSheet / meterToSheet).
  // activity_log: every action on this phone, sent to the website on Sync.
  //   sent: 0 = not sent yet, 1 = sent, 2 = refused by the server (kept here only).
  //   user_id: the account signed in when it happened (only sent with that login).
  // Neither table has sync triggers: they are their own outbox.
  try {
    database.execSync(`
      CREATE TABLE IF NOT EXISTS account_edits (
        uuid TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL,
        web_id TEXT NOT NULL,
        changes TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        sent INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_account_edits_account ON account_edits (account_id);

      CREATE TABLE IF NOT EXISTS activity_log (
        uuid TEXT PRIMARY KEY,
        occurred_at TEXT NOT NULL,
        action TEXT NOT NULL,
        account_id INTEGER,
        web_id TEXT,
        subscriber_name TEXT,
        barangay TEXT,
        details TEXT NOT NULL DEFAULT '{}',
        reader_name TEXT,
        user_id TEXT,
        sent INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_activity_log_occurred ON activity_log (occurred_at);
      CREATE INDEX IF NOT EXISTS idx_activity_log_sent ON activity_log (sent, user_id);
    `);
  } catch (e) {
    console.warn('[initDb] Could not create account_edits / activity_log', e);
  }
  // account_edits.user_id: the login that made the edit; it is sent only with that
  // login (another reader may not have the barangay). NULL = made before this column.
  try {
    database.execSync(`ALTER TABLE account_edits ADD COLUMN user_id TEXT`);
  } catch {
    // column already exists, ignore
  }

  addSyncTracking(database);

  // After the sync triggers exist, so recalculated amounts are marked to be sent.
  applyStoredTariff(database);
}

// ---------------------------------------------------------------------------
// Tariff: stored in settings ('tariff', same shape as the website's
// wm_tariff_v1; missing = the website's defaults). 'tariff_applied' is the
// tariff the saved amounts were calculated with. When the two differ, every
// reading's amount is recalculated with the new tariff.
// ---------------------------------------------------------------------------

function readSetting(database: SQLite.SQLiteDatabase, key: string): string | null {
  return database.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])?.value ?? null;
}

function applyStoredTariff(database: SQLite.SQLiteDatabase): void {
  try {
    const stored = readSetting(database, 'tariff');
    let raw: unknown = null;
    try {
      raw = stored ? JSON.parse(stored) : null;
    } catch {
      console.warn('[initDb] Stored tariff is not valid JSON; using the defaults');
    }
    setTariff(parseTariff(raw ?? DEFAULT_TARIFF));
    recalculateIfTariffChanged(database);
  } catch (e) {
    console.warn('[initDb] Tariff setup failed; will retry on next launch', e);
  }
}

function recalculateIfTariffChanged(database: SQLite.SQLiteDatabase): void {
  const now = JSON.stringify(getTariff());
  if (readSetting(database, 'tariff_applied') === now) return;
  const rows = database.getAllSync<{
    id: number; type: string; consumption: number | null; present_reading: number | null; remark: string | null; amount: number | null;
  }>(`SELECT r.id, a.type, r.consumption, r.present_reading, r.remark, r.amount
      FROM readings r JOIN accounts a ON a.id = r.account_id`);
  database.withTransactionSync(() => {
    for (const r of rows) {
      const bill = billingStatus(r.type, r.consumption, r.present_reading, r.remark);
      const amount = bill.kind === 'amount' ? bill.amount : null;
      if (amount !== r.amount) database.runSync('UPDATE readings SET amount = ? WHERE id = ?', [amount, r.id]);
    }
    database.runSync(`INSERT OR REPLACE INTO settings (key, value) VALUES ('tariff_applied', ?)`, [now]);
  });
}

/**
 * Store a new tariff (e.g. downloaded from the website), use it from now on,
 * and recalculate every saved reading with it.
 */
export function saveTariff(t: Tariff): void {
  const database = getDb();
  const parsed = parseTariff(t);
  database.runSync(`INSERT OR REPLACE INTO settings (key, value) VALUES ('tariff', ?)`, [JSON.stringify(parsed)]);
  setTariff(parsed);
  recalculateIfTariffChanged(database);
}

// ---------------------------------------------------------------------------
// Offline sync groundwork.
//
// * Every account and reading gets a `uuid`: a random ID that never changes and
//   that the server will use. The local integer `id` stays the app's own key.
// * `sync_status` is 'pending' (changed on the phone, not sent yet) or 'synced'.
//   `updated_at` is the time of the last change (UTC, ISO 8601).
// * Deleted rows that had a uuid are written to `sync_deletions`, so the server
//   can be told about them later.
//
// All of this is done by triggers inside SQLite, so every write in the app
// (screens, import, re-chaining) is tracked without changing that code.
// Only real data changes mark a row 'pending'; setting sync_status/updated_at
// alone (what the sync code will do) does not.
// Additive only: no existing column or row is changed except to fill the new columns.
// ---------------------------------------------------------------------------

/** A random version-4 UUID, generated by SQLite (evaluated once per row). */
export const SQL_UUID = `lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
  substr(lower(hex(randomblob(2))), 2) || '-' ||
  substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' ||
  lower(hex(randomblob(6)))`;

export const SQL_NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/** Columns whose change means the row must be sent again. */
const ACCOUNT_DATA_COLUMNS = [
  'barangay_id', 'subscriber_name', 'type', 'line_status', 'meter_status',
  'year_last_payment', 'month_last_payment', 'remaining_balance', 'previous_reading', 'remarks',
];
const READING_DATA_COLUMNS = [
  'account_id', 'month', 'previous_reading', 'present_reading', 'consumption',
  'amount', 'remark', 'notes', 'recorded_by', 'date_recorded',
];

const changed = (cols: string[]) => cols.map((c) => `OLD.${c} IS NOT NEW.${c}`).join(' OR ');

function addSyncTracking(database: SQLite.SQLiteDatabase): void {
  for (const table of ['accounts', 'readings']) {
    for (const col of ['uuid TEXT', "sync_status TEXT NOT NULL DEFAULT 'pending'", 'updated_at TEXT']) {
      try {
        database.execSync(`ALTER TABLE ${table} ADD COLUMN ${col}`);
      } catch {
        // column already exists, ignore
      }
    }
  }

  try {
    database.execSync(`
      CREATE TABLE IF NOT EXISTS sync_deletions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity TEXT NOT NULL,
        uuid TEXT NOT NULL,
        deleted_at TEXT NOT NULL
      );
    `);

    // Existing rows (and any row a trigger somehow missed) get their uuid and time now.
    database.withTransactionSync(() => {
      for (const table of ['accounts', 'readings']) {
        database.execSync(`UPDATE ${table} SET uuid = ${SQL_UUID} WHERE uuid IS NULL`);
        database.execSync(`UPDATE ${table} SET updated_at = ${SQL_NOW} WHERE updated_at IS NULL`);
      }
    });

    database.execSync(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_uuid ON accounts (uuid);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_readings_uuid ON readings (uuid);
      CREATE INDEX IF NOT EXISTS idx_accounts_sync_status ON accounts (sync_status);
      CREATE INDEX IF NOT EXISTS idx_readings_sync_status ON readings (sync_status);
    `);

    const tables: [string, string, string[]][] = [
      ['accounts', 'account', ACCOUNT_DATA_COLUMNS],
      ['readings', 'reading', READING_DATA_COLUMNS],
    ];
    for (const [table, entity, cols] of tables) {
      database.execSync(`
        CREATE TRIGGER IF NOT EXISTS trg_${table}_sync_insert
        AFTER INSERT ON ${table}
        BEGIN
          UPDATE ${table}
          SET uuid = COALESCE(NEW.uuid, ${SQL_UUID}),
              sync_status = 'pending',
              updated_at = ${SQL_NOW}
          WHERE id = NEW.id;
        END;

        CREATE TRIGGER IF NOT EXISTS trg_${table}_sync_update
        AFTER UPDATE ON ${table}
        WHEN ${changed(cols)}
        BEGIN
          UPDATE ${table}
          SET sync_status = 'pending',
              updated_at = ${SQL_NOW}
          WHERE id = NEW.id;
        END;

        CREATE TRIGGER IF NOT EXISTS trg_${table}_sync_delete
        AFTER DELETE ON ${table}
        WHEN OLD.uuid IS NOT NULL
        BEGIN
          INSERT INTO sync_deletions (entity, uuid, deleted_at)
          VALUES ('${entity}', OLD.uuid, ${SQL_NOW});
        END;
      `);
    }
  } catch (e) {
    console.warn('[initDb] Sync tracking setup failed; will retry on next launch', e);
  }
}
