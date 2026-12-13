// Shared detection engine: the single source of zone status (documentation 9.5).
// Rules: each parameter beyond its configured limit is one breach.
// 0 breaches = normal, 1 = suspicious, 2 or more = critical.

export function evaluateReading(r, cfg) {
  const flowDifference = r.incoming_flow_lpm - r.outgoing_flow_lpm;
  // Water loss share is undefined when there is no incoming flow.
  const waterLossPct = r.incoming_flow_lpm > 0 ? (flowDifference / r.incoming_flow_lpm) * 100 : null;

  const breaches = [];
  if (waterLossPct !== null && waterLossPct > cfg.water_loss_pct_max) breaches.push('water_loss');
  if (r.pressure_bar < cfg.pressure_bar_min) breaches.push('pressure');
  if (r.vibration_mms > cfg.vibration_mms_max) breaches.push('vibration');

  const classification = breaches.length === 0 ? 'normal' : breaches.length === 1 ? 'suspicious' : 'critical';
  return {
    classification,
    breaches,
    flow_difference_lpm: flowDifference,
    water_loss_pct: waterLossPct,
    // Estimated volume = flow difference x time (documentation 9.2), over one monitoring interval.
    estimated_loss_l: Math.max(0, flowDifference) * cfg.monitoring_interval_min,
  };
}

// Decides what a new evaluated reading does to the pipeline's open alert
// (documentation 11.1, 11.4). Pure function: the caller persists the result.
//   openAlert: { status, severity, verify_normal_count } or null
// Returns { action, severity, verifyCount, zoneClassification, note }
//   action: 'create' | 'update' | 'resolve' | 'none'
export function applyToAlert(openAlert, result, cfg) {
  const abnormal = result.classification !== 'normal';

  if (!openAlert) {
    return abnormal
      ? { action: 'create', severity: result.classification, verifyCount: 0, zoneClassification: result.classification, note: 'Alert created by detection engine' }
      : { action: 'none', zoneClassification: 'normal' };
  }

  const verifying = openAlert.status === 'awaiting_verification';

  if (abnormal) {
    return {
      action: 'update',
      severity: result.classification,
      verifyCount: 0,
      zoneClassification: result.classification,
      note: verifying ? 'Verification failed: reading still abnormal' : null,
    };
  }

  if (verifying) {
    const count = openAlert.verify_normal_count + 1;
    if (count >= cfg.verification_normal_readings) {
      return { action: 'resolve', verifyCount: count, zoneClassification: 'normal', note: `Verified: ${count} consecutive normal readings` };
    }
    return {
      action: 'update',
      severity: openAlert.severity,
      verifyCount: count,
      zoneClassification: openAlert.severity,
      note: `Normal reading ${count} of ${cfg.verification_normal_readings} for verification`,
    };
  }

  // Normal reading while the issue is still open and not yet repaired: the zone
  // does not return to Normal until the issue is verified and resolved.
  return { action: 'update', severity: openAlert.severity, verifyCount: 0, zoneClassification: openAlert.severity, note: null };
}

// Manual workflow transitions (documentation 11.3). Resolution happens only
// through sensor verification, never by hand.
export const TRANSITIONS = {
  review: { from: ['pending'], to: 'reviewed' },
  assign: { from: ['reviewed', 'assigned'], to: 'assigned' },
  start: { from: ['assigned'], to: 'under_maintenance' },
  complete: { from: ['under_maintenance'], to: 'awaiting_verification' },
  reopen: { from: ['awaiting_verification'], to: 'under_maintenance' },
};

export function nextStatus(current, action) {
  const t = TRANSITIONS[action];
  if (!t) throw new Error(`Unknown action: ${action}`);
  if (!t.from.includes(current)) return null;
  return t.to;
}
