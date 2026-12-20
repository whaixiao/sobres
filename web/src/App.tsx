import { useCallback, useEffect, useState, type FormEvent } from 'react';

type Group = 'fixed' | 'variable' | 'savings';

interface Envelope {
  id: number;
  name: string;
  group: Group;
  weight: number;
  balance: number;
  spentInPeriod: number;
  dailyAllowance: number;
  runOutDate: string | null;
  atRisk: boolean;
}
interface Transaction {
  id: number;
  date: string;
  amount: number;
  description: string;
  envelopeId: number | null;
}
interface Summary {
  today: string;
  period: { start: string; end: string };
  rules: Record<Group, number>;
  envelopes: Envelope[];
  upcoming: { description: string; amount: number; nextDate: string; occurrences: number }[];
  transactions: Transaction[];
  keywordRules: { id: number; keyword: string; envelopeId: number }[];
}

const GROUPS: Record<Group, string> = { fixed: 'Fijos', variable: 'Variables', savings: 'Ahorro' };
const EXAMPLE: [string, Group][] = [
  ['Alquiler', 'fixed'],
  ['Comida', 'variable'],
  ['Ocio', 'variable'],
  ['Ahorro', 'savings'],
];

const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
// Solo para mostrar: todos los cálculos se hacen en céntimos enteros en el servidor.
const money = (cents: number) => eur.format(cents / 100);
const day = (iso: string) => new Date(`${iso}T00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

let onUnauthorized = () => {};

async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const csv = typeof body === 'string';
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': csv ? 'text/csv' : 'application/json' },
    body: body === undefined ? undefined : csv ? body : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  // Sesión caducada o cerrada en otro sitio: volver a la pantalla de login.
  if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
  if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
  return data as T;
}

export function App() {
  // undefined = comprobando sesión; null = sin sesión.
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    onUnauthorized = () => setEmail(null);
    api<{ email: string }>('GET', '/auth/me')
      .then((u) => setEmail(u.email))
      .catch(() => setEmail(null));
  }, []);

  const [resetToken, setResetToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get('reset'));
  if (resetToken) {
    return (
      <ResetPassword
        token={resetToken}
        onDone={() => {
          history.replaceState(null, '', location.pathname); // el token no debe quedarse en la barra de direcciones
          setResetToken(null);
          setEmail(null);
        }}
      />
    );
  }
  if (email === undefined) return <main className="loading">Cargando…</main>;
  if (email === null) return <Login onLogin={setEmail} />;
  return (
    <Budget
      email={email}
      onLogout={() => api('POST', '/auth/logout').finally(() => setEmail(null))}
    />
  );
}

function Login({ onLogin }: { onLogin: (email: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const register = mode === 'register';
  const forgot = mode === 'forgot';

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (forgot) {
        await api('POST', '/auth/forgot', { email: String(f.get('email')) });
        setInfo('Si hay una cuenta con ese email, te hemos enviado un enlace para elegir una contraseña nueva. Caduca en 1 hora.');
        return;
      }
      const u = await api<{ email: string }>('POST', `/auth/${mode}`, {
        email: String(f.get('email')),
        password: String(f.get('password')),
      });
      onLogin(u.email);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <h1>✉️ Sobres</h1>
      <p className="muted">Tu presupuesto por sobres, sincronizado entre el móvil y el ordenador.</p>
      <section className="panel">
        <h2>{forgot ? 'Recuperar contraseña' : register ? 'Crear cuenta' : 'Iniciar sesión'}</h2>
        <form onSubmit={submit}>
          <label>
            Email <input name="email" type="email" autoComplete="username" required />
          </label>
          {!forgot && (
            <label>
              Contraseña
              <input
                name="password"
                type="password"
                minLength={8}
                autoComplete={register ? 'new-password' : 'current-password'}
                required
              />
            </label>
          )}
          {info && (
            <p className="msg" role="status">
              {info}
            </p>
          )}
          {error && (
            <p className="msg error" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy}>{forgot ? 'Enviar enlace' : register ? 'Crear cuenta' : 'Entrar'}</button>
        </form>
        <button
          className="link switch"
          onClick={() => {
            setMode(register || forgot ? 'login' : 'register');
            setError('');
            setInfo('');
          }}
        >
          {register || forgot ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate'}
        </button>
        {mode === 'login' && (
          <button
            className="link switch"
            onClick={() => {
              setMode('forgot');
              setError('');
            }}
          >
            ¿Olvidaste tu contraseña?
          </button>
        )}
      </section>
    </main>
  );
}

function ResetPassword({ token, onDone }: { token: string; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('POST', '/auth/reset', { token, password: String(new FormData(ev.currentTarget).get('password')) });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth">
      <h1>✉️ Sobres</h1>
      <section className="panel">
        <h2>Elige una contraseña nueva</h2>
        <form onSubmit={submit}>
          <label>
            Contraseña nueva
            <input name="password" type="password" minLength={8} autoComplete="new-password" required />
          </label>
          {error && (
            <p className="msg error" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy}>Guardar y entrar</button>
        </form>
        <button className="link switch" onClick={onDone}>
          Volver al inicio
        </button>
      </section>
    </main>
  );
}

function Budget({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [data, setData] = useState<Summary | null>(null);
  const [changing, setChanging] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const reload = useCallback(
    () =>
      api<Summary>('GET', '/summary')
        .then(setData)
        .catch((e: Error) => setMessage({ text: e.message, error: true })),
    [],
  );
  useEffect(() => {
    reload();
  }, [reload]);

  /** Ejecuta una acción, enseña su resultado y refresca los datos. */
  async function run(action: () => Promise<string | void>, form?: HTMLFormElement) {
    try {
      const text = await action();
      form?.reset();
      setMessage(text ? { text } : null);
      await reload();
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }
  const onSubmit = (action: (f: FormData) => Promise<string | void>) => (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    run(() => action(new FormData(form)), form);
  };
  const field = (f: FormData, name: string) => String(f.get(name) ?? '');

  if (!data) {
    return <main className="loading">{message ? <p className="msg error">{message.text}</p> : 'Cargando…'}</main>;
  }
  const names = new Map(data.envelopes.map((e) => [e.id, e.name]));
  const envelopeOptions = data.envelopes.map((e) => (
    <option key={e.id} value={e.id}>
      {e.name}
    </option>
  ));
  const total = data.envelopes.reduce((s, e) => s + e.balance, 0);

  return (
    <main>
      <header className="top">
        <div>
          <h1>✉️ Sobres</h1>
          <p className="muted">
            Periodo {day(data.period.start)} – {day(data.period.end)} · disponible {money(total)}
          </p>
        </div>
        <div className="account">
          <span className="muted small">{email}</span>
          <button className="link" onClick={() => setChanging(!changing)}>
            Cambiar contraseña
          </button>
          <button className="link" onClick={onLogout}>
            Cerrar sesión
          </button>
        </div>
      </header>

      {changing && (
        <section className="panel">
          <h2>Cambiar contraseña</h2>
          <form
            onSubmit={onSubmit(async (f) => {
              await api('POST', '/auth/change-password', { current: field(f, 'current'), next: field(f, 'next') });
              setChanging(false);
              return 'Contraseña cambiada. Se han cerrado tus otras sesiones.';
            })}
          >
            <label>
              Contraseña actual
              <input name="current" type="password" autoComplete="current-password" required />
            </label>
            <label>
              Contraseña nueva
              <input name="next" type="password" minLength={8} autoComplete="new-password" required />
            </label>
            <button>Guardar</button>
          </form>
        </section>
      )}

      {message && (
        <p className={`msg ${message.error ? 'error' : ''}`} role={message.error ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      {data.envelopes.length === 0 ? (
        <section className="panel empty">
          <p>Aún no tienes sobres. Crea los tuyos abajo o empieza con unos de ejemplo.</p>
          <button
            onClick={() =>
              run(async () => {
                for (const [name, group] of EXAMPLE) await api('POST', '/envelopes', { name, group });
              })
            }
          >
            Crear sobres de ejemplo
          </button>
        </section>
      ) : (
        <section className="grid" aria-label="Sobres">
          {data.envelopes.map((e) => (
            <article key={e.id} className={`card ${e.atRisk ? 'risk' : ''}`}>
              <header>
                <h2>{e.name}</h2>
                <span className={`tag ${e.group}`}>{GROUPS[e.group]}</span>
              </header>
              <p className={`balance ${e.balance < 0 ? 'negative' : ''}`}>{money(e.balance)}</p>
              <p>
                {e.dailyAllowance > 0 ? (
                  <>
                    <strong>{money(e.dailyAllowance)}</strong>/día hasta el {day(data.period.end)}
                  </>
                ) : (
                  'Sin saldo'
                )}
              </p>
              {e.atRisk && e.runOutDate && (
                <p className="warn">
                  {e.runOutDate === data.today
                    ? 'Sobre agotado'
                    : `Al ritmo actual te quedas sin ${e.name.toLowerCase()} el ${day(e.runOutDate)}`}
                </p>
              )}
              <p className="muted small">Gastado este periodo: {money(e.spentInPeriod)}</p>
              <button
                className="link"
                aria-label={`Borrar sobre ${e.name}`}
                onClick={() =>
                  confirm(`¿Borrar el sobre "${e.name}"? Sus gastos quedarán sin sobre.`) &&
                  run(() => api('DELETE', `/envelopes/${e.id}`))
                }
              >
                Borrar
              </button>
            </article>
          ))}
        </section>
      )}

      <div className="columns">
        <section className="panel">
          <h2>Nueva paga</h2>
          <form
            onSubmit={onSubmit(async (f) => {
              const r = await api<{ amount: number; allocation: { envelopeId: number; amount: number }[] }>(
                'POST',
                '/incomes',
                { date: field(f, 'date'), amount: field(f, 'amount'), description: field(f, 'description') },
              );
              return `Repartidos ${money(r.amount)}: ${r.allocation
                .map((a) => `${names.get(a.envelopeId)} ${money(a.amount)}`)
                .join(' · ')}`;
            })}
          >
            <label>
              Fecha <input name="date" type="date" defaultValue={data.today} required />
            </label>
            <label>
              Importe <input name="amount" inputMode="decimal" placeholder="1.500,00" required />
            </label>
            <label>
              Concepto <input name="description" placeholder="Nómina" />
            </label>
            <button>Repartir en sobres</button>
          </form>
        </section>

        <section className="panel">
          <h2>Nuevo gasto</h2>
          <form
            onSubmit={onSubmit(async (f) => {
              await api('POST', '/transactions', {
                date: field(f, 'date'),
                amount: field(f, 'amount'),
                description: field(f, 'description'),
                envelopeId: Number(field(f, 'envelopeId')) || null,
              });
            })}
          >
            <label>
              Fecha <input name="date" type="date" defaultValue={data.today} required />
            </label>
            <label>
              Importe <input name="amount" inputMode="decimal" placeholder="12,50" required />
            </label>
            <label>
              Concepto <input name="description" required />
            </label>
            <label>
              Sobre
              <select name="envelopeId" required>
                {envelopeOptions}
              </select>
            </label>
            <button>Guardar gasto</button>
          </form>
        </section>

        <section className="panel">
          <h2>Importar extracto CSV</h2>
          <p className="muted small">
            Columnas fecha, concepto e importe (gastos en negativo). Se categoriza con tus reglas y con lo que ya
            asignaste antes. Reimportar el mismo archivo no duplica nada.
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Archivo CSV del banco"
            onChange={(ev) => {
              const input = ev.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              run(async () => {
                const r = await api<{
                  imported: number;
                  duplicates: number;
                  uncategorized: number;
                  skippedIncomes: number;
                  errors: string[];
                }>('POST', '/import', await file.text());
                input.value = '';
                return [
                  `Importados ${r.imported}`,
                  `duplicados ${r.duplicates}`,
                  `sin sobre ${r.uncategorized}`,
                  `ingresos omitidos ${r.skippedIncomes}`,
                  ...r.errors,
                ].join(' · ');
              });
            }}
          />
        </section>

        <section className="panel">
          <h2>Próximos cobros recurrentes</h2>
          {data.upcoming.length === 0 ? (
            <p className="muted">Nada en los próximos 7 días.</p>
          ) : (
            <ul className="list">
              {data.upcoming.map((u) => (
                <li key={u.description + u.nextDate}>
                  <span>
                    {day(u.nextDate)} · {u.description}
                  </span>
                  <strong>{money(u.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel">
        <h2>Movimientos</h2>
        {data.transactions.length === 0 ? (
          <p className="muted">Sin movimientos todavía.</p>
        ) : (
          <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Concepto</th>
                <th className="num">Importe</th>
                <th>Sobre</th>
              </tr>
            </thead>
            <tbody>
              {data.transactions.map((t) => (
                <tr key={t.id} className={t.envelopeId === null ? 'uncategorized' : ''}>
                  <td>{day(t.date)}</td>
                  <td>{t.description}</td>
                  <td className="num">{money(t.amount)}</td>
                  <td>
                    <select
                      aria-label={`Sobre de ${t.description}`}
                      value={t.envelopeId ?? ''}
                      onChange={(ev) =>
                        run(() =>
                          api('PATCH', `/transactions/${t.id}`, { envelopeId: Number(ev.target.value) || null }),
                        )
                      }
                    >
                      <option value="">Sin sobre</option>
                      {envelopeOptions}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>

      <div className="columns">
        <section className="panel">
          <h2>Reparto de la paga</h2>
          <form
            key={JSON.stringify(data.rules)}
            onSubmit={onSubmit(async (f) => {
              const bps = (g: Group) => Math.round(Number(field(f, g).replace(',', '.')) * 100);
              await api('PUT', '/rules', { fixed: bps('fixed'), variable: bps('variable'), savings: bps('savings') });
              return 'Reparto guardado';
            })}
          >
            {(Object.keys(GROUPS) as Group[]).map((g) => (
              <label key={g}>
                {GROUPS[g]} %
                <input name={g} inputMode="decimal" defaultValue={data.rules[g] / 100} required />
              </label>
            ))}
            <button>Guardar reparto</button>
          </form>
        </section>

        <section className="panel">
          <h2>Nuevo sobre</h2>
          <form
            onSubmit={onSubmit(async (f) => {
              await api('POST', '/envelopes', {
                name: field(f, 'name'),
                group: field(f, 'group'),
                weight: Number(field(f, 'weight')),
              });
            })}
          >
            <label>
              Nombre <input name="name" required />
            </label>
            <label>
              Grupo
              <select name="group">
                {Object.entries(GROUPS).map(([g, label]) => (
                  <option key={g} value={g}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Peso en su grupo <input name="weight" type="number" min="1" defaultValue="1" required />
            </label>
            <button>Crear sobre</button>
          </form>
        </section>

        <section className="panel">
          <h2>Reglas de categorización</h2>
          <form
            onSubmit={onSubmit(async (f) => {
              await api('POST', '/keyword-rules', {
                keyword: field(f, 'keyword'),
                envelopeId: Number(field(f, 'envelopeId')),
              });
            })}
          >
            <label>
              Si el concepto contiene <input name="keyword" placeholder="mercadona" required />
            </label>
            <label>
              va al sobre
              <select name="envelopeId" required>
                {envelopeOptions}
              </select>
            </label>
            <button>Añadir regla</button>
          </form>
          <ul className="list">
            {data.keywordRules.map((r) => (
              <li key={r.id}>
                <span>
                  «{r.keyword}» → {names.get(r.envelopeId)}
                </span>
                <button className="link" onClick={() => run(() => api('DELETE', `/keyword-rules/${r.id}`))}>
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
