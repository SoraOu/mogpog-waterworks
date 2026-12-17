// ---------------------------------------------------------------------------
// The ONE place where the app talks to the server.
// Everything else (lib/sync.ts, screens) only uses the SyncRemote interface,
// so connecting the real server (Supabase) means writing one new SyncRemote
// and changing `activeRemote` below. Nothing else changes.
//
// The real server is SupabaseRemote: readings go to the `readings` table
// (supabase/001_readings.sql), never to the website's app_data.
// ---------------------------------------------------------------------------
import type { DeleteRequest, Outbox, PendingReading, ServerRequest } from '../db/sync';
import type { PendingEdit } from '../db/accountEdits';
import type { LogRow } from '../db/activity';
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
  /** Send new delete requests and cancellations. Throws when the server cannot be reached. */
  sendDeleteRequests(requests: DeleteRequest[], withdrawals: string[], senderName: string): Promise<RequestsResult>;
  /** Every request on the server for these subscribers (to learn the Admin's decisions). */
  fetchRequests(webIds: string[]): Promise<ServerRequest[]>;
  /** Send account edits not sent yet. Throws when the server cannot be reached. */
  sendEdits(edits: PendingEdit[], readerName: string, deviceId: string): Promise<EditsResult>;
  /** The website's status of these edits; null when it could not be read (they just wait). */
  fetchEditStatuses(uuids: string[]): Promise<{ uuid: string; status: string }[] | null>;
  /** Send activity log rows. Throws when the server cannot be reached. */
  sendLog(rows: LogRow[], deviceId: string): Promise<LogResult>;
}

export interface EditsResult {
  /** Edits the server has now. */
  sent: string[];
  /** Edits the server will never take (subscriber gone, field refused): drop them. */
  dropped: string[];
  errors: string[];
}

export interface LogResult {
  sent: string[];
  /** Rows the server refused one by one: never resent. */
  refused: string[];
  /** The server cannot take the log now (not ready, login refused): try again later. */
  stopped: boolean;
}

export interface RequestsResult {
  /** Requests the server has now (or that joined another phone's waiting request for the same person). */
  sent: string[];
  /** Requests whose subscriber is no longer on the website: remove the name here. */
  gone: string[];
  /** Cancellations the server took (or that no longer matter). */
  withdrawn: string[];
  errors: string[];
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

  async sendDeleteRequests(): Promise<RequestsResult> {
    if (this.opts.offline) throw new Error('No internet connection');
    return { sent: [], gone: [], withdrawn: [], errors: [] };
  }

  async fetchRequests(): Promise<ServerRequest[]> {
    return [];
  }

  async sendEdits(): Promise<EditsResult> {
    if (this.opts.offline) throw new Error('No internet connection');
    return { sent: [], dropped: [], errors: [] };
  }

  async fetchEditStatuses(): Promise<{ uuid: string; status: string }[] | null> {
    return null;
  }

  async sendLog(): Promise<LogResult> {
    if (this.opts.offline) throw new Error('No internet connection');
    return { sent: [], refused: [], stopped: true };
  }
}

/** Supabase error code from 001_readings.sql: the subscriber is not in the website's list. */
const NOT_ON_WEBSITE = 'P0002';

/**
 * The real server: the website's Supabase project, table `readings`.
 * - Readings are upserted by uuid. The server keeps the newer one (by updated_at),
 *   sets the barangay from the website's list and refuses other barangays.
 * - Readings of accounts that are only on this phone (no web_id) are not sent.
 * - Accounts are not uploaded: the website owns subscriber details. A change made on the
 *   phone travels as an edit (sendEdits, table subscriber_edits) that the website applies.
 *   push() therefore accepts no accounts; lib/sync.ts marks them once their edits are sent.
 * - Deleting a name is a request to the website Admin (sendDeleteRequests), never a direct delete.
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
      acceptedAccounts: [], // nothing was sent for them (see sendEdits and markAccountsCarried)
      acceptedReadings,
      acceptedDeletionIds,
      errors: errors.length ? errors : undefined,
    };
  }

  /**
   * Delete requests go to `account_requests` (supabase/002_account_requests.sql).
   * New ones are inserted (a resend of one the server has is ignored); a cancel is
   * a PATCH that only changes a request still waiting. The server sets the
   * barangay and name from the website's list and refuses other barangays.
   */
  async sendDeleteRequests(requests: DeleteRequest[], withdrawals: string[], senderName: string): Promise<RequestsResult> {
    const out: RequestsResult = { sent: [], gone: [], withdrawn: [], errors: [] };
    if (!requests.length && !withdrawals.length) return out;
    const token = await getAccessToken();
    const headers = { ...this.headers(token), Prefer: 'resolution=ignore-duplicates,return=minimal' };
    for (const r of requests.filter((x) => !x.sent)) {
      const res = await request('/rest/v1/account_requests?on_conflict=uuid', {
        method: 'POST',
        headers,
        body: JSON.stringify({ uuid: r.uuid, kind: 'delete', web_id: r.webId, brgy: '', name: '', sent_name: senderName || null, updated_at: r.requestedAt }),
      });
      if (res.ok) {
        out.sent.push(r.uuid);
        continue;
      }
      const body = await this.body(res);
      if (body.code === '23505') out.sent.push(r.uuid); // another phone already asked: wait for that decision
      else if (body.code === NOT_ON_WEBSITE) out.gone.push(r.uuid);
      else if (this.requestRefused(res, body, out.errors)) return out; // whole server problem: stop
    }
    for (const u of withdrawals) {
      const res = await request(`/rest/v1/account_requests?uuid=eq.${encodeURIComponent(u)}&status=eq.pending`, {
        method: 'PATCH',
        headers: this.headers(token),
        body: JSON.stringify({ status: 'withdrawn', updated_at: new Date().toISOString() }),
      });
      if (res.ok) out.withdrawn.push(u); // 0 rows changed = already decided: nothing more to do
      else if (this.requestRefused(res, await this.body(res), out.errors)) return out;
    }
    return out;
  }

  async fetchRequests(webIds: string[]): Promise<ServerRequest[]> {
    if (!webIds.length) return [];
    const token = await getAccessToken();
    const list = webIds.map((w) => `"${w.replace(/"/g, '')}"`).join(',');
    const res = await request(
      `/rest/v1/account_requests?select=uuid,web_id,status,decided_at&web_id=in.(${encodeURIComponent(list)})`,
      { method: 'GET', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return []; // not ready yet (404) or refused: the requests just keep waiting
    return (await res.json()) as ServerRequest[];
  }

  /**
   * Account edits go to `subscriber_edits` (supabase/004_activity_log.sql). A resend of
   * one the server has is ignored. The server sets the barangay and name from the
   * website's list, refuses other barangays, other fields and subscribers it does not have.
   */
  async sendEdits(edits: PendingEdit[], readerName: string, deviceId: string): Promise<EditsResult> {
    const out: EditsResult = { sent: [], dropped: [], errors: [] };
    const todo = edits.filter((e) => !e.sent);
    if (!todo.length) return out;
    const token = await getAccessToken();
    const headers = { ...this.headers(token), Prefer: 'resolution=ignore-duplicates,return=minimal' };
    for (const e of todo) {
      const res = await request('/rest/v1/subscriber_edits?on_conflict=uuid', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          uuid: e.uuid,
          web_id: e.webId,
          brgy: '',
          name: '',
          changes: e.changes,
          occurred_at: e.occurredAt,
          reader_name: readerName || null,
          device_id: deviceId || null,
        }),
      });
      if (res.ok) {
        out.sent.push(e.uuid);
        continue;
      }
      const body = await this.body(res);
      if (body.code === NOT_ON_WEBSITE) {
        out.dropped.push(e.uuid); // the name is removed here on the next download
      } else if (body.code === '22023') {
        out.dropped.push(e.uuid);
        const msg = `The website refused a change: ${body.message ?? 'not allowed'}.`;
        if (!out.errors.includes(msg)) out.errors.push(msg);
      } else if (this.editRefused(res, body, out.errors)) {
        return out; // whole server problem: stop
      }
    }
    return out;
  }

  async fetchEditStatuses(uuids: string[]): Promise<{ uuid: string; status: string }[] | null> {
    if (!uuids.length) return [];
    const token = await getAccessToken();
    const out: { uuid: string; status: string }[] = [];
    for (let i = 0; i < uuids.length; i += 100) {
      const list = uuids.slice(i, i + 100).join(',');
      const res = await request(
        `/rest/v1/subscriber_edits?select=uuid,status&uuid=in.(${encodeURIComponent(list)})`,
        { method: 'GET', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) return null; // not ready yet or refused: the edits just keep waiting
      out.push(...((await res.json()) as { uuid: string; status: string }[]));
    }
    return out;
  }

  /**
   * Activity log rows go to `activity_log`, all at once; if the server refuses the
   * batch, one by one so one bad row does not block the rest. A resend is ignored.
   * A log the server cannot take yet (table missing, login refused) waits silently.
   */
  async sendLog(rows: LogRow[], deviceId: string): Promise<LogResult> {
    const out: LogResult = { sent: [], refused: [], stopped: false };
    if (!rows.length) return out;
    const token = await getAccessToken();
    const headers = { ...this.headers(token), Prefer: 'resolution=ignore-duplicates,return=minimal' };
    const json = (r: LogRow) => {
      let details: unknown = {};
      try {
        details = JSON.parse(r.details);
      } catch {
        // keep {}
      }
      return {
        uuid: r.uuid,
        occurred_at: r.occurredAt,
        action: r.action,
        web_id: r.webId,
        subscriber_name: r.subscriberName,
        details,
        reader_name: r.readerName,
        device_id: deviceId || null,
      };
    };
    const post = (list: LogRow[]) =>
      request('/rest/v1/activity_log?on_conflict=uuid', { method: 'POST', headers, body: JSON.stringify(list.map(json)) });
    const whole = (s: number) => s === 401 || s === 404 || s >= 500;

    const res = await post(rows);
    if (res.ok) {
      out.sent = rows.map((r) => r.uuid);
      return out;
    }
    if (whole(res.status)) {
      out.stopped = true;
      return out;
    }
    for (const r of rows) {
      const one = await post([r]);
      if (one.ok) out.sent.push(r.uuid);
      else if (whole(one.status)) {
        out.stopped = true;
        return out;
      } else out.refused.push(r.uuid);
    }
    return out;
  }

  /** A refused account edit: add a message. Returns true when the whole server refuses (stop trying). */
  private editRefused(res: Response, body: { code?: string }, errors: string[]): boolean {
    let msg: string;
    let stop = false;
    if (res.status === 401) {
      msg = 'The website refused this login. Sign out and sign in again.';
      stop = true;
    } else if (res.status === 404 || body.code === '42P01' || body.code === 'PGRST205') {
      msg = 'The website is not ready for account changes yet.';
      stop = true;
    } else if (res.status === 403 || body.code === '42501') {
      msg = 'This account may not change names in that barangay.';
    } else {
      msg = `The website refused an account change (error ${res.status}).`;
      stop = res.status >= 500;
    }
    if (!errors.includes(msg)) errors.push(msg);
    return stop;
  }

  private async body(res: Response): Promise<{ code?: string; message?: string }> {
    try {
      return await res.json();
    } catch {
      return {};
    }
  }

  /** A refused delete request: add a message. Returns true when the whole server refuses (stop trying). */
  private requestRefused(res: Response, body: { code?: string }, errors: string[]): boolean {
    let msg: string;
    let stop = false;
    if (res.status === 401) {
      msg = 'The website refused this login. Sign out and sign in again.';
      stop = true;
    } else if (res.status === 404 || body.code === '42P01' || body.code === 'PGRST205') {
      msg = 'The website is not ready for delete requests yet.';
      stop = true;
    } else if (res.status === 403 || body.code === '42501') {
      msg = 'This account may not ask to delete names in that barangay.';
    } else {
      msg = `The website refused a delete request (error ${res.status}).`;
      stop = res.status >= 500;
    }
    if (!errors.includes(msg)) errors.push(msg);
    return stop;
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
