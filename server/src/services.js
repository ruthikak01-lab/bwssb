import { tx, loadConfig } from './db/index.js';
import { evaluateReading, applyToAlert, nextStatus } from './detection.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const num = (v, name, { min = -Infinity } = {}) => {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < min) throw new HttpError(400, `${name} must be a number${min > -Infinity ? ` >= ${min}` : ''}`);
  return n;
};

// Documentation 7.5 and 12.2: the simulation submits a scenario and readings;
// the backend validates, evaluates, stores status and updates alerts.
// Returns { events } describing what changed, for the real-time service.
export async function runSimulation(pool, body, userId) {
  const pipelineId = String(body.pipeline_id || '');
  const damageEnabled = Boolean(body.damage_enabled);
  const reading = {
    incoming_flow_lpm: num(body.incoming_flow_lpm, 'Incoming flow', { min: 0 }),
    outgoing_flow_lpm: num(body.outgoing_flow_lpm, 'Outgoing flow', { min: 0 }),
    pressure_bar: num(body.pressure_bar, 'Pressure', { min: 0 }),
    vibration_mms: num(body.vibration_mms, 'Vibration', { min: 0 }),
  };

  return tx(pool, async c => {
    const { rows: [pipe] } = await c.query('SELECT id, length_m FROM pipelines WHERE id = $1', [pipelineId]);
    if (!pipe) throw new HttpError(404, `Pipeline ${pipelineId} not found`);

    let damageType = null, damageLocation = null, severity = null;
    if (damageEnabled) {
      if (!['leakage', 'blockage'].includes(body.damage_type)) throw new HttpError(400, 'Damage type must be leakage or blockage');
      if (!['low', 'medium', 'high'].includes(body.severity)) throw new HttpError(400, 'Severity must be low, medium or high');
      damageType = body.damage_type;
      severity = body.severity;
      damageLocation = num(body.damage_location_m, 'Damage location', { min: 0 });
      if (damageLocation > pipe.length_m) throw new HttpError(400, `Damage location must be within the ${pipe.length_m} m pipeline`);
    }

    const { rows: [scenario] } = await c.query(
      `INSERT INTO simulation_scenarios (pipeline_id, damage_enabled, damage_type, damage_location_m, severity, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [pipelineId, damageEnabled, damageType, damageLocation, severity, userId]);

    // Associate the reading with the pipeline's own sensor when the network has one.
    const { rows: [sensor] } = await c.query('SELECT id FROM sensors WHERE pipeline_id = $1 ORDER BY id LIMIT 1', [pipelineId]);
    const { rows: [saved] } = await c.query(
      `INSERT INTO sensor_readings (pipeline_id, sensor_id, scenario_id, source, incoming_flow_lpm, outgoing_flow_lpm, pressure_bar, vibration_mms)
       VALUES ($1,$2,$3,'simulation',$4,$5,$6,$7) RETURNING id, measured_at`,
      [pipelineId, sensor?.id ?? null, scenario.id, reading.incoming_flow_lpm, reading.outgoing_flow_lpm, reading.pressure_bar, reading.vibration_mms]);

    const cfg = await loadConfig(c);
    const result = evaluateReading(reading, cfg);
    const { rows: [open] } = await c.query(
      "SELECT * FROM alerts WHERE pipeline_id = $1 AND status <> 'resolved' FOR UPDATE", [pipelineId]);
    const decision = applyToAlert(open || null, result, cfg);
    const events = ['network'];

    let alertId = open?.id ?? null;
    if (decision.action === 'create') {
      const { rows: [a] } = await c.query(
        `INSERT INTO alerts (pipeline_id, severity, issue_type, status, detection_reading_id, latest_reading_id, damage_location_m)
         VALUES ($1,$2,$3,'pending',$4,$4,$5) RETURNING id`,
        [pipelineId, decision.severity, damageType, saved.id, damageLocation]);
      alertId = a.id;
      await c.query('INSERT INTO alert_history (alert_id, status, note, reading_id) VALUES ($1,$2,$3,$4)', [alertId, 'pending', decision.note, saved.id]);
      await c.query('INSERT INTO notifications (alert_id, message) VALUES ($1,$2)',
        [alertId, `${decision.severity === 'critical' ? 'Critical' : 'Suspicious'} condition on pipeline ${pipelineId} (${result.breaches.join(', ').replaceAll('_', ' ')})`]);
      events.push('alerts', 'notifications');
    } else if (decision.action === 'update') {
      await c.query(
        `UPDATE alerts SET severity = $2, latest_reading_id = $3, verify_normal_count = $4, updated_at = now(),
           issue_type = COALESCE($5, issue_type), damage_location_m = COALESCE($6, damage_location_m)
         WHERE id = $1`,
        [alertId, decision.severity, saved.id, decision.verifyCount, damageType, damageLocation]);
      if (decision.note) await c.query('INSERT INTO alert_history (alert_id, status, note, reading_id) VALUES ($1,$2,$3,$4)', [alertId, open.status, decision.note, saved.id]);
      events.push('alerts');
    } else if (decision.action === 'resolve') {
      await c.query(
        `UPDATE alerts SET status = 'resolved', latest_reading_id = $2, verify_normal_count = $3, updated_at = now(), resolved_at = now() WHERE id = $1`,
        [alertId, saved.id, decision.verifyCount]);
      await c.query('INSERT INTO alert_history (alert_id, status, note, reading_id) VALUES ($1,$2,$3,$4)', [alertId, 'resolved', decision.note, saved.id]);
      await c.query('INSERT INTO notifications (alert_id, message) VALUES ($1,$2)', [alertId, `Alert #${alertId} on pipeline ${pipelineId} resolved after sensor verification`]);
      events.push('alerts', 'notifications');
    }

    await c.query(
      `INSERT INTO zone_status (pipeline_id, classification, reading_id, breaches, flow_difference_lpm, water_loss_pct, evaluated_at)
       VALUES ($1,$2,$3,$4,$5,$6,now())
       ON CONFLICT (pipeline_id) DO UPDATE SET classification = EXCLUDED.classification, reading_id = EXCLUDED.reading_id,
         breaches = EXCLUDED.breaches, flow_difference_lpm = EXCLUDED.flow_difference_lpm, water_loss_pct = EXCLUDED.water_loss_pct, evaluated_at = now()`,
      [pipelineId, decision.zoneClassification, saved.id, JSON.stringify(result.breaches), result.flow_difference_lpm, result.water_loss_pct]);

    return { reading_id: saved.id, scenario_id: scenario.id, result, zone: decision.zoneClassification, alert_id: alertId, alert_action: decision.action, events };
  });
}

export async function updateAlert(pool, alertId, action, body, userId) {
  return tx(pool, async c => {
    const { rows: [alert] } = await c.query('SELECT * FROM alerts WHERE id = $1 FOR UPDATE', [alertId]);
    if (!alert) throw new HttpError(404, 'Alert not found');

    if (action === 'progress') {
      const note = String(body.note || '').trim();
      if (!note) throw new HttpError(400, 'Progress note is required');
      await c.query('INSERT INTO alert_history (alert_id, status, note, user_id) VALUES ($1,$2,$3,$4)', [alertId, alert.status, note, userId]);
      return alert.status;
    }

    const to = nextStatus(alert.status, action);
    if (!to) throw new HttpError(409, `Cannot ${action} an alert that is ${alert.status.replaceAll('_', ' ')}`);

    let note = { review: 'Reviewed by staff', start: 'Repair work started', complete: 'Repair reported complete; waiting for sensor verification', reopen: 'Returned to maintenance for further work' }[action];
    if (action === 'assign') {
      const team = String(body.team_name || '').trim();
      if (!team) throw new HttpError(400, 'Maintenance team or worker name is required');
      await c.query('INSERT INTO maintenance_assignments (alert_id, team_name, assigned_by) VALUES ($1,$2,$3)', [alertId, team, userId]);
      note = `Assigned to ${team}`;
    }
    await c.query('UPDATE alerts SET status = $2, verify_normal_count = 0, updated_at = now() WHERE id = $1', [alertId, to]);
    await c.query('INSERT INTO alert_history (alert_id, status, note, user_id) VALUES ($1,$2,$3,$4)', [alertId, to, note, userId]);
    return to;
  });
}
