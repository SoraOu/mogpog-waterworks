// ---------------------------------------------------------------------------
// The ONE place where the app talks to the server.
// Everything else (lib/sync.ts, screens) only uses the SyncRemote interface,
// so connecting the real server (Supabase) means writing one new SyncRemote
// and changing `activeRemote` below. Nothing else changes.
//
// The real server is SupabaseRemote: readings go to the `readings` table
// (supabase/001_readings.sql), never to the website's app_data.
// ---------------------------------------------------------------------------
import type { Outbox, PendingReading } from '../db/sync';
import { getAccessToken } from './auth';
import { request, ServerRefused, SUPABASE_KEY } from './website';

export interface PushResult {
  /** What the server saved. Only these rows are marked as sent on the phone. */
  acceptedAccounts: { uuid: string; updatedAt: string }[];
  acceptedReadings: { uuid: string; updatedAt: string }[];
  acceptedDeletionIds: number[];
  /** Rows the server refused (they stay "not sent yet"), as messages for the person. */
  errors?: string[];
}

export interface SyncRemote {
  /**
   * True only for a real server. When false the app says "no server yet" and
   * nothing is ever marked as sent.
   */
  readonly isReal: boolean;
  /** Send changes. Throws when the server cannot be reached; nothing is marked sent then. */
  push(outbox: Outbox): Promise<PushResult>;
}

/**
 * Stand-in server until Supabase is ready. It receives the changes but saves
 * nothing, so in the app it accepts nothing: every change stays "not sent yet"
 * and will go to the real server later.
 * `acceptAll` and `offline` exist for tests only.
 */
export class PretendServer implements SyncRemote {
  readonly isReal = false;
  received = { accounts: 0, readings: 0, deletions: 0, calls: 0 };

  constructor(private opts: { acceptAll?: boolean; offline?: boolean; delayMs?: number } = {}) {}

  async push(outbox: Outbox): Promise<PushResult> {
    await new Promise((r) => setTimeout(r, this.opts.delayMs ?? 400));
    if (this.opts.offline) throw new Error('No internet connection');
    this.received.calls += 1;
    this.received.accounts += outbox.accounts.length;
    this.received.readings += outbox.readings.length;
    this.received.deletions += outbox.deletions.length;
    if (!this.opts.acceptAll) return { acceptedAccounts: [], acceptedReadings: [], acceptedDeletionIds: [] };
    return {
      acceptedAccounts: outbox.accounts.map(({ uuid, updatedAt }) => ({ uuid, updatedAt })),
      acceptedReadings: outbox.readings.map(({ uuid, updatedAt }) => ({ uuid, updatedAt })),
      acceptedDeletionIds: outbox.deletions.map((d) => d.id),
    };
  }
}

/** Supabase error code from 001_readings.sql: the subscriber is not in the website's list. */
const NOT_ON_WEBSITE = 'P0002';

/**
 * The real server: the website's Supabase project, table `readings`.
 * - Readings are upserted by uuid. The server keeps the newer one (by updated_at),
 *   sets the barangay from the website's list and refuses other barangays.
 * - Readings of accounts that are only on this phone (no web_id) are not sent.
 * - Accounts are not uploaded: the website owns subscriber details. They are only marked sent.
 * - A deleted reading is marked with deleted_at on the server (nothing is erased there).
 */
export class SupabaseRemote implements SyncRemote {
  readonly isReal = true;

  async push(outbox: Outbox): Promise<PushResult> {
    const token = await getAccessToken();
    const errors: string[] = [];

    const sendable = outbox.readings.filter((r) => r.webId);
    const acceptedReadings = await this.sendReadings(token, sendable, errors);

    const acceptedDeletionIds: number[] = [];
    for (const d of outbox.deletions) {
      if (d.entity !== 'reading') {
        acceptedDeletionIds.push(d.id); // accounts live on the website: nothing to send
        continue;
      }
      // A reading that never reached the server matches no row: that is fine, nothing to mark.
      const res = await request(`/rest/v1/readings?uuid=eq.${encodeURIComponent(d.uuid)}`, {
        method: 'PATCH',
        headers: this.headers(token),
        body: JSON.stringify({ deleted_at: d.deletedAt, updated_at: d.deletedAt }),
      });
      if (res.ok) acceptedDeletionIds.push(d.id);
      else await this.refused(res, errors);
    }

    return {
      acceptedAccounts: outbox.accounts.map(({ uuid, updatedAt }) => ({ uuid, updatedAt })),
      acceptedReadings,
      acceptedDeletionIds,
      errors: errors.length ? errors : undefined,
    };
  }

  private headers(token: string): Record<string, string> {
    return {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    };
  }

  private row(r: PendingReading) {
    return {
      uuid: r.uuid,
      web_id: r.webId,
      month: r.month,
      present_reading: r.presentReading,
      previous_reading: r.previousReading,
      consumption: r.consumption,
      amount: r.amount,
      remark: r.remark,
      notes: r.notes,
      recorded_by: r.recordedBy,
      date_recorded: r.dateRecorded,
      updated_at: r.updatedAt,
    };
  }

  private post(token: string, rows: PendingReading[]): Promise<Response> {
    return request('/rest/v1/readings?on_conflict=uuid', {
      method: 'POST',
      headers: this.headers(token),
      body: JSON.stringify(rows.map((r) => this.row(r))),
    });
  }

  /** Send all at once; if the server refuses the batch, send one by one so one bad row does not block the rest. */
  private async sendReadings(token: string, rows: PendingReading[], errors: string[]) {
    const ok = (list: PendingReading[]) => list.map(({ uuid, updatedAt }) => ({ uuid, updatedAt }));
    if (!rows.length) return [];
    const res = await this.post(token, rows);
    if (res.ok) return ok(rows);
    if (rows.length === 1) {
      await this.refused(res, errors);
      return [];
    }
    if (res.status === 401 || res.status === 404 || res.status >= 500) await this.refused(res, errors, true); // whole server problem: stop
    const accepted: PendingReading[] = [];
    for (const r of rows) {
      const one = await this.post(token, [r]);
      if (one.ok) accepted.push(r);
      else await this.refused(one, errors);
    }
    return ok(accepted);
  }

  /** Turn a refusal into a message for the person. `fatal`: throw (nothing in this batch is sent). */
  private async refused(res: Response, errors: string[], fatal = false): Promise<void> {
    let body: { code?: string; message?: string } = {};
    try {
      body = await res.json();
    } catch {
      // no JSON body
    }
    let msg: string;
    if (res.status === 401) msg = 'The website refused this login. Sign out and sign in again.';
    else if (res.status === 404 || body.code === '42P01' || body.code === 'PGRST205')
      msg = 'The website is not ready to receive readings yet.';
    else if (body.code === NOT_ON_WEBSITE) msg = 'A subscriber is no longer on the website. Ask the office.';
    else if (res.status === 403 || body.code === '42501') msg = 'This account may not send readings for that barangay.';
    else msg = `The website refused a reading (error ${res.status}).`;
    if (fatal) throw new ServerRefused(msg, res.status);
    if (!errors.includes(msg)) errors.push(msg);
  }
}

let activeRemote: SyncRemote = new SupabaseRemote();

export function getRemote(): SyncRemote {
  return activeRemote;
}

/** For tests (and later, to switch servers). */
export function setRemote(remote: SyncRemote): void {
  activeRemote = remote;
}
