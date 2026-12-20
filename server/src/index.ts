import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { migrate, openDb } from './db.ts';

const db = await openDb();
await migrate(db);

// En producción (HTTPS) la cookie de sesión solo viaja cifrada.
const app = createApp(db, { secureCookies: process.env.NODE_ENV === 'production' });
// Sirve también la web compilada: mismo origen que la API, así la cookie de sesión funciona sin CORS.
app.use(express.static(fileURLToPath(new URL('../../web/dist', import.meta.url))));

const port = Number(process.env.PORT ?? 3000);
// Por defecto solo acepta conexiones desde este ordenador; en un servidor se pone HOST=0.0.0.0.
const host = process.env.HOST ?? '127.0.0.1';
app.listen(port, host, () => {
  console.log(`Sobres escuchando en http://${host}:${port} (${process.env.DATABASE_URL ? 'PostgreSQL' : 'PGlite local'})`);
});
