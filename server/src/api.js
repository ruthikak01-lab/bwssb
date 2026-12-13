import express from 'express';
import { requireAuth, authRoutes } from './auth.js';
import { loadConfig } from './db/index.js';
import { HttpError, runSimulation, updateAlert } from './services.js';

const READING_COLS = 'r.id, r.sensor_id, r.scenario_id, r.measured_at, r.incoming_flow_lpm, r.outgoing_flow_lpm, r.pressure_bar, r.vibration_mms, r.source';

export function apiRouter(pool, realtime) {
  const r = express.Router();
  authRoutes(r, pool);
  r.use(requireAuth);

  // ----- Network -----
  r.get('/areas', async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT a.id, a.name, a.city, count(p.id)::int AS pipeline_count
       FROM areas a LEFT JOIN pipelines p ON p.area_id = a.id GROUP BY a.id ORDER BY a.name`);
    res.json(rows);
  });

  r.get('/areas/:id/network', async (req, res) => {
    const { rows: [area] } = await pool.query('SELECT * FROM areas WHERE id = $1', [req.params.id]);
    if (!area) throw new HttpError(404, 'Area not found');
    const [nodes, pipelines, sensors, scenarios] = await Promise.all([
      pool.query('SELECT id, kind, x, y FROM nodes WHERE area_id = $1 ORDER BY id', [area.id]),
      pool.query(
        `SELECT p.id, p.name, p.start_node, p.end_node, p.length_m, p.tier, p.geometry,
                z.classification, z.evaluated_at
         FROM pipelines p LEFT JOIN zone_status z ON z.pipeline_id = p.id
         WHERE p.area_id = $1 ORDER BY p.id`, [area.id]),
      pool.query('SELECT s.id, s.type, s.node_id, s.pipeline_id FROM sensors s JOIN nodes n ON n.id = s.node_id WHERE n.area_id = $1 ORDER BY s.id', [area.id]),
      // Configured damage points from the latest scenario of each open alert's pipeline.
      pool.query(
        `SELECT a.pipeline_id, a.damage_location_m, a.severity FROM alerts a
         JOIN pipelines p ON p.id = a.pipeline_id
         WHERE p.area_id = $1 AND a.status <> 'resolved' AND a.damage_location_m IS NOT NULL`, [area.id]),
    ]);
    res.json({ area, nodes: nodes.rows, pipelines: pipelines.rows, sensors: sensors.rows, damage_points: scenarios.rows });
  });

  r.get('/areas/:id/summary', async (req, res) => {
    const cfg = await loadConfig(pool);
    const { rows: [counts] } = await pool.query(
      `SELECT count(p.id)::int AS total,
              count(*) FILTER (WHERE z.classification = 'normal')::int AS normal,
              count(*) FILTER (WHERE z.classification = 'suspicious')::int AS suspicious,
              count(*) FILTER (WHERE z.classification = 'critical')::int AS critical,
              count(*) FILTER (WHERE z.classification IS NULL)::int AS no_data,
              COALESCE(sum(GREATEST(z.flow_difference_lpm, 0)), 0)::float AS loss_rate_lpm,
              max(z.evaluated_at) AS last_update
       FROM pipelines p LEFT JOIN zone_status z ON z.pipeline_id = p.id WHERE p.area_id = $1`, [req.params.id]);
    const { rows: [alerts] } = await pool.query(
      `SELECT count(*)::int AS active FROM alerts a JOIN pipelines p ON p.id = a.pipeline_id
       WHERE p.area_id = $1 AND a.status <> 'resolved'`, [req.params.id]);
    // Bar chart: pipelines with readings, largest flow difference first.
    const { rows: flows } = await pool.query(
      `SELECT p.id AS pipeline_id, r.incoming_flow_lpm, r.outgoing_flow_lpm, z.classification
       FROM zone_status z JOIN pipelines p ON p.id = z.pipeline_id JOIN sensor_readings r ON r.id = z.reading_id
       WHERE p.area_id = $1 ORDER BY z.flow_difference_lpm DESC, p.id LIMIT 10`, [req.params.id]);
    res.json({
      ...counts,
      active_alerts: alerts.active,
      loss_volume_l: counts.loss_rate_lpm * cfg.monitoring_interval_min,
      interval_min: cfg.monitoring_interval_min,
      flows,
    });
  });

  r.get('/pipelines/:id', async (req, res) => {
    const { rows: [p] } = await pool.query(
      `SELECT p.id, p.area_id, p.name, p.start_node, p.end_node, p.length_m, p.tier,
              z.classification, z.breaches, z.flow_difference_lpm, z.water_loss_pct, z.evaluated_at
       FROM pipelines p LEFT JOIN zone_status z ON z.pipeline_id = p.id WHERE p.id = $1`, [req.params.id]);
    if (!p) throw new HttpError(404, 'Pipeline not found');
    const [nodes, sensors, reading, alert] = await Promise.all([
      pool.query('SELECT id, kind FROM nodes WHERE id IN ($1, $2)', [p.start_node, p.end_node]),
      pool.query('SELECT id, type, model, unit, node_id FROM sensors WHERE pipeline_id = $1 OR node_id IN ($2, $3) ORDER BY id', [p.id, p.start_node, p.end_node]),
      pool.query(`SELECT ${READING_COLS}, s.damage_enabled, s.damage_type, s.damage_location_m, s.severity
                  FROM sensor_readings r LEFT JOIN simulation_scenarios s ON s.id = r.scenario_id
                  WHERE r.pipeline_id = $1 ORDER BY r.measured_at DESC, r.id DESC LIMIT 1`, [p.id]),
      pool.query("SELECT id, status, severity, issue_type, damage_location_m FROM alerts WHERE pipeline_id = $1 AND status <> 'resolved'", [p.id]),
    ]);
    res.json({ ...p, nodes: nodes.rows, sensors: sensors.rows, latest_reading: reading.rows[0] || null, open_alert: alert.rows[0] || null });
  });

  // ----- Configuration -----
  r.get('/config', async (_req, res) => {
    const { rows } = await pool.query(`SELECT key, value::float AS value, unit, description FROM configuration
       ORDER BY array_position(ARRAY['water_loss_pct_max','pressure_bar_min','vibration_mms_max','verification_normal_readings','monitoring_interval_min'], key), key`);
    res.json(rows);
  });

  r.put('/config', async (req, res) => {
    const updates = Object.entries(req.body || {});
    for (const [key, value] of updates) {
      const n = Number(value);
      if (value === '' || !Number.isFinite(n) || n < 0) throw new HttpError(400, `${key} must be a non-negative number`);
      if (key === 'verification_normal_readings' && (!Number.isInteger(n) || n < 1)) throw new HttpError(400, 'Verification readings must be a whole number of at least 1');
      const { rowCount } = await pool.query('UPDATE configuration SET value = $2 WHERE key = $1', [key, n]);
      if (!rowCount) throw new HttpError(400, `Unknown setting: ${key}`);
    }
    realtime.broadcast({ type: 'config' });
    res.json({ ok: true });
  });

  // ----- Hardware Simulation -----
  r.post('/simulation/run', async (req, res) => {
    const out = await runSimulation(pool, req.body || {}, req.userId);
    realtime.broadcast({ type: 'update', topics: out.events, pipeline_id: req.body.pipeline_id, alert_action: out.alert_action, alert_id: out.alert_id });
    res.json(out);
  });

  // ----- Alerts and maintenance -----
  r.get('/alerts', async (req, res) => {
    const scope = req.query.scope || 'open';
    const where = scope === 'open' ? "WHERE a.status <> 'resolved'" : scope === 'resolved' ? "WHERE a.status = 'resolved'" : '';
    const { rows } = await pool.query(
      `SELECT a.id, a.pipeline_id, p.name AS pipeline_name, a.severity, a.issue_type, a.status, a.detected_at, a.updated_at, a.resolved_at,
              (SELECT team_name FROM maintenance_assignments m WHERE m.alert_id = a.id ORDER BY m.assigned_at DESC LIMIT 1) AS team_name
       FROM alerts a JOIN pipelines p ON p.id = a.pipeline_id ${where}
       ORDER BY (a.status = 'resolved'), a.severity = 'critical' DESC, a.detected_at DESC`);
    res.json(rows);
  });

  r.get('/alerts/:id', async (req, res) => {
    const { rows: [a] } = await pool.query(
      `SELECT a.*, p.name AS pipeline_name, p.area_id, p.start_node, p.end_node, p.length_m
       FROM alerts a JOIN pipelines p ON p.id = a.pipeline_id WHERE a.id = $1`, [req.params.id]);
    if (!a) throw new HttpError(404, 'Alert not found');
    const [readings, history, assignments] = await Promise.all([
      pool.query(`SELECT ${READING_COLS} FROM sensor_readings r WHERE r.id IN ($1, $2) ORDER BY r.id`, [a.detection_reading_id, a.latest_reading_id]),
      pool.query('SELECT h.status, h.note, h.reading_id, h.created_at, u.name AS user_name FROM alert_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.alert_id = $1 ORDER BY h.id', [a.id]),
      pool.query('SELECT m.team_name, m.assigned_at, u.name AS assigned_by FROM maintenance_assignments m LEFT JOIN users u ON u.id = m.assigned_by WHERE m.alert_id = $1 ORDER BY m.id', [a.id]),
    ]);
    const byId = Object.fromEntries(readings.rows.map(x => [x.id, x]));
    res.json({ ...a, detection_reading: byId[a.detection_reading_id], latest_reading: byId[a.latest_reading_id], history: history.rows, assignments: assignments.rows });
  });

  r.post('/alerts/:id/:action', async (req, res) => {
    const { action } = req.params;
    if (!['review', 'assign', 'start', 'complete', 'reopen', 'progress'].includes(action)) throw new HttpError(404, 'Unknown action');
    const status = await updateAlert(pool, Number(req.params.id), action, req.body || {}, req.userId);
    realtime.broadcast({ type: 'update', topics: ['alerts'], alert_id: Number(req.params.id) });
    res.json({ status });
  });

  // ----- Notifications -----
  r.get('/notifications', async (_req, res) => {
    const { rows } = await pool.query('SELECT id, alert_id, message, created_at, read_at FROM notifications ORDER BY id DESC LIMIT 50');
    res.json(rows);
  });

  r.post('/notifications/read-all', async (_req, res) => {
    await pool.query('UPDATE notifications SET read_at = now() WHERE read_at IS NULL');
    realtime.broadcast({ type: 'update', topics: ['notifications'] });
    res.json({ ok: true });
  });

  return r;
}
