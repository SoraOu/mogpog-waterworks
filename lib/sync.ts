// ---------------------------------------------------------------------------
// Sending changes to the server.
//
// There is no "am I online?" check: the app simply tries. If the server cannot
// be reached the attempt fails, nothing is marked as sent, and it is tried
// again later. That works the same offline, on weak signal and on Wi-Fi
// without internet, and needs no extra native module.
//
// When it runs: at app start, when the app is opened again, every few minutes
// while it is open (see useAutoSync), and when the reader taps "Sync now".
// ---------------------------------------------------------------------------
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { countUnsent, getOutbox, markSent, Outbox } from '../db/sync';
import { getSetting, setSetting } from '../db/queries';
import { getRemote } from './syncRemote';

/** Rows per request, so one bad signal moment does not lose a whole big upload. */
const BATCH = 200;
const AUTO_SYNC_EVERY_MS = 5 * 60 * 1000;

export interface SyncState {
  running: boolean;
  /** Changes on this phone not yet saved by the server. */
  unsent: number;
  /** False while only the pretend server is connected. */
  serverConnected: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastAttemptAt: string | null;
}

export type SyncResult =
  | { ok: true; sent: number; remaining: number; serverConnected: boolean }
  | { ok: false; error: string; remaining: number };

// --- tiny store so every screen sees the same state -------------------------
let state: SyncState = {
  running: false,
  unsent: 0,
  serverConnected: getRemote().isReal,
  lastSuccessAt: null,
  lastError: null,
  lastAttemptAt: null,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** Re-read the counts and last-sync info from the database (call after saving). */
export function refreshSyncState(): void {
  try {
    setState({
      unsent: countUnsent().total,
      serverConnected: getRemote().isReal,
      lastSuccessAt: getSetting('sync_last_success_at'),
      lastError: getSetting('sync_last_error') || null,
      lastAttemptAt: getSetting('sync_last_attempt_at'),
    });
  } catch {
    // database not ready yet; the next refresh will fill it in
  }
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}

// --- the sync itself ---------------------------------------------------------
function slices(outbox: Outbox): Outbox[] {
  const out: Outbox[] = [];
  const { accounts, readings, deletions } = outbox;
  // accounts first, then readings, then deletions (a reading's account must exist on the server first)
  for (let i = 0; i < accounts.length; i += BATCH) out.push({ accounts: accounts.slice(i, i + BATCH), readings: [], deletions: [] });
  for (let i = 0; i < readings.length; i += BATCH) out.push({ accounts: [], readings: readings.slice(i, i + BATCH), deletions: [] });
  for (let i = 0; i < deletions.length; i += BATCH) out.push({ accounts: [], readings: [], deletions: deletions.slice(i, i + BATCH) });
  return out;
}

let running: Promise<SyncResult> | null = null;

/** Send everything waiting. Safe to call any time; a second call while one runs waits for it. */
export function syncNow(): Promise<SyncResult> {
  if (running) return running;
  running = doSync().finally(() => {
    running = null;
  });
  return running;
}

async function doSync(): Promise<SyncResult> {
  const remote = getRemote();
  const now = () => new Date().toISOString();
  setState({ running: true });
  setSetting('sync_last_attempt_at', now());
  let sent = 0;
  try {
    for (const part of slices(getOutbox())) {
      const res = await remote.push(part);
      markSent({
        accounts: res.acceptedAccounts,
        readings: res.acceptedReadings,
        deletionIds: res.acceptedDeletionIds,
      });
      sent += res.acceptedAccounts.length + res.acceptedReadings.length + res.acceptedDeletionIds.length;
    }
    if (remote.isReal) setSetting('sync_last_success_at', now());
    setSetting('sync_last_error', '');
    refreshSyncState();
    return { ok: true, sent, remaining: state.unsent, serverConnected: remote.isReal };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    setSetting('sync_last_error', error);
    refreshSyncState();
    return { ok: false, error, remaining: state.unsent };
  } finally {
    setState({ running: false });
  }
}

/** Mount once (root layout): syncs at start, when the app comes back, and every few minutes while open. */
export function useAutoSync(): void {
  useEffect(() => {
    refreshSyncState();
    syncNow();
    let timer: ReturnType<typeof setInterval> | null = setInterval(syncNow, AUTO_SYNC_EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        syncNow();
        if (!timer) timer = setInterval(syncNow, AUTO_SYNC_EVERY_MS);
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, []);
}
