import pg from 'pg';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

// Thresholds come from the Stitch "Leak Detection Rules" screen; the
// verification count follows documentation section 18.5 and the interval
// follows section 8.3. All values are editable in Settings.
const DEFAULT_CONFIG = [
  ['water_loss_pct_max', 12, '%', 'Water loss above this share of incoming flow is a breach'],
  ['pressure_bar_min', 2.5, 'bar', 'Pressure below this value is a breach'],
  ['vibration_mms_max', 4.2, 'mm/s', 'Vibration above this value is a breach'],
  ['verification_normal_readings', 2, 'readings', 'Consecutive normal readings needed to resolve an issue after repair'],
  ['monitoring_interval_min', 30, 'min', 'Monitoring interval; readings older than this are shown as stale and loss volume is estimated over it'],
];

export function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new pg.Pool({ connectionString });
}

export async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Creates tables and loads the network extracted from the simulation lab.
// Safe to run repeatedly: existing rows (and edited configuration) are kept.
export async function setupDatabase(pool) {
  const schema = readFileSync(join(here, 'schema.sql'), 'utf8');
  const network = JSON.parse(readFileSync(join(here, '../../data/network.json'), 'utf8'));
  await tx(pool, async c => {
    await c.query(schema);
    const a = network.area;
    await c.query(
      `INSERT INTO areas (id, name, city, metres_per_unit, view_box, boundary, roads)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
      [a.id, a.name, a.city, a.metres_per_unit, JSON.stringify(a.view_box), a.boundary, JSON.stringify(a.roads)]);
    for (const n of network.nodes) {
      await c.query('INSERT INTO nodes (id, area_id, kind, x, y) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING',
        [n.id, a.id, n.kind, n.x, n.y]);
    }
    for (const p of network.pipelines) {
      await c.query(
        `INSERT INTO pipelines (id, area_id, name, start_node, end_node, length_m, tier, geometry)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
        [p.id, a.id, p.name, p.start_node, p.end_node, p.length_m, p.tier, JSON.stringify(p.geometry)]);
    }
    for (const s of network.sensors) {
      await c.query(
        'INSERT INTO sensors (id, type, model, unit, node_id, pipeline_id) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING',
        [s.id, s.type, s.model, s.unit, s.node, s.pipeline]);
    }
    for (const [key, value, unit, description] of DEFAULT_CONFIG) {
      await c.query('INSERT INTO configuration (key, value, unit, description) VALUES ($1,$2,$3,$4) ON CONFLICT (key) DO NOTHING',
        [key, value, unit, description]);
    }
  });
}

export async function loadConfig(db) {
  const { rows } = await db.query('SELECT key, value FROM configuration');
  return Object.fromEntries(rows.map(r => [r.key, Number(r.value)]));
}
