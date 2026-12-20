import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import { migrate } from '../src/db.ts';

test('cambiar y recuperar contraseña', async () => {
  const db = new PGlite();
  await migrate(db);
  const sent: { to: string; link: string }[] = [];
  const server = createApp(db, {
    registerLimit: 1000,
    publicUrl: 'https://x.test',
    sendResetEmail: async (to, link) => void sent.push({ to, link }),
  }).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api/auth`;
  const post = async (path: string, body: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const login = (password: string) => post('/login', { email: 'ana@example.com', password });

  try {
    const reg = await post('/register', { email: 'ana@example.com', password: 'clave-original', client: 'app' });
    const t1 = reg.body.token as string;
    const t2 = (await post('/login', { email: 'ana@example.com', password: 'clave-original', client: 'app' })).body.token as string;

    // Cambiar: pide la actual, y cierra las demás sesiones pero no esta.
    assert.equal((await post('/change-password', { current: 'mala', next: 'clave-nueva-1' }, t1)).status, 401);
    assert.equal((await post('/change-password', { current: 'clave-original', next: 'corta' }, t1)).status, 400);
    assert.equal((await post('/change-password', { current: 'clave-original', next: 'clave-nueva-1' }, t1)).status, 204);
    assert.equal((await login('clave-original')).status, 401);
    assert.equal((await login('clave-nueva-1')).status, 200);
    assert.equal((await post('/change-password', { current: 'x', next: 'clave-nueva-2' })).status, 401); // sin sesión
    assert.equal((await post('/logout', {}, t2)).status, 204); // t2 ya no existía: no falla
    const me = await fetch(base + '/me', { headers: { authorization: `Bearer ${t2}` } });
    assert.equal(me.status, 401);

    // Recuperar: no revela si el email existe, y solo manda email si hay cuenta.
    assert.equal((await post('/forgot', { email: 'nadie@example.com' })).status, 204);
    assert.equal(sent.length, 0);
    assert.equal((await post('/forgot', { email: 'ana@example.com' })).status, 204);
    assert.equal(sent.length, 1);
    const token = sent[0].link.split('#reset=')[1];
    assert.ok(sent[0].link.startsWith('https://x.test/#reset='));

    assert.equal((await post('/reset', { token: 'falso', password: 'otra-clave-123' })).status, 400);
    assert.equal((await post('/reset', { token, password: 'otra-clave-123' })).status, 204);
    assert.equal((await post('/reset', { token, password: 'otra-clave-456' })).status, 400); // un solo uso
    assert.equal((await login('clave-nueva-1')).status, 401);
    assert.equal((await login('otra-clave-123')).status, 200);
  } finally {
    server.close();
  }
});
