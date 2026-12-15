// ---------------------------------------------------------------------------
// The ONE place where the app talks to the server.
// Everything else (lib/sync.ts, screens) only uses the SyncRemote interface,
// so connecting the real server (Supabase) means writing one new SyncRemote
// and changing `activeRemote` below. Nothing else changes.
//
// Still to come with the real server: downloading the subscriber list and rates.
// ---------------------------------------------------------------------------
import type { Outbox } from '../db/sync';

export interface PushResult {
  /** What the server saved. Only these rows are marked as sent on the phone. */
  acceptedAccounts: { uuid: string; updatedAt: string }[];
  acceptedReadings: { uuid: string; updatedAt: string }[];
  acceptedDeletionIds: number[];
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

let activeRemote: SyncRemote = new PretendServer();

export function getRemote(): SyncRemote {
  return activeRemote;
}

/** For tests (and later, to switch servers). */
export function setRemote(remote: SyncRemote): void {
  activeRemote = remote;
}
