-- BWSSD.ai schema (documentation section 13). Junctions are stored in `nodes`
-- with kind = 'junction' so pipelines can reference one table.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS areas (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  city            TEXT NOT NULL,
  metres_per_unit REAL NOT NULL,
  view_box        JSONB NOT NULL,
  boundary        TEXT NOT NULL,
  roads           JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
  id      TEXT PRIMARY KEY,
  area_id TEXT NOT NULL REFERENCES areas(id),
  kind    TEXT NOT NULL CHECK (kind IN ('inlet', 'junction', 'node')),
  x       REAL NOT NULL,
  y       REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS pipelines (
  id         TEXT PRIMARY KEY,
  area_id    TEXT NOT NULL REFERENCES areas(id),
  name       TEXT,
  start_node TEXT NOT NULL REFERENCES nodes(id),
  end_node   TEXT NOT NULL REFERENCES nodes(id),
  length_m   INTEGER NOT NULL,
  tier       TEXT NOT NULL,
  geometry   JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS sensors (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  model       TEXT NOT NULL,
  unit        TEXT NOT NULL,
  node_id     TEXT NOT NULL REFERENCES nodes(id),
  pipeline_id TEXT REFERENCES pipelines(id)
);

-- Detection thresholds and operating settings, editable from Settings.
CREATE TABLE IF NOT EXISTS configuration (
  key         TEXT PRIMARY KEY,
  value       NUMERIC NOT NULL,
  unit        TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simulation_scenarios (
  id                SERIAL PRIMARY KEY,
  pipeline_id       TEXT NOT NULL REFERENCES pipelines(id),
  damage_enabled    BOOLEAN NOT NULL,
  damage_type       TEXT CHECK (damage_type IN ('leakage', 'blockage')),
  damage_location_m REAL,
  severity          TEXT CHECK (severity IN ('low', 'medium', 'high')),
  created_by        INTEGER REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sensor_readings (
  id                BIGSERIAL PRIMARY KEY,
  pipeline_id       TEXT NOT NULL REFERENCES pipelines(id),
  sensor_id         TEXT REFERENCES sensors(id),
  scenario_id       INTEGER REFERENCES simulation_scenarios(id),
  source            TEXT NOT NULL CHECK (source IN ('simulation')),
  measured_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  incoming_flow_lpm REAL NOT NULL,
  outgoing_flow_lpm REAL NOT NULL,
  pressure_bar      REAL NOT NULL,
  vibration_mms     REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS sensor_readings_pipeline_idx ON sensor_readings (pipeline_id, measured_at DESC);

-- Latest detection result per pipeline (kept separate from alert workflow status).
CREATE TABLE IF NOT EXISTS zone_status (
  pipeline_id         TEXT PRIMARY KEY REFERENCES pipelines(id),
  classification      TEXT NOT NULL CHECK (classification IN ('normal', 'suspicious', 'critical')),
  reading_id          BIGINT NOT NULL REFERENCES sensor_readings(id),
  breaches            JSONB NOT NULL,
  flow_difference_lpm REAL NOT NULL,
  water_loss_pct      REAL,
  evaluated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alerts (
  id                  SERIAL PRIMARY KEY,
  pipeline_id         TEXT NOT NULL REFERENCES pipelines(id),
  severity            TEXT NOT NULL CHECK (severity IN ('suspicious', 'critical')),
  issue_type          TEXT CHECK (issue_type IN ('leakage', 'blockage')),
  status              TEXT NOT NULL CHECK (status IN ('pending', 'reviewed', 'assigned', 'under_maintenance', 'awaiting_verification', 'resolved')),
  detection_reading_id BIGINT NOT NULL REFERENCES sensor_readings(id),
  latest_reading_id   BIGINT NOT NULL REFERENCES sensor_readings(id),
  damage_location_m   REAL,
  verify_normal_count INTEGER NOT NULL DEFAULT 0,
  detected_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at         TIMESTAMPTZ
);
-- At most one unresolved alert per pipeline.
CREATE UNIQUE INDEX IF NOT EXISTS alerts_one_open_per_pipeline ON alerts (pipeline_id) WHERE status <> 'resolved';

CREATE TABLE IF NOT EXISTS maintenance_assignments (
  id          SERIAL PRIMARY KEY,
  alert_id    INTEGER NOT NULL REFERENCES alerts(id),
  team_name   TEXT NOT NULL,
  assigned_by INTEGER REFERENCES users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Workflow, progress and verification log for each alert.
CREATE TABLE IF NOT EXISTS alert_history (
  id         SERIAL PRIMARY KEY,
  alert_id   INTEGER NOT NULL REFERENCES alerts(id),
  status     TEXT NOT NULL,
  note       TEXT NOT NULL,
  reading_id BIGINT REFERENCES sensor_readings(id),
  user_id    INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id         SERIAL PRIMARY KEY,
  alert_id   INTEGER NOT NULL REFERENCES alerts(id),
  message    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at    TIMESTAMPTZ
);
