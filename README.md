# ✉️ Sobres

[![CI](https://github.com/whaixiao/sobres/actions/workflows/ci.yml/badge.svg)](https://github.com/whaixiao/sobres/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/Node-22.18%2B-339933?logo=node.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-o%20PGlite%20local-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)

**Presupuesto por sobres desde la paga.** Cuando cobras, la app reparte el ingreso en sobres
(alquiler, comida, ocio, ahorro) y te dice cuánto queda en cada uno, **cuánto puedes gastar al día**
y **cuándo te quedarás sin dinero al ritmo actual**. No es solo un historial de gastos.

Tiene cuentas de usuario: inicias sesión en el ordenador o en el móvil y ves los mismos datos.
En el móvil se instala como una app más (se añade a la pantalla de inicio).

![Captura de Sobres](docs/captura.png)

<p>
  <img src="docs/login.png" width="240" alt="Inicio de sesión en el móvil" />
  <img src="docs/movil.png" width="240" alt="Sobres en el móvil" />
</p>

## Qué hace

| Función | Cómo |
| --- | --- |
| **Reparto automático por reglas** | Cada paga se divide por grupos (por defecto 50 % fijos, 30 % variables, 20 % ahorro, configurable) y, dentro de cada grupo, según el peso de cada sobre. |
| **Gasto diario disponible** | Saldo del sobre ÷ días que quedan del periodo (de la última paga a un mes después). |
| **Previsión** | «Al ritmo actual te quedas sin ocio el 18 dic»: proyecta el ritmo de gasto del periodo sobre el saldo restante. |
| **Importar extracto CSV** | Detecta separador (`;` `,` tabulador), comillas, BOM, líneas de resumen del banco antes de la cabecera, formatos `1.234,56` y fechas `dd/mm/aaaa`. Las filas erróneas se informan sin abortar. |
| **Categorización automática** | Reglas por palabra clave (palabra completa, sin tildes ni mayúsculas) y, si no hay regla, lo que asignaste antes al mismo concepto. |
| **Sin duplicados** | Cada movimiento importado lleva una huella; reimportar el mismo extracto no duplica nada, pero dos cafés iguales el mismo día cuentan como dos. |
| **Cargos recurrentes** | Detecta suscripciones (mismo concepto cada 26–35 días con importe parecido) y avisa de los cobros de los próximos 7 días. |
| **Cuentas y sincronización** | Registro con email y contraseña. Los datos viven en el servidor, así que el móvil y el ordenador ven siempre lo mismo. |
| **Instalable en el móvil** | Manifiesto de aplicación web (PWA) con iconos: «Añadir a pantalla de inicio» la abre a pantalla completa, como una app nativa. |
| **Privacidad** | Cada usuario solo ve sus datos (lo garantiza la propia base de datos, ver abajo). Sin analítica ni llamadas a terceros. Para uso personal también funciona sin servidor de base de datos, con PGlite en una carpeta local. |

## El dinero nunca es float

`0.1 + 0.2 === 0.30000000000000004`. En una app de finanzas eso son céntimos que aparecen o
desaparecen. Por eso:

- **Todo importe es un entero en céntimos**, en el código (`number` entero) y en la base de datos
  (`INTEGER`, con `CHECK` de signo).
- `parseAmount` convierte el texto del usuario o del banco (`"1.234,56"`) a céntimos **operando
  con cadenas**, sin pasar por coma flotante, y rechaza entradas ambiguas (`"12,345,6"`).
- El reparto usa el **método del resto mayor** (`splitByWeights`) con aritmética entera: cada sobre
  recibe su parte entera y los céntimos sobrantes van a quien tenga mayor resto. **La suma de lo
  repartido es exactamente la paga**, siempre; hay un test de propiedad que lo comprueba para
  cientos de combinaciones.
- La única división a decimal está en la interfaz, y solo para mostrar (`Intl.NumberFormat`).

Las fechas se guardan como `DATE` y viajan como texto `AAAA-MM-DD`: sin horas ni zonas horarias
que muevan el día cerca de medianoche. «Hoy» se calcula con la fecha local, no con UTC.

## Seguridad

Son datos financieros, así que cada decisión está pensada para que un fallo no los exponga:

- **Contraseñas con scrypt** (de la librería estándar de Node, resistente a fuerza bruta con GPU) y
  sal aleatoria por usuario. Nunca se guardan en claro.
- **Sesión en cookie `HttpOnly`, `Secure` y `SameSite=Lax`:** el JavaScript de la página no puede
  leerla (protege de XSS), solo viaja por HTTPS, y otras webs no pueden usarla para enviar
  peticiones en tu nombre (CSRF). La importación solo acepta `text/csv`, un tipo que un formulario
  de otra web no puede enviar.
- **El token de sesión se guarda como SHA-256:** si se filtrara la tabla de sesiones, no serviría
  para entrar. Cerrar sesión la borra del servidor, no solo del navegador.
- **Aislamiento entre usuarios en la base de datos, no solo en el código:** todas las tablas llevan
  `user_id` y las referencias a sobres son claves foráneas compuestas `(user_id, envelope_id)`.
  Aunque alguien adivine el id del sobre de otra persona, PostgreSQL rechaza usarlo. Hay tests que
  lo comprueban con dos cuentas.
- **Login sin pistas:** el mismo mensaje y el mismo tiempo de respuesta si el email no existe o la
  contraseña es incorrecta, y bloqueo tras 10 intentos fallidos en 15 minutos.

## Arquitectura

```
sobres/
├── server/              API en Node + Express (TypeScript sin paso de compilación)
│   ├── src/auth.ts      registro, login, sesiones y límite de intentos
│   ├── src/money.ts     céntimos: parseo de importes y reparto exacto
│   ├── src/budget.ts    reglas de reparto, periodo y previsión
│   ├── src/statement.ts CSV, categorización y cargos recurrentes
│   ├── src/dates.ts     fechas ISO sin zona horaria
│   ├── src/db.ts        esquema; PostgreSQL o PGlite
│   ├── src/app.ts       rutas HTTP y validación de entrada
│   └── test/            tests de dominio y de API contra Postgres real (PGlite)
└── web/                 React + Vite
```

La lógica crítica (dinero, reparto, CSV, previsión) son **funciones puras** sin base de datos ni
HTTP, testeadas por separado. La API solo valida, consulta y llama a esas funciones.

Decisiones que merece la pena contar:

- **Atomicidad sin transacciones manuales:** la paga y su reparto se insertan en **una sola
  sentencia SQL** (`WITH … INSERT … SELECT unnest(…)`). Con un pool de conexiones, un `BEGIN` suelto
  podría ir a otra conexión; así no hay forma de dejar una paga a medio repartir.
- **Importación idempotente:** `import_hash` con `UNIQUE` + `ON CONFLICT DO NOTHING`.
- **Un mismo esquema para producción y tests:** PGlite es PostgreSQL compilado a WebAssembly, así
  que los tests de API ejecutan el SQL real sin levantar un servidor.

## Uso

Necesitas Node 22.18 o superior (ejecuta TypeScript directamente).

```bash
git clone https://github.com/whaixiao/sobres.git
cd sobres

# 1. API (datos locales en server/data con PGlite)
cd server && npm install && npm run dev

# 2. Web, en otra terminal: http://localhost:5173
cd web && npm install && npm run dev
```

Al abrirla, crea una cuenta (en local queda guardada en `server/data`). Prueba la importación con [`docs/ejemplo-extracto.csv`](docs/ejemplo-extracto.csv).

**Con PostgreSQL** (por ejemplo con el `docker-compose.yml` incluido):

```bash
docker compose up -d
DATABASE_URL=postgres://sobres:sobres@localhost:5432/sobres npm start   # dentro de server/
```

**Un solo proceso:** tras `npm run build` en `web/`, `npm start` en `server/` sirve también la web en
http://localhost:3000.

## App Android nativa

En [`android/`](android) hay una app nativa en **Kotlin + Jetpack Compose** que usa la misma API:
inicias sesión con la misma cuenta y ves los mismos datos que en la web.

```
App Android (Kotlin) ─┐
                      ├──►  API (Node)  ──►  PostgreSQL
Web (React)          ─┘
```

- **Sesión con token Bearer** en lugar de cookie: al hacer login con `client: "app"` la API devuelve el
  token en el JSON (a un navegador nunca se lo devuelve: para él sigue siendo una cookie `HttpOnly`).
  El token se guarda en las preferencias privadas de la app, excluidas de las copias de seguridad.
- **Dinero sin `Double`:** los importes llegan en céntimos (`Int`) y se formatean con `BigDecimal`;
  lo que escribe el usuario se envía como texto y lo convierte el servidor, igual que en la web.
- **Release solo HTTPS:** el HTTP sin cifrar está permitido únicamente en la variante debug y solo
  hacia el servidor local.
- Pantallas: login/registro, sobres con gasto diario y aviso de previsión, cobros recurrentes,
  movimientos (toca uno para cambiarle el sobre), nuevo gasto, nueva paga, nuevo sobre e importar
  un CSV con el selector de archivos del sistema. Desliza hacia abajo para actualizar.
- Tests unitarios del cliente HTTP contra un servidor falso (`MockWebServer`) y del formato de dinero.

**Probarla:** abre la carpeta `android/` en Android Studio, arranca la API en el PC (`npm run dev` en
`server/`) y ejecuta la app en el emulador: en debug se conecta a `http://10.0.2.2:3000`, que es el
PC visto desde el emulador. Con un móvil real por USB: `adb reverse tcp:3000 tcp:3000` y cambia
`sobres.debugApiUrl` a `http://localhost:3000/` en [`android/gradle.properties`](android/gradle.properties).
Para la versión release, pon tu URL de Render en `sobres.releaseApiUrl`.

```bash
cd android && ./gradlew testDebugUnitTest assembleDebug
```

## Despliegue (para usarla desde el móvil)

1. **Base de datos:** crea un proyecto gratuito en [Neon](https://neon.tech) y copia su cadena de
   conexión (`postgresql://…?sslmode=require`). Neon es gratis sin caducidad; la base de datos gratuita
   de Render se borra a los 30 días.
2. **Servidor:** en [Render](https://render.com), *New → Blueprint* y elige este repositorio. Lee
   [`render.yaml`](render.yaml) y te pide `DATABASE_URL`: pega la de Neon. Las tablas se crean solas
   al arrancar.
3. **Móvil:** abre la URL de Render (`https://sobres-xxxx.onrender.com`), crea tu cuenta y añádela a la
   pantalla de inicio (Android/Chrome: menú ⋮ → *Instalar aplicación*; iPhone/Safari: compartir →
   *Añadir a pantalla de inicio*).

En el plan gratuito de Render el servidor se duerme tras 15 minutos sin uso y la primera petición
tarda unos 50 segundos en despertarlo.

### Tests

```bash
cd server && npm test && npm run typecheck
```

## API

| Método | Ruta | Cuerpo |
| --- | --- | --- |
| `POST` | `/api/auth/register` | `{ email, password }` (mínimo 8 caracteres) → cookie de sesión |
| `POST` | `/api/auth/login` | `{ email, password }` → cookie de sesión |
| `POST` | `/api/auth/logout` | — |
| `GET` | `/api/auth/me` | — email de la sesión |
| `GET` | `/api/summary` | — sobres con saldo, gasto diario y previsión; próximos cobros; movimientos |
| `POST` | `/api/envelopes` | `{ name, group: "fixed" \| "variable" \| "savings", weight? }` |
| `DELETE` | `/api/envelopes/:id` | — |
| `PUT` | `/api/rules` | `{ fixed, variable, savings }` en puntos básicos (5000 = 50 %), suman 10000 |
| `POST` | `/api/incomes` | `{ date, amount: "1.500,00", description? }` → reparto |
| `POST` | `/api/transactions` | `{ date, amount, description, envelopeId }` |
| `PATCH` | `/api/transactions/:id` | `{ envelopeId }` |
| `POST` | `/api/keyword-rules` | `{ keyword, envelopeId }` |
| `DELETE` | `/api/keyword-rules/:id` | — |
| `POST` | `/api/import` | CSV como `text/csv` |

Todo salvo `/api/auth/*` y `/api/health` exige sesión. Los importes se envían como texto y **solo el servidor** los convierte a céntimos: un único parser,
una única fuente de verdad.

## Límites conocidos

- El CSV debe estar en UTF-8 (algunos bancos exportan en Latin-1).
- Los ingresos del extracto no se reparten solos: registra la paga en «Nueva paga».
- No hay recuperación de contraseña por email ni verificación del email al registrarse.
- Sin conexión a internet la app no funciona: los datos están en el servidor.
- El límite de intentos de login vive en memoria: vale para un único servidor, no para varios.
- En local la API escucha solo en `127.0.0.1`; en un servidor se usa `HOST=0.0.0.0` (ya está en `render.yaml`).

## Licencia

[MIT](LICENSE)
