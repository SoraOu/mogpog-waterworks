// ---------------------------------------------------------------------------
// Merging the admin website's data into the phone (one transaction).
//
// Sources (admin-system, Supabase app_data):
//   wm_municipal_v1  subscriber list: [{ id, brgy, name, type, line, meter,
//                    year, month, balance, remarks, ... }]
//   wm_cards_v1      register cards by subscriber id: { [id]: { initial,
//                    years: { "2026": { rows: [12 x { pv, pr, rem, ... }] } } } }
//
// Rules (decided 2026-12-16):
//   * Only the signed-in account's barangays (readers) or all (admin).
//   * Subscriber details: the WEBSITE WINS, blanks included.
//   * Matching: the website id (accounts.web_id); the first time, the same
//     barangay + same name of an account not yet linked; otherwise a new account.
//   * Readings from the register cards only FILL months the phone has no
//     reading for. Readings saved on the phone are never overwritten.
//   * Nothing is deleted: a subscriber removed on the website stays on the phone.
//   * What came from the website is marked 'synced' (it is already there).
// ---------------------------------------------------------------------------
import { getDb } from './schema';
import { rechainAccount } from './officialImport';
import { brgyKey, inScope } from './scope';
import { MONTH_NAMES, monthNumber, norm, sheetToLine, sheetToMeter, sheetToType, squash } from '../excel/format';

export interface WebsiteImportResult {
  created: number;
  updated: number;
  readingsAdded: number;
  barangaysCreated: number;
  /** Subscribers outside the account's barangays (not downloaded). */
  skipped: number;
}

type Rec = Record<string, unknown>;

/** The website's number reading (num in js/card.js): "1,234" -> 1234, blank -> null. */
function num(v: unknown): number | null {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return isFinite(n) ? n : null;
}

const text = (v: unknown): string | null => {
  const s = squash(v);
  return s === '' ? null : s;
};

interface CardRow {
  month: string; // YYYY-MM
  pv: number | null;
  pr: number | null;
  rem: string | null;
}

function cardRows(card: unknown): { initial: number | null; rows: CardRow[] } {
  const c = (card && typeof card === 'object' ? card : {}) as Rec;
  const years = (c.years && typeof c.years === 'object' ? c.years : {}) as Rec;
  const rows: CardRow[] = [];
  for (const y of Object.keys(years).sort()) {
    if (!/^\d{4}$/.test(y)) continue;
    const list = (years[y] as Rec | undefined)?.rows;
    if (!Array.isArray(list)) continue;
    list.slice(0, 12).forEach((r: unknown, i: number) => {
      const row = (r && typeof r === 'object' ? r : {}) as Rec;
      rows.push({ month: `${y}-${String(i + 1).padStart(2, '0')}`, pv: num(row.pv), pr: num(row.pr), rem: text(row.rem) });
    });
  }
  return { initial: num(c.initial), rows };
}

export function applyWebsiteData(municipal: unknown, cards: unknown): WebsiteImportResult {
  const db = getDb();
  const result: WebsiteImportResult = { created: 0, updated: 0, readingsAdded: 0, barangaysCreated: 0, skipped: 0 };
  const list = (Array.isArray(municipal) ? municipal : []) as Rec[];
  const cardMap = (cards && typeof cards === 'object' && !Array.isArray(cards) ? cards : {}) as Rec;

  db.withTransactionSync(() => {
    const barangayIds = new Map<string, number>();
    for (const b of db.getAllSync<{ id: number; name: string }>('SELECT id, name FROM barangays')) {
      if (!barangayIds.has(brgyKey(b.name))) barangayIds.set(brgyKey(b.name), b.id);
    }
    const touched: number[] = [];
    const addedReadingIds: number[] = [];

    for (const r of list) {
      const webId = text(r.id);
      const name = text(r.name);
      const brgy = text(r.brgy);
      if (!webId || !name || !brgy) continue;
      if (!inScope(brgy)) {
        result.skipped++;
        continue;
      }

      let barangayId = barangayIds.get(brgyKey(brgy));
      if (barangayId === undefined) {
        db.runSync('INSERT INTO barangays (name) VALUES (?)', [norm(brgy)]);
        barangayId = db.getFirstSync<{ id: number }>('SELECT last_insert_rowid() AS id')!.id;
        barangayIds.set(brgyKey(brgy), barangayId);
        result.barangaysCreated++;
      }

      const mn = monthNumber(r.month);
      const fields: (string | number | null)[] = [
        barangayId,
        name,
        sheetToType(r.type) ?? 'Residential',
        sheetToLine(r.line) ?? 'Operational',
        sheetToMeter(r.meter) ?? 'In-service',
        text(r.year),
        mn ? MONTH_NAMES[mn - 1] : null,
        num(r.balance),
        text(r.remarks),
      ];

      let accountId = db.getFirstSync<{ id: number }>('SELECT id FROM accounts WHERE web_id = ?', [webId])?.id;
      if (accountId === undefined) {
        // first download: link an existing phone account of the same barangay and name
        accountId = db.getFirstSync<{ id: number }>(
          `SELECT id FROM accounts
           WHERE barangay_id = ? AND web_id IS NULL AND UPPER(TRIM(subscriber_name)) = ?
           ORDER BY id LIMIT 1`,
          [barangayId, norm(name)]
        )?.id;
      }

      if (accountId === undefined) {
        db.runSync(
          `INSERT INTO accounts
             (barangay_id, subscriber_name, type, line_status, meter_status,
              year_last_payment, month_last_payment, remaining_balance, remarks, web_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...fields, webId]
        );
        accountId = db.getFirstSync<{ id: number }>('SELECT last_insert_rowid() AS id')!.id;
        result.created++;
      } else {
        db.runSync(
          `UPDATE accounts SET barangay_id = ?, subscriber_name = ?, type = ?, line_status = ?, meter_status = ?,
             year_last_payment = ?, month_last_payment = ?, remaining_balance = ?, remarks = ?, web_id = ?
           WHERE id = ?`,
          [...fields, webId, accountId]
        );
        result.updated++;
      }
      touched.push(accountId);

      // register card: fill months the phone has no reading for
      const card = cardRows(cardMap[webId]);
      const withReading = card.rows.filter((c) => c.pr !== null);
      if (withReading.length) {
        const first = withReading[0];
        const opening = card.initial ?? first.pv;
        const earlier = db.getFirstSync<{ n: number }>(
          'SELECT COUNT(*) AS n FROM readings WHERE account_id = ? AND month < ? AND present_reading IS NOT NULL',
          [accountId, first.month]
        )?.n;
        if (opening !== null && !earlier) {
          db.runSync('UPDATE accounts SET previous_reading = ? WHERE id = ?', [opening, accountId]);
        }
      }
      for (const c of withReading) {
        const exists = db.getFirstSync<{ id: number }>(
          'SELECT id FROM readings WHERE account_id = ? AND month = ?',
          [accountId, c.month]
        );
        if (exists) continue;
        db.runSync(
          `INSERT INTO readings (account_id, month, present_reading, remark, notes, recorded_by)
           VALUES (?, ?, ?, 'No issue', ?, 'Website')`,
          [accountId, c.month, c.pr, c.rem]
        );
        addedReadingIds.push(db.getFirstSync<{ id: number }>('SELECT last_insert_rowid() AS id')!.id);
        result.readingsAdded++;
      }
    }

    for (const id of touched) rechainAccount(id);

    // What came from the website is already there: not "changed on this phone".
    for (const id of touched) db.runSync(`UPDATE accounts SET sync_status = 'synced' WHERE id = ?`, [id]);
    for (const id of addedReadingIds) db.runSync(`UPDATE readings SET sync_status = 'synced' WHERE id = ?`, [id]);
  });

  return result;
}
