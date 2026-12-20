import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateIncome, currentPeriod, forecastEnvelope, validateRules } from '../src/budget.ts';
import { addMonths, parseDate } from '../src/dates.ts';
import { parseAmount, splitByWeights } from '../src/money.ts';
import { categorize, detectRecurring, parseCsv, parseStatement, upcomingCharges } from '../src/statement.ts';

const RULES = { fixed: 5000, variable: 3000, savings: 2000 };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test('parseAmount convierte a céntimos sin floats', () => {
  assert.equal(parseAmount('1.234,56'), 123456);
  assert.equal(parseAmount('1,234.56'), 123456);
  assert.equal(parseAmount('-12,5'), -1250);
  assert.equal(parseAmount('12 €'), 1200);
  assert.equal(parseAmount('1.234'), 123400); // miles, no decimales
  assert.equal(parseAmount('0,10'), 10);
  assert.equal(parseAmount(',99'), 99);
  assert.equal(parseAmount('1.234.567,8'), 123456780);
  assert.throws(() => parseAmount('12,345,6'));
  assert.throws(() => parseAmount('1,234,56'));
  assert.throws(() => parseAmount('1.23.456,00'));
  assert.throws(() => parseAmount('abc'));
  assert.throws(() => parseAmount('1,2345'));
  assert.throws(() => parseAmount('99999999999'));
});

test('splitByWeights nunca pierde ni crea céntimos', () => {
  assert.deepEqual(splitByWeights(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(splitByWeights(10, [5000, 3000, 2000]), [5, 3, 2]);
  assert.deepEqual(splitByWeights(0, [1, 2]), [0, 0]);
  // Propiedad: para muchos totales y pesos, la suma es exacta y cada parte está a < 1 céntimo de su cuota ideal.
  for (let total = 0; total < 2000; total += 7) {
    for (const weights of [[1], [1, 1, 1], [5000, 3000, 2000], [3, 7, 11, 13], [1, 0, 2]]) {
      const parts = splitByWeights(total, weights);
      assert.equal(sum(parts), total);
      parts.forEach((p, i) => assert.ok(Math.abs(p - (total * weights[i]) / sum(weights)) < 1));
    }
  }
  assert.throws(() => splitByWeights(10, [0, 0]));
  assert.throws(() => splitByWeights(10.5, [1]));
  assert.throws(() => splitByWeights(-1, [1]));
});

test('allocateIncome reparte 50/30/20 y luego por peso dentro del grupo', () => {
  const envelopes = [
    { id: 1, group: 'fixed' as const, weight: 1 },
    { id: 2, group: 'variable' as const, weight: 2 },
    { id: 3, group: 'variable' as const, weight: 1 },
    { id: 4, group: 'savings' as const, weight: 1 },
  ];
  const result = allocateIncome(150001, envelopes, RULES);
  assert.equal(sum(result.map((r) => r.amount)), 150001);
  assert.deepEqual(result, [
    { envelopeId: 1, amount: 75001 },
    { envelopeId: 2, amount: 30000 },
    { envelopeId: 3, amount: 15000 },
    { envelopeId: 4, amount: 30000 },
  ]);
});

test('allocateIncome: un grupo sin sobres cede su parte a los demás', () => {
  const result = allocateIncome(1000, [{ id: 1, group: 'fixed', weight: 1 }, { id: 2, group: 'savings', weight: 1 }], RULES);
  assert.deepEqual(result, [
    { envelopeId: 1, amount: 714 },
    { envelopeId: 2, amount: 286 },
  ]);
  assert.throws(() => allocateIncome(1000, [], RULES));
});

test('validateRules exige enteros que sumen 100 %', () => {
  assert.deepEqual(validateRules(RULES), RULES);
  assert.throws(() => validateRules({ fixed: 5000, variable: 3000, savings: 1000 }));
  assert.throws(() => validateRules({ fixed: 5000.5, variable: 2999.5, savings: 2000 }));
});

test('parseDate y addMonths', () => {
  assert.equal(parseDate('01/03/2026'), '2026-03-01');
  assert.equal(parseDate('5-3-26'), '2026-03-05');
  assert.equal(parseDate('2026-12-20'), '2026-12-20');
  assert.throws(() => parseDate('31/02/2026'));
  assert.throws(() => parseDate('ayer'));
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});

test('forecast: cuánto gastar al día y cuándo se vacía el sobre', () => {
  const period = currentPeriod('2026-03-01', '2026-03-10');
  assert.deepEqual(period, { start: '2026-03-01', end: '2026-03-31' });
  // 10 días, 200 € gastados → 20 €/día; quedan 100 € → se acaba en 5 días.
  assert.deepEqual(forecastEnvelope({ balance: 10000, spentInPeriod: 20000, period, today: '2026-03-10' }), {
    dailyAllowance: 454, // 100 € / 22 días restantes
    runOutDate: '2026-03-15',
    atRisk: true,
  });
  // Sin gastos no hay fecha de agotamiento.
  assert.deepEqual(forecastEnvelope({ balance: 3100, spentInPeriod: 0, period, today: '2026-03-31' }), {
    dailyAllowance: 3100,
    runOutDate: null,
    atRisk: false,
  });
  // Saldo negativo: ya se ha agotado.
  assert.equal(forecastEnvelope({ balance: -500, spentInPeriod: 500, period, today: '2026-03-10' }).runOutDate, '2026-03-10');
  // Sin paga todavía, el periodo es el mes natural.
  assert.deepEqual(currentPeriod(null, '2026-02-10'), { start: '2026-02-01', end: '2026-02-28' });
});

test('parseCsv: separador, comillas y saltos de línea', () => {
  assert.deepEqual(parseCsv('\uFEFFa;b\r\n"x;1";"di ""hola"""\n'), [
    ['a', 'b'],
    ['x;1', 'di "hola"'],
  ]);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
});

test('parseStatement salta el preámbulo del banco e informa filas erróneas', () => {
  const csv = [
    'Cuenta;ES00 1234',
    '',
    'Fecha operación;Fecha valor;Concepto;Importe;Saldo',
    '02/03/2026;02/03/2026;MERCADONA VALENCIA;-45,30;1.000,00',
    '01/03/2026;01/03/2026;NOMINA EMPRESA;1.500,00;1.045,30',
    'mal;;X;-1;0',
  ].join('\n');
  const { rows, errors } = parseStatement(csv);
  assert.deepEqual(rows.map((r) => [r.date, r.amount, r.description]), [
    ['2026-03-02', -4530, 'MERCADONA VALENCIA'],
    ['2026-03-01', 150000, 'NOMINA EMPRESA'],
  ]);
  assert.equal(errors.length, 1);
  assert.throws(() => parseStatement('a;b\n1;2'), /columnas/);
});

test('categorize: reglas primero, luego historial', () => {
  const rules = [{ keyword: 'mercadona', envelopeId: 1 }, { keyword: 'bar', envelopeId: 2 }];
  const history = new Map([['netflix com', 3]]);
  assert.equal(categorize('MERCADONA VALENCIA 123', rules, history), 1);
  assert.equal(categorize('NETFLIX.COM 0503', rules, history), 3);
  assert.equal(categorize('BARBERIA PACO', rules, history), null); // "bar" es palabra completa
  assert.equal(categorize('Cualquier cosa', rules, history), null);
});

test('detectRecurring encuentra cargos mensuales y avisa de los próximos', () => {
  const e = (date: string, description: string, amount = 1299) => ({ date, amount, description, envelopeId: 3 });
  const recurring = detectRecurring([
    e('2026-01-05', 'NETFLIX.COM 0105'),
    e('2026-02-05', 'NETFLIX.COM 0205'),
    e('2026-03-05', 'NETFLIX.COM 0305'),
    e('2026-01-10', 'MERCADONA', 4000),
    e('2026-01-12', 'MERCADONA', 2000), // demasiado seguido
    e('2026-01-20', 'GIMNASIO', 3000),
    e('2026-02-20', 'GIMNASIO', 9000), // importe muy distinto
  ]);
  assert.equal(recurring.length, 1);
  assert.equal(recurring[0].nextDate, '2026-04-05');
  assert.equal(recurring[0].occurrences, 3);
  assert.equal(upcomingCharges(recurring, '2026-04-01').length, 1);
  assert.equal(upcomingCharges(recurring, '2026-03-20').length, 0);
});
