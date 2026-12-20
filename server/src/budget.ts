import { addDays, addMonths, diffDays } from './dates.ts';
import { splitByWeights, ValidationError } from './money.ts';

export const GROUPS = ['fixed', 'variable', 'savings'] as const;
export type Group = (typeof GROUPS)[number];

/** Porcentaje de la paga para cada grupo, en puntos básicos (5000 = 50 %). Suman 10000. */
export type Rules = Record<Group, number>;

export interface EnvelopeWeight {
  id: number;
  group: Group;
  weight: number;
}

export function validateRules(rules: Rules): Rules {
  const values = GROUPS.map((g) => rules[g]);
  if (values.some((v) => !Number.isInteger(v) || v < 0)) {
    throw new ValidationError('Cada porcentaje debe ser un número entero ≥ 0');
  }
  if (values.reduce((a, b) => a + b, 0) !== 10000) throw new ValidationError('Los porcentajes deben sumar 100 %');
  return rules;
}

/**
 * Reparte una paga entre los sobres en dos pasos: primero por grupo según las reglas
 * (p. ej. 50/30/20) y después dentro de cada grupo según el peso de cada sobre.
 * Un grupo sin sobres no recibe nada: su parte se reparte entre los demás.
 * Garantía: la suma de lo repartido es exactamente la paga.
 */
export function allocateIncome(amount: number, envelopes: EnvelopeWeight[], rules: Rules) {
  const groups = GROUPS.filter((g) => rules[g] > 0 && envelopes.some((e) => e.group === g));
  if (groups.length === 0) throw new ValidationError('Crea al menos un sobre en un grupo con porcentaje > 0');
  const groupTotals = splitByWeights(amount, groups.map((g) => rules[g]));
  return groups.flatMap((g, gi) => {
    const members = envelopes.filter((e) => e.group === g);
    const parts = splitByWeights(groupTotals[gi], members.map((e) => e.weight));
    return members.map((e, i) => ({ envelopeId: e.id, amount: parts[i] }));
  });
}

/** El periodo va de la última paga a un mes después (o desde el día 1 si aún no hay paga). */
export function currentPeriod(lastIncomeDate: string | null, today: string) {
  const start = lastIncomeDate ?? `${today.slice(0, 8)}01`;
  return { start, end: addDays(addMonths(start, 1), -1) };
}

/**
 * Cuánto puedes gastar al día y cuándo se vacía el sobre al ritmo actual.
 * El ritmo es lo gastado en el periodo dividido entre los días transcurridos.
 */
export function forecastEnvelope(p: {
  balance: number;
  spentInPeriod: number;
  period: { start: string; end: string };
  today: string;
}) {
  const daysLeft = Math.max(1, diffDays(p.today, p.period.end) + 1); // incluye hoy
  const dailyAllowance = p.balance > 0 ? Math.floor(p.balance / daysLeft) : 0;
  const elapsed = Math.max(1, diffDays(p.period.start, p.today) + 1);

  let runOutDate: string | null = null;
  if (p.spentInPeriod > 0) {
    runOutDate = p.balance <= 0 ? p.today : addDays(p.today, Math.floor((p.balance * elapsed) / p.spentInPeriod));
  } else if (p.balance < 0) {
    runOutDate = p.today;
  }
  return { dailyAllowance, runOutDate, atRisk: runOutDate !== null && runOutDate <= p.period.end };
}
