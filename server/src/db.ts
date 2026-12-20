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
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    // Neon/Render cierran conexiones inactivas: sin este manejador, ese error tumbaría el proceso.
    pool.on('error', (err) => console.error('Conexión a PostgreSQL perdida:', err.message));
    return pool;
  }
  const { PGlite } = await import('@electric-sql/pglite');
  return new PGlite(process.env.PGLITE_DIR ?? './data');
}

// Importes en céntimos (INTEGER): nunca NUMERIC con floats ni REAL.
// Cada fila lleva user_id, y las referencias a sobres son claves compuestas (user_id, envelope_id):
// la propia base de datos impide apuntar al sobre de otro usuario.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (
    user_id INT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    fixed_bps INT NOT NULL DEFAULT 5000,
    variable_bps INT NOT NULL DEFAULT 3000,
    savings_bps INT NOT NULL DEFAULT 2000,
    CHECK (fixed_bps + variable_bps + savings_bps = 10000))`,
  `CREATE TABLE IF NOT EXISTS envelopes (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL,
    grp TEXT NOT NULL CHECK (grp IN ('fixed', 'variable', 'savings')),
    weight INT NOT NULL DEFAULT 1 CHECK (weight > 0),
    UNIQUE (user_id, name),
    UNIQUE (user_id, id))`,
  `CREATE TABLE IF NOT EXISTS incomes (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users ON DELETE CASCADE,
    date DATE NOT NULL,
    amount INT NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL DEFAULT '',
    UNIQUE (user_id, id))`,
  `CREATE TABLE IF NOT EXISTS allocations (
    user_id INT NOT NULL,
    income_id INT NOT NULL,
    envelope_id INT NOT NULL,
    amount INT NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (income_id, envelope_id),
    FOREIGN KEY (user_id, income_id) REFERENCES incomes (user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, envelope_id) REFERENCES envelopes (user_id, id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users ON DELETE CASCADE,
    date DATE NOT NULL,
    amount INT NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL,
    envelope_id INT,
    import_hash TEXT,
    UNIQUE (user_id, import_hash),
    FOREIGN KEY (user_id, envelope_id) REFERENCES envelopes (user_id, id) ON DELETE SET NULL (envelope_id))`,
  `CREATE INDEX IF NOT EXISTS transactions_user_date ON transactions (user_id, date)`,
  `CREATE TABLE IF NOT EXISTS rules (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    keyword TEXT NOT NULL,
    FOREIGN KEY (user_id, envelope_id) REFERENCES envelopes (user_id, id) ON DELETE CASCADE,
    envelope_id INT NOT NULL)`,
];

export async function migrate(db: Db) {
  // La v0.1 no tenía usuarios: con esas tablas el esquema nuevo no se crearía y fallaría más tarde.
  const old = await db.query(
    `SELECT 1 FROM information_schema.tables t WHERE t.table_name = 'envelopes' AND NOT EXISTS
       (SELECT 1 FROM information_schema.columns c WHERE c.table_name = 'envelopes' AND c.column_name = 'user_id')`,
  );
  if (old.rows.length) {
    throw new Error('La base de datos es de la versión sin usuarios: bórrala (carpeta server/data) y vuelve a arrancar.');
  }
  for (const sql of SCHEMA) await db.query(sql);
}
