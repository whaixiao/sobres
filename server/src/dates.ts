import { ValidationError } from './money.ts';

// Fechas como texto ISO "YYYY-MM-DD": sin horas ni zonas horarias que muevan el día.

const DAY_MS = 86_400_000;

function toUtc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Acepta "2026-03-01", "01/03/2026", "1-3-26", "01.03.2026" (día primero, como los bancos españoles). */
export function parseDate(input: string): string {
  const s = String(input).trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (y < 100) y += 2000;
  } else {
    throw new ValidationError(`Fecha no válida: "${input}"`);
  }
  const iso = fromUtc(Date.UTC(y, m - 1, d));
  // Date.UTC "corrige" el 31/02 a marzo: si cambia, la fecha no existía.
  if (iso !== `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`) {
    throw new ValidationError(`Fecha no válida: "${input}"`);
  }
  return iso;
}

export const addDays = (iso: string, days: number) => fromUtc(toUtc(iso) + days * DAY_MS);

export const diffDays = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);

/** Suma meses conservando el día; si no existe (31 → febrero), usa el último del mes. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)));
}

/** Fecha local de hoy (no UTC, que cerca de medianoche puede dar otro día). */
export const localToday = () => new Date().toLocaleDateString('sv-SE');
