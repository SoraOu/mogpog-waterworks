// ---------------------------------------------------------------------------
// Water billing - the ONE place where the tariff lives in the app.
//
// The admin website (admin-system, js/card.js, "Rates & Penalty") is the
// authority: the app copies its calculation exactly, including rounding.
//
//   For each class (Residential, Commercial):
//     usage <= minCu       -> minAmt
//     usage >  minCu       -> minAmt + (usage - minCu) * rate, to the centavo
//   Negative usage: no amount ("Check reading").
//   Any class other than Commercial is billed as Residential.
//   Late penalty = pen percent of the amount, to the centavo.
//   A reading remarked "Blurred meter" is billed the class's minimum charge.
//
// The numbers are not final yet. The website's defaults are used until the
// real ones are set; later the app downloads them from the website (same
// shape as its `wm_tariff_v1`). The app recalculates every saved reading
// whenever the tariff changes (see db/schema.ts).
// ---------------------------------------------------------------------------

export interface ClassRate {
  /** cu.m covered by the minimum charge */
  minCu: number;
  /** minimum charge (PHP) */
  minAmt: number;
  /** PHP per cu.m above minCu */
  rate: number;
}

/** Same shape as the website's `wm_tariff_v1`. */
export interface Tariff {
  /** late penalty, percent */
  pen: number;
  Residential: ClassRate;
  Commercial: ClassRate;
}

/** The website's defaults (js/card.js DEF_T). */
export const DEFAULT_TARIFF: Tariff = {
  pen: 15,
  Residential: { minCu: 10, minAmt: 50, rate: 12.5 },
  Commercial: { minCu: 10, minAmt: 50, rate: 12.5 },
};

let current: Tariff = DEFAULT_TARIFF;

export function getTariff(): Tariff {
  return current;
}

/**
 * Turn stored/downloaded data into a Tariff, filling anything missing or
 * invalid from the defaults (the website does the same).
 */
export function parseTariff(raw: unknown): Tariff {
  const n = (v: unknown, d: number) => {
    const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
    return isFinite(x) ? x : d;
  };
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const cls = (k: 'Residential' | 'Commercial'): ClassRate => {
    const c = o[k] && typeof o[k] === 'object' ? o[k] : {};
    const d = DEFAULT_TARIFF[k];
    return { minCu: n(c.minCu, d.minCu), minAmt: n(c.minAmt, d.minAmt), rate: n(c.rate, d.rate) };
  };
  return { pen: n(o.pen, DEFAULT_TARIFF.pen), Residential: cls('Residential'), Commercial: cls('Commercial') };
}

/** Use this tariff from now on (in memory; db/schema.ts stores it and recalculates readings). */
export function setTariff(t: Tariff): void {
  current = parseTariff(t);
}

/** The website's class rule: anything mentioning "commercial" is Commercial, everything else Residential. */
export function classOf(type: string | null | undefined): 'Residential' | 'Commercial' {
  return /commercial/i.test(String(type ?? '')) ? 'Commercial' : 'Residential';
}

/** Round to the centavo exactly like the website (r2 in js/card.js). */
export function round2(n: number): number {
  return Math.round((n + 1e-9) * 100) / 100;
}

/** Amount for a consumption, or null when consumption is missing, negative or not a number. */
export function computeAmount(type: string | null | undefined, consumption: number | null | undefined): number | null {
  if (consumption == null || !isFinite(consumption) || consumption < 0) return null;
  const t = current[classOf(type)];
  return consumption <= t.minCu ? round2(t.minAmt) : round2(t.minAmt + (consumption - t.minCu) * t.rate);
}

/** Minimum charge of the account's class (the flat amount for a blurred meter). */
export function minimumCharge(type: string | null | undefined): number {
  return round2(current[classOf(type)].minAmt);
}

export type BillingStatus =
  /** `flat` is true for a blurred meter: billed the class minimum, not by usage */
  | { kind: 'amount'; amount: number; flat?: boolean }
  /** consumption is negative: typo or replaced meter - do not bill until confirmed */
  | { kind: 'check' }
  /** nothing to bill: no reading, no previous reading to compare with, or unknown class */
  | { kind: 'none' };

export function billingStatus(
  type: string | null | undefined,
  consumption: number | null | undefined,
  presentReading?: number | null,
  remark?: string | null
): BillingStatus {
  if (remark === 'No reading') return { kind: 'none' };
  if (remark === 'Blurred meter') return { kind: 'amount', amount: minimumCharge(type), flat: true };
  if (presentReading !== undefined && presentReading === null) return { kind: 'none' };
  if (consumption == null || !isFinite(consumption)) return { kind: 'none' };
  if (consumption < 0) return { kind: 'check' };
  const amount = computeAmount(type, consumption);
  return amount === null ? { kind: 'none' } : { kind: 'amount', amount };
}

/** 1234.5 -> "₱1,234.50" (no Intl dependency, so it behaves the same on every device). */
export function formatPeso(n: number): string {
  const fixed = Math.abs(n).toFixed(2);
  const [whole, dec] = fixed.split('.');
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0 ? '-' : ''}₱${withCommas}.${dec}`;
}

/** Consumption for display, without floating-point noise: 12.300000000000001 -> "12.3" */
export function formatCuM(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

/** Late penalty: pen percent of the amount, to the centavo (penalty in js/card.js). */
export function penalty(amount: number): number {
  return Math.round(amount * current.pen + 1e-9) / 100;
}

/**
 * Amount to pay after the due date: current charges + the late penalty, as the
 * website totals it (amount + penalty, to the centavo). Current charges only.
 */
export function amountAfterDue(amount: number): number {
  return round2(amount + penalty(amount));
}
