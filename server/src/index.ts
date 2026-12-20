import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { migrate, openDb } from './db.ts';

const db = await openDb();
await migrate(db);

const app = createApp(db);
// En producción sirve también la web ya compilada: un solo proceso, todo local.
app.use(express.static(fileURLToPath(new URL('../../web/dist', import.meta.url))));

const port = Number(process.env.PORT ?? 3000);
// Sin autenticación: por defecto solo acepta conexiones desde este ordenador.
const host = process.env.HOST ?? '127.0.0.1';
app.listen(port, host, () => {
  console.log(`Sobres escuchando en http://${host}:${port} (${process.env.DATABASE_URL ? 'PostgreSQL' : 'PGlite local'})`);
});
