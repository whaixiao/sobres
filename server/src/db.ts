import pg from 'pg';

/** Lo único que la app necesita de la base de datos. Lo cumplen pg.Pool y PGlite. */
export interface Db {
  query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/**
 * Con DATABASE_URL usa PostgreSQL. Sin ella, PGlite (Postgres embebido) guarda
 * los datos en una carpeta local: nada sale de tu ordenador.
 */
export async function openDb(url = process.env.DATABASE_URL): Promise<Db> {
  if (url) return new pg.Pool({ connectionString: url });
  const { PGlite } = await import('@electric-sql/pglite');
  return new PGlite(process.env.PGLITE_DIR ?? './data');
}

// Importes en céntimos (INTEGER): nunca NUMERIC con floats ni REAL.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (
    id INT PRIMARY KEY CHECK (id = 1),
    fixed_bps INT NOT NULL, variable_bps INT NOT NULL, savings_bps INT NOT NULL,
    CHECK (fixed_bps + variable_bps + savings_bps = 10000))`,
  `INSERT INTO settings VALUES (1, 5000, 3000, 2000) ON CONFLICT DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS envelopes (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    grp TEXT NOT NULL CHECK (grp IN ('fixed', 'variable', 'savings')),
    weight INT NOT NULL DEFAULT 1 CHECK (weight > 0))`,
  `CREATE TABLE IF NOT EXISTS incomes (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    amount INT NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS allocations (
    income_id INT NOT NULL REFERENCES incomes ON DELETE CASCADE,
    envelope_id INT NOT NULL REFERENCES envelopes ON DELETE CASCADE,
    amount INT NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (income_id, envelope_id))`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    amount INT NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL,
    envelope_id INT REFERENCES envelopes ON DELETE SET NULL,
    import_hash TEXT UNIQUE)`,
  `CREATE INDEX IF NOT EXISTS transactions_envelope_date ON transactions (envelope_id, date)`,
  `CREATE TABLE IF NOT EXISTS rules (
    id SERIAL PRIMARY KEY,
    keyword TEXT NOT NULL,
    envelope_id INT NOT NULL REFERENCES envelopes ON DELETE CASCADE)`,
];

export async function migrate(db: Db) {
  for (const sql of SCHEMA) await db.query(sql);
}
