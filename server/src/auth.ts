import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type { SendResetEmail } from './mail.ts';
import type { Db } from './db.ts';
import { ValidationError } from './money.ts';

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

const COOKIE = 'sobres_session';
const SESSION_DAYS = 30;
const MIN_PASSWORD = 8;

/** scrypt (resistente a fuerza bruta con GPU) con sal aleatoria por usuario. Formato "sal:hash" en hex. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  const actual = await scrypt(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}

// Hash fijo para que un email inexistente tarde lo mismo que uno real (no revela quién tiene cuenta).
const DUMMY_HASH = await hashPassword('dummy-password');

/** En la base de datos solo se guarda el SHA-256 del token: si se filtra la tabla, las sesiones no sirven. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const readCookie = (header: string | undefined, name: string) =>
  header
    ?.split(';')
    .map((c) => c.trim().split('='))
    .find(([k]) => k === name)?.[1];

/** Token de sesión: cabecera Bearer (app nativa) o cookie (navegador). */
const sessionToken = (req: Request) =>
  req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1] ?? readCookie(req.headers.cookie, COOKIE);

/**
 * Límite de intentos fallidos de login por email + IP: 10 cada 15 minutos.
 * shortcut: en memoria, se reinicia con el servidor y no se comparte entre instancias; con varias, pasarlo a la base de datos.
 */
const failures = new Map<string, { count: number; until: number }>();
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 10;

function isLocked(key: string) {
  const f = failures.get(key);
  if (f && f.until < Date.now()) failures.delete(key);
  return (failures.get(key)?.count ?? 0) >= MAX_FAILURES;
}
function recordFailure(key: string) {
  const f = failures.get(key) ?? { count: 0, until: Date.now() + WINDOW_MS };
  f.count++;
  failures.set(key, f);
}

function validEmail(email: unknown) {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 254) {
    throw new ValidationError('Email no válido');
  }
  return email.trim().toLowerCase();
}

function validPassword(password: unknown) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > 200) {
    throw new ValidationError(`La contraseña debe tener entre ${MIN_PASSWORD} y 200 caracteres`);
  }
  return password;
}

function credentials(body: unknown) {
  const { email, password } = (body ?? {}) as Record<string, unknown>;
  return { email: validEmail(email), password: validPassword(password) };
}

const RESET_MINUTES = 60;

export function authRoutes(db: Db, secureCookies: boolean, sendReset: SendResetEmail, publicUrl: string) {
  const router = express.Router();

  /**
   * Navegador: el token va en una cookie HttpOnly que el JavaScript no puede leer.
   * App nativa (`client: "app"`): el token se devuelve en el JSON y la app lo envía como
   * `Authorization: Bearer`. Sin cookies no hay CSRF posible, y el token lo guarda la app.
   */
  async function startSession(req: Request, res: Response, userId: number, email: string, status = 200) {
    const token = randomBytes(32).toString('base64url');
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
      [hashToken(token), userId, SESSION_DAYS],
    );
    if (req.body?.client === 'app') return res.status(status).json({ email, token });
    // HttpOnly: el JavaScript de la página no puede leerla (XSS). SameSite=Lax: otras webs no pueden usarla en POST (CSRF).
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookies,
      maxAge: SESSION_DAYS * 86_400_000,
      path: '/',
    });
    res.status(status).json({ email });
  }

  router.post('/register', async (req, res) => {
    const { email, password } = credentials(req.body);
    const { rows } = await db
      .query<{ id: number }>(
        `WITH u AS (INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id)
         INSERT INTO settings (user_id) SELECT id FROM u RETURNING user_id AS id`,
        [email, await hashPassword(password)],
      )
      .catch((e) => {
        throw e.code === '23505' ? Object.assign(new Error('Ya hay una cuenta con ese email'), { status: 409 }) : e;
      });
    await startSession(req, res, rows[0].id, email, 201);
  });

  router.post('/login', async (req, res) => {
    const { email, password } = credentials(req.body);
    const key = `${email}|${req.ip}`;
    if (isLocked(key)) {
      return res.status(429).json({ error: 'Demasiados intentos. Prueba de nuevo en unos minutos.' });
    }
    const { rows } = await db.query<{ id: number; password_hash: string }>(
      'SELECT id, password_hash FROM users WHERE email = $1',
      [email],
    );
    const ok = await verifyPassword(password, rows[0]?.password_hash ?? DUMMY_HASH);
    if (!rows[0] || !ok) {
      recordFailure(key);
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }
    failures.delete(key);
    await startSession(req, res, rows[0].id, email);
  });

  /** Siempre 204: no revela si el email tiene cuenta. El email se envía sin esperar, para no delatarlo por el tiempo. */
  router.post('/forgot', async (req, res) => {
    const email = validEmail(req.body?.email);
    const { rows } = await db.query<{ id: number }>('SELECT id FROM users WHERE email = $1', [email]);
    if (rows[0]) {
      const token = randomBytes(32).toString('base64url');
      await db.query('DELETE FROM password_resets WHERE user_id = $1 OR expires_at < now()', [rows[0].id]);
      await db.query(
        `INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
        [hashToken(token), rows[0].id, RESET_MINUTES],
      );
      sendReset(email, `${publicUrl}/#reset=${token}`).catch((e) => console.error('No se pudo enviar el email de recuperación:', e.message));
    }
    res.status(204).end();
  });

  /** El token se consume al leerlo (DELETE ... RETURNING): no se puede usar dos veces. Cierra todas las sesiones. */
  router.post('/reset', async (req, res) => {
    const password = validPassword(req.body?.password);
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const { rows } = await db.query<{ user_id: number }>(
      'DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > now() RETURNING user_id',
      [hashToken(token)],
    );
    if (!rows[0]) throw Object.assign(new Error('El enlace no es válido o ha caducado'), { status: 400 });
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(password), rows[0].user_id]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [rows[0].user_id]);
    res.status(204).end();
  });

  /** Con sesión iniciada: pide la contraseña actual y cierra el resto de sesiones (queda solo esta). */
  router.post('/change-password', requireUser(db), async (req, res) => {
    const userId = res.locals.userId as number;
    const key = `pw|${userId}`;
    if (isLocked(key)) return res.status(429).json({ error: 'Demasiados intentos. Prueba de nuevo en unos minutos.' });
    const next = validPassword(req.body?.next);
    const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [userId]);
    const current = typeof req.body?.current === 'string' ? req.body.current : '';
    if (!(await verifyPassword(current, rows[0].password_hash))) {
      recordFailure(key);
      return res.status(401).json({ error: 'La contraseña actual no es correcta' });
    }
    failures.delete(key);
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(next), userId]);
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, hashToken(sessionToken(req)!)]);
    res.status(204).end();
  });

  router.post('/logout', async (req, res) => {
    const token = sessionToken(req);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    res.clearCookie(COOKIE, { path: '/' });
    res.status(204).end();
  });

  return router;
}

/** Exige sesión válida y deja el usuario en res.locals.userId. */
export function requireUser(db: Db): RequestHandler {
  return async (req, res, next) => {
    const token = sessionToken(req);
    const { rows } = token
      ? await db.query<{ user_id: number; email: string }>(
          `SELECT s.user_id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > now()`,
          [hashToken(token)],
        )
      : { rows: [] };
    if (!rows[0]) return res.status(401).json({ error: 'Inicia sesión' });
    res.locals.userId = rows[0].user_id;
    res.locals.email = rows[0].email;
    next();
  };
}
