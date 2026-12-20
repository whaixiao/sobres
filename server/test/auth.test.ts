import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from '../src/auth.ts';

test('las contraseñas se guardan con sal y se verifican', async () => {
  const a = await hashPassword('mi-clave-secreta');
  const b = await hashPassword('mi-clave-secreta');
  assert.notEqual(a, b); // sal distinta cada vez
  assert.ok(!a.includes('mi-clave-secreta'));
  assert.equal(await verifyPassword('mi-clave-secreta', a), true);
  assert.equal(await verifyPassword('otra-clave', a), false);
});

test('rateLimit corta a la IP que se pasa del máximo', async () => {
  const { rateLimit } = await import('../src/security.ts');
  const limit = rateLimit(2, 60_000);
  const call = () => {
    let status = 200;
    const res = { set() {}, status(s: number) { status = s; return this; }, json() {} };
    limit({ ip: '1.2.3.4' } as never, res as never, () => {});
    return status;
  };
  assert.deepEqual([call(), call(), call()], [200, 200, 429]);
});
