// ---------------------------------------------------------------------------
// Talking to the admin website's Supabase project (read-only).
//
// The same project, key and requests as the website itself (admin-system:
// js/auth.js for the login, js/supabase-sync.js for app_data). The
// publishable key is meant to be public: it is in the website's page code.
// The app only READS app_data; it never writes to it, so the website keeps
// working exactly as before. Readings are sent to their own table
// (`readings`, supabase/001_readings.sql) by lib/syncRemote.ts.
// ---------------------------------------------------------------------------

export const SUPABASE_URL = 'https://lnokpwsvctavfrtwexec.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_IVC4wI1uvtVrlw2LgvgI-Q_A1mqXYKB';

const TIMEOUT_MS = 30000;

/** The server answered, and said no (wrong password, expired login, no permission). */
export class ServerRefused extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** The server could not be reached (no signal, no internet, timeout). */
export class Offline extends Error {}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  user: {
    id: string;
    email?: string;
    app_metadata?: { role?: string; brgys?: unknown };
    user_metadata?: { name?: string; full_name?: string };
  };
}

/** A request to the Supabase project. Throws Offline when it cannot be reached. */
export async function request(path: string, init: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    return await fetch(SUPABASE_URL + path, { ...init, signal: ctl.signal });
  } catch {
    throw new Offline('No internet connection');
  } finally {
    clearTimeout(timer);
  }
}

async function authCall(grant: 'password' | 'refresh_token', body: object): Promise<AuthTokens> {
  const res = await request(`/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    if (grant === 'password' && (res.status === 400 || res.status === 401)) {
      throw new ServerRefused('Wrong email or password.', res.status);
    }
    throw new ServerRefused(
      grant === 'refresh_token' ? 'Your login has expired. Please sign in again.' : `Sign-in failed (error ${res.status}).`,
      res.status
    );
  }
  return (await res.json()) as AuthTokens;
}

export function signInWithPassword(email: string, password: string): Promise<AuthTokens> {
  return authCall('password', { email, password });
}

export function refreshTokens(refreshToken: string): Promise<AuthTokens> {
  return authCall('refresh_token', { refresh_token: refreshToken });
}

/** Read some of the website's lists from app_data. Missing lists are simply absent from the result. */
export async function readAppData(accessToken: string, keys: string[]): Promise<Record<string, unknown>> {
  const res = await request(`/rest/v1/app_data?select=key,value&key=in.(${keys.join(',')})`, {
    method: 'GET',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new ServerRefused(
      res.status === 401 || res.status === 403
        ? 'The website refused this account. Ask the Admin to check it.'
        : `Could not read the website's data (error ${res.status}).`,
      res.status
    );
  }
  const rows = (await res.json()) as { key: string; value: unknown }[];
  const out: Record<string, unknown> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}
