import express, { type ErrorRequestHandler, type Response } from 'express';
import { authRoutes, requireUser } from './auth.ts';
import { allocateIncome, currentPeriod, forecastEnvelope, GROUPS, validateRules, type Group } from './budget.ts';
import { addDays, localToday, parseDate } from './dates.ts';
import type { Db } from './db.ts';
import { parseAmount, ValidationError } from './money.ts';
import { sendResetEmail, type SendResetEmail } from './mail.ts';
import { rateLimit, securityHeaders } from './security.ts';
import { categorize, detectRecurring, normalizeDescription, parseStatement, upcomingCharges } from './statement.ts';

const text = (v: unknown, field: string) => {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`Falta el campo "${field}"`);
  return v.trim();
};
const positiveInt = (v: unknown, field: string) => {
  if (!Number.isSafeInteger(v) || (v as number) <= 0) throw new ValidationError(`"${field}" debe ser un entero > 0`);
  return v as number;
};
const group = (v: unknown): Group => {
  if (!GROUPS.includes(v as Group)) throw new ValidationError(`Grupo no válido: ${String(v)}`);
  return v as Group;
};
/** El usuario escribe "12,50": el servidor es el único que convierte a céntimos. */
const positiveAmount = (v: unknown) => {
  const cents = parseAmount(text(v, 'amount'));
  if (cents <= 0) throw new ValidationError('El importe debe ser mayor que 0');
  return cents;
};
const uid = (res: Response) => res.locals.userId as number;

export function createApp(db: Db, opts: { today?: () => string; secureCookies?: boolean; registerLimit?: number; sendResetEmail?: SendResetEmail; publicUrl?: string } = {}) {
  const today = opts.today ?? localToday;
  const app = express();
  // Medido en producción: X-Forwarded-For = cliente, Cloudflare, proxy de Render, y el socket es otro proxy interno.
  // Con 3 saltos req.ip es el cliente real; lo que él ponga en X-Forwarded-For queda a la izquierda y se ignora.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 3));
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', rateLimit(300, 60_000)); // uso normal de sobra; un bot no
  // Crear cuentas es lo que más interesa a un bot: 5 por IP y hora.
  app.use('/api/auth/register', rateLimit(opts.registerLimit ?? 5, 3_600_000, 'Demasiados registros desde esta red. Prueba más tarde.'));

  // Recuperar contraseña manda emails y prueba tokens: límites bajos por IP.
  app.use('/api/auth/forgot', rateLimit(opts.registerLimit ?? 5, 3_600_000));
  app.use('/api/auth/reset', rateLimit(opts.registerLimit ?? 10, 3_600_000));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRoutes(db, opts.secureCookies ?? false, opts.sendResetEmail ?? sendResetEmail, opts.publicUrl ?? process.env.PUBLIC_URL ?? 'https://sobres-04mu.onrender.com'));

  // Todo lo que hay debajo exige sesión, y cada consulta filtra por el usuario de la sesión.
  app.use('/api', requireUser(db));

  app.get('/api/auth/me', (_req, res) => {
    res.json({ email: res.locals.email });
  });

  async function getRules(userId: number) {
    const { rows } = await db.query(
      'SELECT fixed_bps, variable_bps, savings_bps FROM settings WHERE user_id = $1',
      [userId],
    );
    return { fixed: rows[0].fixed_bps, variable: rows[0].variable_bps, savings: rows[0].savings_bps };
  }

  app.get('/api/summary', async (_req, res) => {
    const user = uid(res);
    const now = today();
    const last = await db.query('SELECT max(date)::text AS d FROM incomes WHERE user_id = $1 AND date <= $2', [user, now]);
    const period = currentPeriod(last.rows[0].d, now);

    const envelopes = await db.query(
      `SELECT e.id, e.name, e.grp AS "group", e.weight,
         (COALESCE((SELECT sum(amount) FROM allocations a WHERE a.user_id = $1 AND a.envelope_id = e.id), 0)
          - COALESCE((SELECT sum(amount) FROM transactions t WHERE t.user_id = $1 AND t.envelope_id = e.id), 0))::int AS balance,
         COALESCE((SELECT sum(amount) FROM transactions t
                   WHERE t.user_id = $1 AND t.envelope_id = e.id AND t.date >= $2), 0)::int AS "spentInPeriod"
       FROM envelopes e
       WHERE e.user_id = $1
       ORDER BY array_position(ARRAY['fixed', 'variable', 'savings'], e.grp), e.name`,
      [user, period.start],
    );
    // Para detectar cargos mensuales basta con algo más de un año de historial.
    const history = await db.query<{ date: string; amount: number; description: string; envelopeId: number | null }>(
      `SELECT date::text, amount, description, envelope_id AS "envelopeId"
       FROM transactions WHERE user_id = $1 AND date >= $2`,
      [user, addDays(now, -400)],
    );
    const recent = await db.query(
      `SELECT id, date::text, amount, description, envelope_id AS "envelopeId"
       FROM transactions WHERE user_id = $1 ORDER BY date DESC, id DESC LIMIT 50`,
      [user],
    );
    const rules = await db.query(
      'SELECT id, keyword, envelope_id AS "envelopeId" FROM rules WHERE user_id = $1 ORDER BY id',
      [user],
    );

    res.json({
      today: now,
      period,
      rules: await getRules(user),
      envelopes: envelopes.rows.map((e) => ({
        ...e,
        ...forecastEnvelope({ balance: e.balance, spentInPeriod: e.spentInPeriod, period, today: now }),
      })),
      upcoming: upcomingCharges(detectRecurring(history.rows), now),
      transactions: recent.rows,
      keywordRules: rules.rows,
    });
  });

  app.put('/api/rules', async (req, res) => {
    const r = validateRules({ fixed: req.body?.fixed, variable: req.body?.variable, savings: req.body?.savings });
    await db.query('UPDATE settings SET fixed_bps = $1, variable_bps = $2, savings_bps = $3 WHERE user_id = $4', [
      r.fixed,
      r.variable,
      r.savings,
      uid(res),
    ]);
    res.json(r);
  });

  app.post('/api/envelopes', async (req, res) => {
    const { rows } = await db.query(
      'INSERT INTO envelopes (user_id, name, grp, weight) VALUES ($1, $2, $3, $4) RETURNING id',
      [uid(res), text(req.body?.name, 'name'), group(req.body?.group), positiveInt(req.body?.weight ?? 1, 'weight')],
    );
    res.status(201).json(rows[0]);
  });

  app.delete('/api/envelopes/:id', async (req, res) => {
    await db.query('DELETE FROM envelopes WHERE id = $1 AND user_id = $2', [
      positiveInt(Number(req.params.id), 'id'),
      uid(res),
    ]);
    res.status(204).end();
  });

  app.post('/api/incomes', async (req, res) => {
    const user = uid(res);
    const date = parseDate(text(req.body?.date, 'date'));
    const amount = positiveAmount(req.body?.amount);
    const envelopes = await db.query<{ id: number; group: Group; weight: number }>(
      'SELECT id, grp AS "group", weight FROM envelopes WHERE user_id = $1 ORDER BY id',
      [user],
    );
    const allocation = allocateIncome(amount, envelopes.rows, await getRules(user));
    // Una sola sentencia: la paga y su reparto se guardan juntos o no se guarda nada.
    await db.query(
      `WITH i AS (INSERT INTO incomes (user_id, date, amount, description) VALUES ($1, $2, $3, $4) RETURNING id)
       INSERT INTO allocations (user_id, income_id, envelope_id, amount)
       SELECT $1, i.id, a.envelope_id, a.amount FROM i, unnest($5::int[], $6::int[]) AS a(envelope_id, amount)`,
      [
        user,
        date,
        amount,
        typeof req.body?.description === 'string' ? req.body.description.trim() : '',
        allocation.map((a) => a.envelopeId),
        allocation.map((a) => a.amount),
      ],
    );
    res.status(201).json({ amount, allocation });
  });

  app.post('/api/transactions', async (req, res) => {
    const envelopeId = req.body?.envelopeId == null ? null : positiveInt(req.body.envelopeId, 'envelopeId');
    const { rows } = await db.query(
      `INSERT INTO transactions (user_id, date, amount, description, envelope_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        uid(res),
        parseDate(text(req.body?.date, 'date')),
        positiveAmount(req.body?.amount),
        text(req.body?.description, 'description'),
        envelopeId,
      ],
    );
    res.status(201).json(rows[0]);
  });

  app.patch('/api/transactions/:id', async (req, res) => {
    const envelopeId = req.body?.envelopeId == null ? null : positiveInt(req.body.envelopeId, 'envelopeId');
    await db.query('UPDATE transactions SET envelope_id = $1 WHERE id = $2 AND user_id = $3', [
      envelopeId,
      positiveInt(Number(req.params.id), 'id'),
      uid(res),
    ]);
    res.status(204).end();
  });

  app.post('/api/keyword-rules', async (req, res) => {
    const keyword = text(req.body?.keyword, 'keyword');
    if (!normalizeDescription(keyword)) throw new ValidationError('La palabra clave debe contener letras');
    const { rows } = await db.query(
      'INSERT INTO rules (user_id, keyword, envelope_id) VALUES ($1, $2, $3) RETURNING id',
      [uid(res), keyword, positiveInt(req.body?.envelopeId, 'envelopeId')],
    );
    res.status(201).json(rows[0]);
  });

  app.delete('/api/keyword-rules/:id', async (req, res) => {
    await db.query('DELETE FROM rules WHERE id = $1 AND user_id = $2', [
      positiveInt(Number(req.params.id), 'id'),
      uid(res),
    ]);
    res.status(204).end();
  });

  // shortcut: el CSV debe venir en UTF-8; si tu banco exporta en Latin-1, conviértelo antes.
  // Solo text/csv: un formulario de otra web no puede enviar ese tipo (protección CSRF extra).
  app.post('/api/import', express.text({ type: 'text/csv', limit: '5mb' }), async (req, res) => {
    const user = uid(res);
    if (typeof req.body !== 'string' || !req.body.trim()) throw new ValidationError('Envía el CSV como text/csv');
    let statement;
    try {
      statement = parseStatement(req.body);
    } catch (e) {
      throw new ValidationError((e as Error).message);
    }
    const expenses = statement.rows.filter((r) => r.amount < 0);

    const rules = await db.query<{ keyword: string; envelopeId: number }>(
      'SELECT keyword, envelope_id AS "envelopeId" FROM rules WHERE user_id = $1 ORDER BY id',
      [user],
    );
    const past = await db.query<{ description: string; envelope_id: number }>(
      'SELECT description, envelope_id FROM transactions WHERE user_id = $1 AND envelope_id IS NOT NULL ORDER BY id',
      [user],
    );
    // Lo último que el usuario asignó a un concepto gana.
    const history = new Map(past.rows.map((t) => [normalizeDescription(t.description), t.envelope_id]));

    // La huella incluye cuántas veces se repite el movimiento en el archivo: dos cafés iguales
    // el mismo día son dos gastos, pero reimportar el mismo extracto no duplica nada.
    const seen = new Map<string, number>();
    const hashes = expenses.map((e) => {
      const key = `${e.date}|${e.amount}|${e.description}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return `${key}|${n}`;
    });

    const inserted = await db.query<{ envelope_id: number | null }>(
      `INSERT INTO transactions (user_id, date, amount, description, envelope_id, import_hash)
       SELECT $1, * FROM unnest($2::date[], $3::int[], $4::text[], $5::int[], $6::text[])
       ON CONFLICT (user_id, import_hash) DO NOTHING
       RETURNING envelope_id`,
      [
        user,
        expenses.map((e) => e.date),
        expenses.map((e) => -e.amount),
        expenses.map((e) => e.description),
        expenses.map((e) => categorize(e.description, rules.rows, history)),
        hashes,
      ],
    );

    res.json({
      imported: inserted.rows.length,
      duplicates: expenses.length - inserted.rows.length,
      uncategorized: inserted.rows.filter((r) => r.envelope_id === null).length,
      skippedIncomes: statement.rows.length - expenses.length,
      errors: statement.errors,
    });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'No encontrado' });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
    if (err.code === '23505') return res.status(409).json({ error: 'Ya existe' });
    if (typeof err.code === 'string' && err.code.startsWith('23')) {
      return res.status(400).json({ error: 'Datos no válidos (¿existe ese sobre?)' });
    }
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  };
  app.use(onError);
  return app;
}
