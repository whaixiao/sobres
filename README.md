# ✉️ Sobres

[![CI](https://github.com/whaixiao/sobres/actions/workflows/ci.yml/badge.svg)](https://github.com/whaixiao/sobres/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/Node-22.18%2B-339933?logo=node.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-o%20PGlite%20local-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)

**Presupuesto por sobres desde la paga.** Cuando cobras, la app reparte el ingreso en sobres
(alquiler, comida, ocio, ahorro) y te dice cuánto queda en cada uno, **cuánto puedes gastar al día**
y **cuándo te quedarás sin dinero al ritmo actual**. No es solo un historial de gastos.

![Captura de Sobres](docs/captura.png)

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
| **Privacidad** | Sin `DATABASE_URL`, los datos se guardan en una carpeta local con PGlite (Postgres embebido). No hay cuentas, ni analítica, ni llamadas a terceros. |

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

## Arquitectura

```
sobres/
├── server/              API en Node + Express (TypeScript sin paso de compilación)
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

Prueba la importación con [`docs/ejemplo-extracto.csv`](docs/ejemplo-extracto.csv).

**Con PostgreSQL** (por ejemplo con el `docker-compose.yml` incluido):

```bash
docker compose up -d
DATABASE_URL=postgres://sobres:sobres@localhost:5432/sobres npm start   # dentro de server/
```

**Un solo proceso:** tras `npm run build` en `web/`, `npm start` en `server/` sirve también la web en
http://localhost:3000.

### Tests

```bash
cd server && npm test && npm run typecheck
```

## API

| Método | Ruta | Cuerpo |
| --- | --- | --- |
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

Los importes se envían como texto y **solo el servidor** los convierte a céntimos: un único parser,
una única fuente de verdad.

## Límites conocidos

- El CSV debe estar en UTF-8 (algunos bancos exportan en Latin-1).
- Los ingresos del extracto no se reparten solos: registra la paga en «Nueva paga».
- Una sola persona por instalación; no hay autenticación (pensado para uso local). Por eso la API
  escucha solo en `127.0.0.1`; cambia `HOST` únicamente si pones delante algo que autentique.

## Licencia

[MIT](LICENSE)
