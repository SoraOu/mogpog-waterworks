// ---------------------------------------------------------------------------
// Which barangays the signed-in account may see (the website's barangay scope).
// Readers see only their assigned barangays; everyone else sees all.
// Reads the stored login directly (not lib/auth.ts) to avoid an import cycle.
// ---------------------------------------------------------------------------
import { getDb } from './schema';

/** The website's barangay name key (nkB in admin-system js/auth.js): "Brgy. Bangbang II" -> "BANGBANG2". */
export function brgyKey(s: unknown): string {
  return String(s ?? '')
    .toUpperCase()
    .replace(/\b(BRGY|BARANGAY|BGY)\b\.?/g, ' ')
    .replace(/\bIII\b/g, '3')
    .replace(/\bII\b/g, '2')
    .replace(/\bI\b/g, '1')
    .replace(/[^A-Z0-9Ñ]+/g, '');
}

/** Assigned barangay keys for a reader, or null when every barangay is allowed. */
export function scopeKeys(): Set<string> | null {
  try {
    const raw = getDb().getFirstSync<{ value: string }>(`SELECT value FROM settings WHERE key = 'auth_session'`)?.value;
    if (!raw) return null;
    const user = JSON.parse(raw)?.user;
    if (user?.role !== 'reader') return null;
    return new Set((Array.isArray(user.brgys) ? user.brgys : []).map(brgyKey));
  } catch {
    return null;
  }
}

/** Same rule as the website's brgyOK. */
export function inScope(barangayName: unknown, keys: Set<string> | null = scopeKeys()): boolean {
  return keys === null || keys.has(brgyKey(barangayName));
}

/**
 * SQL condition limiting barangay alias `b` to the allowed barangays
 * ('1' when everything is allowed). Ids only, so it is safe to inline.
 */
export function scopeSql(alias = 'b'): string {
  const keys = scopeKeys();
  if (keys === null) return '1';
  const ids = getDb()
    .getAllSync<{ id: number; name: string }>('SELECT id, name FROM barangays')
    .filter((b) => keys.has(brgyKey(b.name)))
    .map((b) => b.id);
  return ids.length ? `${alias}.id IN (${ids.join(',')})` : '0';
}
