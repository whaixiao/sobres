import { addDays, addMonths, diffDays, parseDate } from './dates.ts';
import { parseAmount } from './money.ts';

// Importación de extractos CSV, categorización y detección de cobros recurrentes.

const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** "NETFLIX.COM 12/03 Tarj.*1234" → "netflix com tarj": sin cifras ni símbolos, para comparar conceptos. */
export const normalizeDescription = (s: string) =>
  fold(s).replace(/[^a-z]+/g, ' ').replace(/\s+/g, ' ').trim();

const count = (s: string, ch: string) => s.split(ch).length - 1;

/** CSV con comillas (RFC 4180). Detecta el separador (; , o tabulador) en la primera línea. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = [';', '\t'].reduce((best, d) => (count(firstLine, d) > count(firstLine, best) ? d : best), ',');

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"') {
      quoted = true;
    } else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((f) => f.trim()));
}

const COLUMNS = {
  date: ['fecha', 'date', 'f. valor', 'f.valor'],
  description: ['concepto', 'descripcion', 'description', 'movimiento', 'detalle', 'concept'],
  amount: ['importe', 'amount', 'cantidad'],
};

export interface StatementRow {
  line: number;
  date: string;
  amount: number; // céntimos; negativo = gasto
  description: string;
}

/**
 * Lee un extracto bancario. Busca la fila de cabecera (los bancos suelen poner
 * líneas de resumen antes) y las columnas por nombre. Las filas erróneas se
 * informan sin abortar la importación.
 */
export function parseStatement(text: string) {
  const rows = parseCsv(text);
  const find = (header: string[], names: string[]) =>
    header.findIndex((h) => names.some((n) => fold(h).startsWith(n)));

  const headerAt = rows.findIndex((r) => Object.values(COLUMNS).every((names) => find(r, names) !== -1));
  if (headerAt === -1) {
    throw new Error('No encuentro las columnas fecha, concepto e importe en el CSV');
  }
  const header = rows[headerAt];
  const col = {
    date: find(header, COLUMNS.date),
    description: find(header, COLUMNS.description),
    amount: find(header, COLUMNS.amount),
  };

  const parsed: StatementRow[] = [];
  const errors: string[] = [];
  rows.slice(headerAt + 1).forEach((r, i) => {
    const line = headerAt + i + 2;
    try {
      parsed.push({
        line,
        date: parseDate(r[col.date] ?? ''),
        amount: parseAmount(r[col.amount] ?? ''),
        description: (r[col.description] ?? '').trim(),
      });
    } catch (e) {
      errors.push(`Fila ${line}: ${(e as Error).message}`);
    }
  });
  return { rows: parsed, errors };
}

export interface KeywordRule {
  keyword: string;
  envelopeId: number;
}

/**
 * Elige sobre para un movimiento: primero las reglas por palabra clave (en orden),
 * después lo que se hizo antes con un concepto igual (`history`). Si no, null.
 */
export function categorize(description: string, rules: KeywordRule[], history: Map<string, number>): number | null {
  const d = normalizeDescription(description);
  const rule = rules.find((r) => {
    const k = normalizeDescription(r.keyword);
    return k !== '' && ` ${d} `.includes(` ${k} `);
  });
  return rule ? rule.envelopeId : (history.get(d) ?? null);
}

export interface Expense {
  date: string;
  amount: number;
  description: string;
  envelopeId: number | null;
}

/**
 * Un cargo es recurrente si el mismo concepto aparece al menos 2 veces,
 * cada ~mes (26–35 días) y con importes parecidos (±20 %).
 */
export function detectRecurring(expenses: Expense[]) {
  const byConcept = new Map<string, Expense[]>();
  for (const e of expenses) {
    const key = normalizeDescription(e.description);
    if (key) byConcept.set(key, [...(byConcept.get(key) ?? []), e]);
  }
  const result = [];
  for (const list of byConcept.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const monthly = list.slice(1).every((e, i) => {
      const gap = diffDays(list[i].date, e.date);
      return gap >= 26 && gap <= 35;
    });
    const amounts = list.map((e) => e.amount);
    if (!monthly || Math.max(...amounts) > Math.min(...amounts) * 1.2) continue;
    const last = list[list.length - 1];
    result.push({ ...last, nextDate: addMonths(last.date, 1), occurrences: list.length });
  }
  return result.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}

/** Cobros recurrentes que caen entre hoy y dentro de `days` días. */
export const upcomingCharges = (recurring: ReturnType<typeof detectRecurring>, today: string, days = 7) =>
  recurring.filter((r) => r.nextDate >= today && r.nextDate <= addDays(today, days));
