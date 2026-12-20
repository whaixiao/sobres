// El dinero se maneja SIEMPRE en céntimos enteros. Nunca floats: 0.1 + 0.2 !== 0.3.

export class ValidationError extends Error {}

// Límite de la columna INTEGER de Postgres (≈ 21 millones de euros).
export const MAX_CENTS = 2_147_483_647;

/**
 * Convierte un importe escrito por una persona o un banco a céntimos.
 * Acepta "1.234,56", "1,234.56", "-12,5", "12 €", "1.234" (miles).
 * Solo trabaja con cadenas y enteros, sin pasar por coma flotante.
 */
export function parseAmount(input: string): number {
  let s = String(input).replace(/[\s\u00a0€]/g, '');
  let sign = 1;
  if (s.startsWith('-')) {
    sign = -1;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  const sep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let intPart = s;
  let frac = '';
  // Un importe tiene como mucho 2 decimales: si tras el último separador hay 3 cifras, es de miles.
  if (sep !== -1 && s.length - sep - 1 !== 3) {
    intPart = s.slice(0, sep);
    frac = s.slice(sep + 1);
  }
  // Miles: grupos de 3 con un mismo separador, distinto del decimal ("1.234,56" sí, "12,345,6" no).
  const groups = intPart.match(/^\d{1,3}(?:([.,])\d{3}(?:\1\d{3})*)?$/);
  const validInt = /^\d*$/.test(intPart) || (groups !== null && (sep === -1 || groups[1] !== s[sep] || frac === ''));
  intPart = intPart.replace(/[.,]/g, '') || '0';
  if (!validInt || !/^\d{0,2}$/.test(frac)) {
    throw new ValidationError(`Importe no válido: "${input}"`);
  }
  const cents = Number(intPart) * 100 + Number(frac.padEnd(2, '0'));
  if (cents > MAX_CENTS) throw new ValidationError(`Importe demasiado grande: "${input}"`);
  return sign * cents;
}

/**
 * Reparte `total` céntimos en proporción a `weights` sin perder ni crear céntimos:
 * cada parte recibe su suelo y los céntimos sobrantes van a los mayores restos
 * (método del resto mayor). La suma del resultado es exactamente `total`.
 */
export function splitByWeights(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new ValidationError('El total debe ser un entero ≥ 0');
  if (weights.length === 0 || weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new ValidationError('Los pesos deben ser enteros ≥ 0');
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) throw new ValidationError('Los pesos no pueden sumar 0');

  const parts = weights.map((w) => (total * w - ((total * w) % sum)) / sum);
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, remainder: (total * w) % sum }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  for (let k = 0; rest > 0; k++, rest--) parts[order[k].i]++;
  return parts;
}
