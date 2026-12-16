// ---------------------------------------------------------------------------
// Syncing with the server, in two parts:
//   1. DOWNLOAD from the admin website (subscribers, register-card readings,
//      rates) - real, read-only, see db/websiteImport.ts.
//   2. UPLOAD this phone's readings to the website's `readings` table
//      (lib/syncRemote.ts, supabase/001_readings.sql). Never to app_data.
//   3. DELETE REQUESTS: names the reader asked to delete go to the website
//      Admin (supabase/002_account_requests.sql); their decisions come back.
//
// There is no "am I online?" check: the app simply tries. If the server cannot
// be reached the attempt fails, nothing is lost or marked as sent, and it is
// tried again later.
//
// When it runs: at sign-in, app start, when the app is opened again, every few
// minutes while it is open (downloads at most every 30 minutes), and on "Sync now".
// ---------------------------------------------------------------------------
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import {
  applyRequestStatuses,
  countUnsent,
  getDeleteRequests,
  getOutbox,
  markRequestsSent,
  markSent,
  markWithdrawalsSent,
  Outbox,
  removeRequestedAccounts,
} from '../db/sync';
import { getSetting, setSetting } from '../db/queries';
import { saveTariff } from '../db/schema';
import { applyWebsiteData, WebsiteImportResult } from '../db/websiteImport';
import { parseTariff } from './billing';
import { currentUser, getAccessToken } from './auth';
import { readAppData } from './website';
import { getRemote } from './syncRemote';

/** Rows per request, so one bad signal moment does not lose a whole big upload. */
const BATCH = 200;
const AUTO_SYNC_EVERY_MS = 5 * 60 * 1000;
const AUTO_DOWNLOAD_EVERY_MS = 30 * 60 * 1000;

const WEB_KEYS = { municipal: 'wm_municipal_v1', cards: 'wm_cards_v1', tariff: 'wm_tariff_v1' };

export interface SyncState {
  running: boolean;
  /** Changes on this phone not yet saved by the server. */
  unsent: number;
  /** Of those: readings of subscribers that are only on this phone (cannot be sent). */
  notOnWebsite: number;
  /** Names marked "Delete waiting" for the website Admin. */
  waitingDeletes: number;
  /** A message about the Admin's decisions, shown for a day ("The office kept ..."). */
  notice: string | null;
  /** False while only the pretend server is connected. */
  serverConnected: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastAttemptAt: string | null;
  lastDownloadAt: string | null;
  downloadError: string | null;
}

export type SyncResult = {
  download: { ok: true; result: WebsiteImportResult; tariffUpdated: boolean } | { ok: false; error: string } | null;
  upload: { ok: true; sent: number; refused: string[]; notices: string[] } | { ok: false; error: string };
  remaining: number;
  /** Of `remaining`: readings of subscribers that are only on this phone. */
  notOnWebsite: number;
  serverConnected: boolean;
};

// --- tiny store so every screen sees the same state -------------------------
let state: SyncState = {
  running: false,
  unsent: 0,
  notOnWebsite: 0,
  waitingDeletes: 0,
  notice: null,
  serverConnected: getRemote().isReal,
  lastSuccessAt: null,
  lastError: null,
  lastAttemptAt: null,
  lastDownloadAt: null,
  downloadError: null,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** Re-read the counts and last-sync info from the database (call after saving). */
export function refreshSyncState(): void {
  try {
    const c = countUnsent();
    setState({
      unsent: c.total,
      notOnWebsite: c.notOnWebsite,
      waitingDeletes: c.waitingDeletes,
      notice: currentNotice(),
      serverConnected: getRemote().isReal,
      lastSuccessAt: getSetting('sync_last_success_at'),
      lastError: getSetting('sync_last_error') || null,
      lastAttemptAt: getSetting('sync_last_attempt_at'),
      lastDownloadAt: getSetting('web_last_download_at'),
      downloadError: getSetting('web_last_download_error') || null,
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

const NOTICE_FOR_MS = 24 * 60 * 60 * 1000;

function currentNotice(): string | null {
  const text = getSetting('sync_notice');
  const at = getSetting('sync_notice_at');
  if (!text || !at || Date.now() - new Date(at).getTime() > NOTICE_FOR_MS) return null;
  return text;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// --- 1. download from the website --------------------------------------------
async function download(): Promise<NonNullable<SyncResult['download']>> {
  try {
    const token = await getAccessToken();
    const data = await readAppData(token, Object.values(WEB_KEYS));
    if (!(WEB_KEYS.municipal in data)) {
      throw new Error('The website sent no subscriber list. Ask the Admin to check this account.');
    }
    const result = applyWebsiteData(data[WEB_KEYS.municipal], data[WEB_KEYS.cards]);
    let tariffUpdated = false;
    const t = data[WEB_KEYS.tariff];
    if (t && typeof t === 'object') {
      const before = getSetting('tariff');
      saveTariff(parseTariff(t));
      tariffUpdated = getSetting('tariff') !== before;
    }
    setSetting('web_last_download_at', new Date().toISOString());
    setSetting('web_last_download_error', '');
    return { ok: true, result, tariffUpdated };
  } catch (e) {
    setSetting('web_last_download_error', errText(e));
    return { ok: false, error: errText(e) };
  }
}

// --- 2. upload this phone's changes ------------------------------------------
function slices(outbox: Outbox): Outbox[] {
  const out: Outbox[] = [];
  const { accounts, readings, deletions } = outbox;
  // accounts first, then readings, then deletions (a reading's account must exist on the server first)
  for (let i = 0; i < accounts.length; i += BATCH) out.push({ accounts: accounts.slice(i, i + BATCH), readings: [], deletions: [] });
  for (let i = 0; i < readings.length; i += BATCH) out.push({ accounts: [], readings: readings.slice(i, i + BATCH), deletions: [] });
  for (let i = 0; i < deletions.length; i += BATCH) out.push({ accounts: [], readings: [], deletions: deletions.slice(i, i + BATCH) });
  return out;
}

async function upload(): Promise<SyncResult['upload']> {
  const remote = getRemote();
  setSetting('sync_last_attempt_at', new Date().toISOString());
  let sent = 0;
  const errors: string[] = [];
  try {
    for (const part of slices(getOutbox())) {
      const res = await remote.push(part);
      markSent({ accounts: res.acceptedAccounts, readings: res.acceptedReadings, deletionIds: res.acceptedDeletionIds });
      sent += res.acceptedAccounts.length + res.acceptedReadings.length + res.acceptedDeletionIds.length;
      for (const m of res.errors ?? []) if (!errors.includes(m)) errors.push(m);
    }
    const notices = await syncDeleteRequests(errors);
    if (remote.isReal) setSetting('sync_last_success_at', new Date().toISOString());
    setSetting('sync_last_error', errors.join(' '));
    return { ok: true, sent, refused: errors, notices };
  } catch (e) {
    setSetting('sync_last_error', errText(e));
    return { ok: false, error: errText(e) };
  }
}

// --- 3. delete requests --------------------------------------------------------------
/** Send new requests and cancellations, then apply the Admin's decisions. Returns messages for the person. */
async function syncDeleteRequests(errors: string[]): Promise<string[]> {
  const remote = getRemote();
  if (!remote.isReal) return [];
  const { requests, withdrawals } = getDeleteRequests();
  if (!requests.length && !withdrawals.length) return [];
  const sender = getSetting('reader_name') || currentUser()?.name || '';
  const res = await remote.sendDeleteRequests(requests, withdrawals, sender);
  markRequestsSent(res.sent);
  markWithdrawalsSent(res.withdrawn);
  removeRequestedAccounts(res.gone);
  for (const m of res.errors) if (!errors.includes(m)) errors.push(m);

  const waiting = getDeleteRequests().requests.filter((r) => r.sent);
  const decided = waiting.length
    ? applyRequestStatuses(await remote.fetchRequests(waiting.map((r) => r.webId)))
    : { removed: 0, kept: [] as string[] };
  const notices: string[] = [];
  const removed = decided.removed + res.gone.length;
  if (removed) notices.push(`The office approved ${removed} delete request(s); removed from this phone.`);
  if (decided.kept.length) notices.push(`The office kept: ${decided.kept.join(', ')}.`);
  if (notices.length) {
    setSetting('sync_notice', notices.join(' '));
    setSetting('sync_notice_at', new Date().toISOString());
  }
  return notices;
}

// --- both ------------------------------------------------------------------------
let running: Promise<SyncResult> | null = null;

/**
 * Download (when signed in and `download` allows it), then upload.
 * Safe to call any time; a second call while one runs waits for it.
 */
export function syncNow(opts: { download?: 'always' | 'if-due' | 'never' } = {}): Promise<SyncResult> {
  if (running) return running;
  running = doSync(opts.download ?? 'always').finally(() => {
    running = null;
  });
  return running;
}

async function doSync(mode: 'always' | 'if-due' | 'never'): Promise<SyncResult> {
  setState({ running: true });
  try {
    let dl: SyncResult['download'] = null;
    const last = getSetting('web_last_download_at');
    const due = !last || Date.now() - new Date(last).getTime() > AUTO_DOWNLOAD_EVERY_MS;
    if (currentUser() && (mode === 'always' || (mode === 'if-due' && due))) dl = await download();
    const up = await upload();
    refreshSyncState();
    return { download: dl, upload: up, remaining: state.unsent, notOnWebsite: state.notOnWebsite, serverConnected: getRemote().isReal };
  } finally {
    setState({ running: false });
  }
}

/** Mount once, while signed in: syncs at start, when the app comes back, and every few minutes while open. */
export function useAutoSync(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    refreshSyncState();
    const tick = () => syncNow({ download: 'if-due' });
    tick();
    let timer: ReturnType<typeof setInterval> | null = setInterval(tick, AUTO_SYNC_EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        tick();
        if (!timer) timer = setInterval(tick, AUTO_SYNC_EVERY_MS);
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, [enabled]);
}
