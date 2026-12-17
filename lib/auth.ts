// ---------------------------------------------------------------------------
// Login with the admin website's accounts (Supabase Auth).
//
// Sign in once (needs internet); the login is kept on the phone until the
// reader taps Log out, so the app keeps working offline. The short-lived
// access token is renewed automatically when the app next goes online.
//
// Roles are the website's (admin-system js/auth.js, ROLES), read from the
// account's app_metadata:
//   no role / unknown / "admin" -> Admin: every barangay
//   "reader"                    -> Meter Reader: only app_metadata.brgys
//   "maint"                     -> Maintenance: no access to the subscriber
//                                  list on the website, so not to the app either
// ---------------------------------------------------------------------------
import { useSyncExternalStore } from 'react';
import { getSetting, setSetting } from '../db/queries';
import { logActivity } from '../db/activity';
import { AuthTokens, Offline, refreshTokens, ServerRefused, signInWithPassword } from './website';

export type Role = 'admin' | 'reader' | 'maint';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** Assigned barangays (readers only). */
  brgys: string[];
}

interface StoredSession {
  accessToken: string;
  refreshToken: string;
  /** ms since epoch */
  expiresAt: number;
  user: AuthUser;
}

const KEY = 'auth_session';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  reader: 'Meter Reader',
  maint: 'Maintenance',
};

function toUser(u: AuthTokens['user']): AuthUser {
  const r = u.app_metadata?.role;
  const role: Role = r === 'reader' || r === 'maint' || r === 'admin' ? r : 'admin';
  const b = u.app_metadata?.brgys;
  const email = u.email ?? u.id;
  return {
    id: u.id,
    email,
    name: u.user_metadata?.name || u.user_metadata?.full_name || email.split('@')[0],
    role,
    brgys: Array.isArray(b) ? b.map((x) => String(x)).filter((x) => x.trim() !== '') : [],
  };
}

function toSession(t: AuthTokens): StoredSession {
  const expiresAt = t.expires_at ? t.expires_at * 1000 : Date.now() + (t.expires_in ?? 3600) * 1000;
  return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt, user: toUser(t.user) };
}

// --- store -------------------------------------------------------------------
let current: StoredSession | null | undefined; // undefined = not read from the database yet
const listeners = new Set<() => void>();

function load(): StoredSession | null {
  if (current === undefined) {
    try {
      const raw = getSetting(KEY);
      current = raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      current = null;
    }
  }
  return current;
}

function save(s: StoredSession | null): void {
  current = s;
  setSetting(KEY, s ? JSON.stringify(s) : '');
  listeners.forEach((l) => l());
}

/** The signed-in user, or null. Safe to call only after initDb(). */
export function currentUser(): AuthUser | null {
  return load()?.user ?? null;
}

export function useCurrentUser(): AuthUser | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => load()?.user ?? null
  );
}

// --- actions -----------------------------------------------------------------
export async function signIn(email: string, password: string): Promise<AuthUser> {
  const t = await signInWithPassword(email.trim(), password);
  const s = toSession(t);
  if (s.user.role === 'maint') {
    throw new ServerRefused(
      'This is a Maintenance account. It has no access to the subscriber list, so it cannot use this app.',
      403
    );
  }
  save(s);
  if (!getSetting('reader_name')?.trim()) setSetting('reader_name', s.user.name);
  logActivity('auth.login', { details: { role: s.user.role } });
  return s.user;
}

/** Forget the login on this phone. Readings stay on the phone. */
export function signOut(): void {
  if (load()) logActivity('auth.logout'); // while still signed in, so the line belongs to this login
  save(null);
}

/**
 * A valid access token, renewing it when it is about to expire.
 * Throws Offline when the server cannot be reached (the login is kept), and
 * signs out when the server says the login is no longer valid.
 * Renewing also picks up role / barangay changes the Admin made.
 */
export async function getAccessToken(): Promise<string> {
  const s = load();
  if (!s) throw new ServerRefused('Not signed in.', 401);
  if (s.expiresAt > Date.now() + 60_000) return s.accessToken;
  try {
    const n = toSession(await refreshTokens(s.refreshToken));
    if (n.user.role === 'maint') {
      signOut();
      throw new ServerRefused('This account was changed to Maintenance and can no longer use this app.', 403);
    }
    save(n);
    return n.accessToken;
  } catch (e) {
    if (e instanceof Offline) throw e;
    if (e instanceof ServerRefused && (e.status === 400 || e.status === 401 || e.status === 403)) signOut();
    throw e;
  }
}
