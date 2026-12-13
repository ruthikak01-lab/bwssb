# BWSSD.ai

BWSSD.ai (Bengaluru Water Supply and Smart Detection System) is a pipeline monitoring and damage detection prototype for Indiranagar, Bengaluru. It is one web application with two connected portals:

- **User Portal**: Bengaluru → Indiranagar map, dashboard statistics, pipeline detail panel, alerts, maintenance workflow and notifications.
- **Hardware Simulation Portal** (Settings → Hardware Simulation): select a pipeline on the same map, configure leakage or blockage, and submit simulated flow, pressure and vibration readings.

Both portals use one backend and one database. The backend detection engine is the only source of zone status, and every change is pushed to open browsers over WebSocket.

> All readings are simulated. The pipeline network is the simulated network from `lab/bwssb-ai-lab.html`, not actual BWSSB infrastructure.

## Core workflow

Simulate damage → readings → detection (flow, pressure, vibration) → zone status and water-loss estimate → alert and notification → review → assign team → repair → report complete → **wait for sensor readings** → resolve automatically after the configured number of consecutive normal readings.

## Project decisions

| Topic | Decision | Source |
|---|---|---|
| Stack | React + Vite + Tailwind, Node + Express, PostgreSQL (embedded PGlite by default), WebSocket | Project documentation §14 |
| Network | 88 pipelines, 89 nodes (16 junctions), 44 sensors, extracted unchanged from the lab generator | `server/scripts/extract-network.mjs` |
| Detection limits | Water loss > 12 %, pressure < 2.5 bar, vibration > 4.2 mm/s (editable in Settings) | Stitch "Leak Detection Rules" screen |
| Severity | 0 breaches = Normal, 1 = Suspicious, 2 or more = Critical | Chosen by project owner |
| Verification | 2 consecutive normal readings resolve an issue (editable) | Documentation §18.5 |
| Monitoring interval | 30 min: staleness flag and loss-volume window (editable) | Documentation §8.3 |
| Login | Email and password (Supabase Auth when configured, otherwise local); all users have the same access | Documentation §4.2 |

Water loss: `flow difference = incoming − outgoing` (L/min); `estimated volume = flow difference × monitoring interval` (L). Pipelines with no readings are shown as "No reading" and are not counted as Normal.

## Running locally

Requirements: Node 20 or newer. No database server is needed.

```bash
git clone https://github.com/ruthikak01-lab/bwssb.git
cd bwssb
git checkout feature/bwssd-fullstack
npm run install:all
npm run dev
```

Open http://localhost:5173 and create an account (stored locally, or in Supabase Auth when it is configured as described below). The API and WebSocket run on port 4000.

All data stays on the computer: the database is PostgreSQL embedded in the app (PGlite) and is stored in `server/data/db/`. A sign-in secret is created once in `server/data/.jwt-secret`. Both are excluded from git. To start again with an empty database, stop the app and delete `server/data/db/`.

Optional: to use a separate PostgreSQL server instead, set `DATABASE_URL` and `JWT_SECRET` (see `server/.env.example`) before `npm run dev`.

## Supabase (optional)

The app can use Supabase for sign-in and for the database. Each part is switched on by its own setting, so either part can stay local.

```bash
cp server/.env.example server/.env
```

Then edit `server/.env`:

- **Sign-in:** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_JWKS_URL` (already filled in for this project). The login page then signs in with Supabase Auth. The server checks each Supabase access token against the project's public keys (`@supabase/server`) and then sets its own session cookie. A Supabase account is linked to an existing local account with the same email. If email confirmation is on in Supabase, a new account must be confirmed from the email before the first sign-in.
- **Database:** `SUPABASE_DB_URL`, the "Session pooler" connection string from the Supabase **Connect** dialog, with the database password filled in. On start the server creates the tables in the `public` schema and loads the pipeline network and settings. Row Level Security is switched on for every table with no policies, so the browser cannot read the tables through Supabase's public Data API; only this server, which connects as the database owner, can.
- **SSL:** the connection string from Supabase works as copied. If "Enforce SSL" is on in Supabase, download the CA certificate (Project Settings → Database → SSL) and add `?sslmode=verify-full&sslrootcert=/full/path/to/prod-ca-2021.crt` to `SUPABASE_DB_URL`.
- The Supabase secret key (`sb_secret_...`) is not used and must not be put in any file.

The terminal shows which database and sign-in method are in use when the server starts. Without `SUPABASE_DB_URL` the data stays in the embedded local database.

Production: `npm run build` then `npm start`; the server also serves `client/dist`.

## Tests

```bash
npm test
```

The workflow test uses a temporary in-memory database. To test against PostgreSQL, set `TEST_DATABASE_URL` to a disposable database: the test drops and recreates its schema.

## Layout

```
lab/bwssb-ai-lab.html          existing simulation lab (network source)
server/scripts/                network extraction from the lab
server/data/network.json       extracted network (generated, committed)
server/src/detection.js        detection rules and alert decisions (pure functions)
server/src/services.js         simulation processing and maintenance workflow
server/src/api.js              REST API
server/src/realtime.js         WebSocket change notices
server/src/db/schema.sql       database schema (documentation §13)
client/src/pages/              Overview, Alerts, Maintenance, Settings, Simulation, Profile
```

## Not included yet

- The lab's hydraulic solver is not connected: in the Simulation Portal the user enters the readings directly, and damage type, location and severity are stored as scenario details.
- No background 30-minute scheduler: readings are evaluated when they are submitted, and the interface marks readings older than the interval as stale.
- Notification read state is shared by all users.
- Only Indiranagar has network data; no other areas are listed.
