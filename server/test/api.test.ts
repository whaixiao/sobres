import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { migrate } from '../src/db.ts';

// Postgres real en memoria (PGlite): mismas consultas que en producción, sin servidor.
let base: string;
let close: () => void;

before(async () => {
  const db = new PGlite();
  await migrate(db);
  const server = createApp(db, { today: () => '2026-03-10', registerLimit: 1000 }).listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  close = () => server.close();
});
after(() => close());

/** Cliente HTTP con su propia cookie de sesión, como un navegador. */
function client() {
  let cookie = '';
  return async function call(method: string, path: string, body?: unknown, csv?: string) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': csv ? 'text/csv' : 'application/json', cookie },
      body: csv ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: res.status === 204 ? null : await res.json(), setCookie: set };
  };
}

test('flujo completo: sobres, paga, gastos, importación y previsión', async () => {
  const call = client();
  assert.equal((await call('POST', '/auth/register', { email: 'Ana@Example.com', password: 'contraseña-segura' })).status, 201);

  const ids: Record<string, number> = {};
  for (const [name, group, weight] of [
    ['Alquiler', 'fixed', 1],
    ['Comida', 'variable', 2],
    ['Ocio', 'variable', 1],
    ['Ahorro', 'savings', 1],
  ] as const) {
    const r = await call('POST', '/envelopes', { name, group, weight });
    assert.equal(r.status, 201);
    ids[name] = r.body.id;
  }
  assert.equal((await call('POST', '/envelopes', { name: 'Ocio', group: 'variable' })).status, 409);
  assert.equal((await call('POST', '/envelopes', { name: 'X', group: 'otro' })).status, 400);

  const income = await call('POST', '/incomes', { date: '01/03/2026', amount: '1.500,00' });
  assert.equal(income.status, 201);
  assert.equal(income.body.allocation.reduce((s: number, a: { amount: number }) => s + a.amount, 0), 150000);

  assert.equal((await call('POST', '/keyword-rules', { keyword: 'mercadona', envelopeId: ids.Comida })).status, 201);
  assert.equal((await call('POST', '/keyword-rules', { keyword: '123', envelopeId: ids.Comida })).status, 400);
  assert.equal((await call('POST', '/transactions', { date: '2026-03-02', amount: '60', description: 'Cine', envelopeId: ids.Ocio })).status, 201);

  const csv = 'Fecha;Concepto;Importe\n03/03/2026;MERCADONA;-45,30\n03/03/2026;MERCADONA;-45,30\n04/03/2026;Bizum Ana;-10\n01/03/2026;NOMINA;1500\n';
  const first = await call('POST', '/import', undefined, csv);
  assert.deepEqual(first.body, { imported: 3, duplicates: 0, uncategorized: 1, skippedIncomes: 1, errors: [] });
  const again = await call('POST', '/import', undefined, csv);
  assert.deepEqual(again.body, { imported: 0, duplicates: 3, uncategorized: 0, skippedIncomes: 1, errors: [] });
  assert.equal((await call('POST', '/import', undefined, 'hola')).status, 400);

  const summary = (await call('GET', '/summary')).body;
  assert.deepEqual(summary.period, { start: '2026-03-01', end: '2026-03-31' });
  const byName = Object.fromEntries(summary.envelopes.map((e: { name: string }) => [e.name, e]));
  assert.equal(byName.Alquiler.balance, 75000);
  assert.equal(byName.Comida.balance, 30000 - 9060);
  // Ocio: 150 € recibidos, 60 € gastados en 10 días → al ritmo de 6 €/día dura 15 días más.
  assert.equal(byName.Ocio.balance, 9000);
  assert.equal(byName.Ocio.runOutDate, '2026-03-25');
  assert.equal(byName.Ocio.atRisk, true);

  // El Bizum quedó sin sobre: se asigna a mano y la próxima vez se categoriza solo por historial.
  const bizum = summary.transactions.find((t: { description: string }) => t.description === 'Bizum Ana');
  assert.equal(bizum.envelopeId, null);
  assert.equal((await call('PATCH', `/transactions/${bizum.id}`, { envelopeId: ids.Ocio })).status, 204);
  const later = await call('POST', '/import', undefined, 'Fecha;Concepto;Importe\n05/03/2026;Bizum Ana;-5\n');
  assert.equal(later.body.uncategorized, 0);

  assert.equal((await call('PUT', '/rules', { fixed: 6000, variable: 2000, savings: 1000 })).status, 400);
  assert.equal((await call('PUT', '/rules', { fixed: 6000, variable: 2000, savings: 2000 })).status, 200);
  assert.equal((await call('GET', '/nada')).status, 404);
});

test('sin sesión no se accede a nada', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/summary')).status, 401);
  assert.equal((await anon('POST', '/envelopes', { name: 'X', group: 'fixed' })).status, 401);
  assert.equal((await anon('GET', '/health')).status, 200);
});

test('cada usuario solo ve y toca sus propios datos', async () => {
  const ana = client();
  const bea = client();
  await ana('POST', '/auth/register', { email: 'ana2@example.com', password: 'contraseña-ana' });
  await bea('POST', '/auth/register', { email: 'bea@example.com', password: 'contraseña-bea' });

  const anaEnvelope = (await ana('POST', '/envelopes', { name: 'Comida', group: 'variable' })).body.id;
  // El mismo nombre de sobre está permitido en otra cuenta.
  assert.equal((await bea('POST', '/envelopes', { name: 'Comida', group: 'variable' })).status, 201);
  const anaTx = (await ana('POST', '/transactions', { date: '2026-03-02', amount: '5', description: 'Pan', envelopeId: anaEnvelope })).body.id;

  const beaSummary = (await bea('GET', '/summary')).body;
  assert.equal(beaSummary.envelopes.length, 1);
  assert.equal(beaSummary.transactions.length, 0);

  // Bea no puede usar ni modificar lo de Ana aunque adivine los ids.
  assert.equal((await bea('POST', '/transactions', { date: '2026-03-02', amount: '5', description: 'X', envelopeId: anaEnvelope })).status, 400);
  assert.equal((await bea('POST', '/keyword-rules', { keyword: 'pan', envelopeId: anaEnvelope })).status, 400);
  await bea('PATCH', `/transactions/${anaTx}`, { envelopeId: null });
  await bea('DELETE', `/envelopes/${anaEnvelope}`);
  const anaSummary = (await ana('GET', '/summary')).body;
  assert.equal(anaSummary.envelopes.length, 1);
  assert.equal(anaSummary.transactions[0].envelopeId, anaEnvelope);

  // El mismo extracto importado por dos personas no choca entre cuentas.
  const csv = 'Fecha;Concepto;Importe\n03/03/2026;MERCADONA;-45,30\n';
  assert.equal((await ana('POST', '/import', undefined, csv)).body.imported, 1);
  assert.equal((await bea('POST', '/import', undefined, csv)).body.imported, 1);
});

test('registro, login, cookie segura y cierre de sesión', async () => {
  const call = client();
  const reg = await call('POST', '/auth/register', { email: 'carlos@example.com', password: 'una-clave-larga' });
  assert.equal(reg.status, 201);
  assert.match(reg.setCookie!, /HttpOnly/);
  assert.match(reg.setCookie!, /SameSite=Lax/);

  assert.equal((await client()('POST', '/auth/register', { email: 'CARLOS@example.com', password: 'otra-clave-larga' })).status, 409);
  assert.equal((await client()('POST', '/auth/register', { email: 'no-es-email', password: 'una-clave-larga' })).status, 400);
  assert.equal((await client()('POST', '/auth/register', { email: 'x@example.com', password: 'corta' })).status, 400);

  // Desde otro dispositivo (otro cliente) se entra con la misma cuenta y se ven los mismos datos.
  await call('POST', '/envelopes', { name: 'Ocio', group: 'variable' });
  const movil = client();
  assert.equal((await movil('POST', '/auth/login', { email: 'carlos@example.com', password: 'mala-clave' })).status, 401);
  assert.equal((await movil('POST', '/auth/login', { email: 'Carlos@Example.com', password: 'una-clave-larga' })).status, 200);
  assert.equal((await movil('GET', '/auth/me')).body.email, 'carlos@example.com');
  assert.equal((await movil('GET', '/summary')).body.envelopes[0].name, 'Ocio');

  assert.equal((await movil('POST', '/auth/logout')).status, 204);
  assert.equal((await movil('GET', '/summary')).status, 401);
  assert.equal((await call('GET', '/summary')).status, 200); // la sesión del PC sigue viva
});

test('bloquea el login tras 10 intentos fallidos', async () => {
  const call = client();
  await call('POST', '/auth/register', { email: 'dani@example.com', password: 'clave-correcta' });
  const attacker = client();
  for (let i = 0; i < 10; i++) {
    assert.equal((await attacker('POST', '/auth/login', { email: 'dani@example.com', password: 'probando-' + i })).status, 401);
  }
  assert.equal((await attacker('POST', '/auth/login', { email: 'dani@example.com', password: 'clave-correcta' })).status, 429);
});

test('app nativa: login con token Bearer, sin cookies', async () => {
  const post = (path: string, body: unknown, token?: string) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  const reg = await post('/auth/register', { email: 'movil@example.com', password: 'clave-del-movil', client: 'app' });
  assert.equal(reg.status, 201);
  assert.equal(reg.headers.get('set-cookie'), null); // la app no recibe cookie
  const { token } = await reg.json();
  assert.match(token, /^[\w-]{43}$/);

  const login = await post('/auth/login', { email: 'movil@example.com', password: 'clave-del-movil', client: 'app' });
  const second = (await login.json()).token;
  assert.notEqual(second, token); // cada dispositivo tiene su propia sesión

  const me = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${second}` } });
  assert.equal((await me.json()).email, 'movil@example.com');
  assert.equal((await fetch(`${base}/summary`, { headers: { authorization: 'Bearer inventado' } })).status, 401);

  assert.equal((await post('/auth/logout', {}, second)).status, 204);
  assert.equal((await fetch(`${base}/summary`, { headers: { authorization: `Bearer ${second}` } })).status, 401);
  assert.equal((await fetch(`${base}/summary`, { headers: { authorization: `Bearer ${token}` } })).status, 200);
});
