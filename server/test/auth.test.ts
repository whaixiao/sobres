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
