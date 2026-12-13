import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReading, applyToAlert, nextStatus } from '../src/detection.js';

const cfg = { water_loss_pct_max: 12, pressure_bar_min: 2.5, vibration_mms_max: 4.2, verification_normal_readings: 2, monitoring_interval_min: 30 };
const reading = o => ({ incoming_flow_lpm: 100, outgoing_flow_lpm: 100, pressure_bar: 3, vibration_mms: 1, ...o });

test('no breaches is normal', () => {
  const r = evaluateReading(reading(), cfg);
  assert.equal(r.classification, 'normal');
  assert.deepEqual(r.breaches, []);
});

test('limits are exclusive: exactly at the limit is not a breach', () => {
  const r = evaluateReading(reading({ outgoing_flow_lpm: 88, pressure_bar: 2.5, vibration_mms: 4.2 }), cfg);
  assert.equal(r.water_loss_pct, 12);
  assert.equal(r.classification, 'normal');
});

test('one breach is suspicious, two or more is critical', () => {
  assert.equal(evaluateReading(reading({ pressure_bar: 2.4 }), cfg).classification, 'suspicious');
  assert.equal(evaluateReading(reading({ pressure_bar: 2.4, vibration_mms: 5 }), cfg).classification, 'critical');
  const all = evaluateReading(reading({ outgoing_flow_lpm: 80, pressure_bar: 1, vibration_mms: 9 }), cfg);
  assert.deepEqual(all.breaches, ['water_loss', 'pressure', 'vibration']);
  assert.equal(all.classification, 'critical');
});

test('flow difference and estimated volume follow documentation 9.1 and 9.2', () => {
  const r = evaluateReading(reading({ outgoing_flow_lpm: 80 }), cfg);
  assert.equal(r.flow_difference_lpm, 20);
  assert.equal(r.water_loss_pct, 20);
  assert.equal(r.estimated_loss_l, 600); // 20 L/min x 30 min
});

test('zero incoming flow gives no water-loss share and no loss breach', () => {
  const r = evaluateReading(reading({ incoming_flow_lpm: 0, outgoing_flow_lpm: 0 }), cfg);
  assert.equal(r.water_loss_pct, null);
  assert.equal(r.classification, 'normal');
});

test('negative flow difference is not counted as loss volume', () => {
  assert.equal(evaluateReading(reading({ outgoing_flow_lpm: 110 }), cfg).estimated_loss_l, 0);
});

const result = c => ({ classification: c });

test('abnormal reading without an open alert creates one', () => {
  const d = applyToAlert(null, result('critical'), cfg);
  assert.equal(d.action, 'create');
  assert.equal(d.severity, 'critical');
});

test('normal reading without an alert does nothing', () => {
  assert.deepEqual(applyToAlert(null, result('normal'), cfg), { action: 'none', zoneClassification: 'normal' });
});

test('normal reading on an unrepaired open alert keeps the zone abnormal', () => {
  const d = applyToAlert({ status: 'assigned', severity: 'suspicious', verify_normal_count: 0 }, result('normal'), cfg);
  assert.equal(d.action, 'update');
  assert.equal(d.zoneClassification, 'suspicious');
});

test('verification needs the configured number of consecutive normal readings', () => {
  const alert = { status: 'awaiting_verification', severity: 'critical', verify_normal_count: 0 };
  const first = applyToAlert(alert, result('normal'), cfg);
  assert.equal(first.action, 'update');
  assert.equal(first.verifyCount, 1);
  assert.equal(first.zoneClassification, 'critical');

  const second = applyToAlert({ ...alert, verify_normal_count: 1 }, result('normal'), cfg);
  assert.equal(second.action, 'resolve');
  assert.equal(second.zoneClassification, 'normal');
});

test('abnormal reading during verification resets the count', () => {
  const d = applyToAlert({ status: 'awaiting_verification', severity: 'critical', verify_normal_count: 1 }, result('suspicious'), cfg);
  assert.equal(d.action, 'update');
  assert.equal(d.verifyCount, 0);
  assert.match(d.note, /Verification failed/);
});

test('workflow transitions follow documentation 11.3', () => {
  assert.equal(nextStatus('pending', 'review'), 'reviewed');
  assert.equal(nextStatus('reviewed', 'assign'), 'assigned');
  assert.equal(nextStatus('assigned', 'start'), 'under_maintenance');
  assert.equal(nextStatus('under_maintenance', 'complete'), 'awaiting_verification');
  assert.equal(nextStatus('awaiting_verification', 'reopen'), 'under_maintenance');
  assert.equal(nextStatus('pending', 'complete'), null);
  assert.equal(nextStatus('awaiting_verification', 'complete'), null);
});
