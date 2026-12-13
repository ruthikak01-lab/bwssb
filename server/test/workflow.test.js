// End-to-end API test of the core workflow (documentation 15.2 and 15.3).
// Requires a disposable PostgreSQL database in TEST_DATABASE_URL; it is wiped.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createPool, setupDatabase } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { attachRealtime } from '../src/realtime.js';

const url = process.env.TEST_DATABASE_URL;
process.env.JWT_SECRET ||= 'test-only-secret';

let pool, server, base, cookie = '';

const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, body: await res.json() };
};

const normal = { incoming_flow_lpm: 100, outgoing_flow_lpm: 98, pressure_bar: 3, vibration_mms: 1 };

before(async () => {
  if (!url) return;
  pool = createPool(url);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await setupDatabase(pool);
  server = http.createServer();
  server.on('request', createApp(pool, attachRealtime(server)));
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  server?.close();
  await pool?.end();
});

test('core workflow: simulate, detect, alert, repair, verify, resolve', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  assert.equal((await call('GET', '/areas')).status, 401, 'API requires sign-in');

  assert.equal((await call('POST', '/auth/register', { name: 'Test Staff', email: 'staff@example.test', password: 'password123' })).status, 200);
  assert.equal((await call('GET', '/auth/me')).body.name, 'Test Staff');

  const network = (await call('GET', '/areas/indiranagar/network')).body;
  assert.equal(network.pipelines.length, 88);
  const pipe = network.pipelines.find(p => p.length_m > 300);

  // Before any reading: no zone data, nothing counted as Normal.
  let summary = (await call('GET', '/areas/indiranagar/summary')).body;
  assert.equal(summary.no_data, 88);
  assert.equal(summary.normal, 0);

  // Invalid input is rejected.
  const bad = await call('POST', '/simulation/run', { pipeline_id: pipe.id, damage_enabled: true, damage_type: 'leakage', severity: 'high', damage_location_m: pipe.length_m + 1, ...normal });
  assert.equal(bad.status, 400);

  // Leak: water loss 20% and low pressure -> 2 breaches -> critical.
  const leak = await call('POST', '/simulation/run', {
    pipeline_id: pipe.id, damage_enabled: true, damage_type: 'leakage', severity: 'high', damage_location_m: 150,
    incoming_flow_lpm: 100, outgoing_flow_lpm: 80, pressure_bar: 2.1, vibration_mms: 1,
  });
  assert.equal(leak.status, 200);
  assert.equal(leak.body.zone, 'critical');
  assert.equal(leak.body.alert_action, 'create');
  const alertId = leak.body.alert_id;

  summary = (await call('GET', '/areas/indiranagar/summary')).body;
  assert.equal(summary.critical, 1);
  assert.equal(summary.active_alerts, 1);
  assert.equal(summary.loss_rate_lpm, 20);
  assert.equal(summary.loss_volume_l, 600);
  assert.equal((await call('GET', '/notifications')).body.length, 1);

  // Repair cannot be reported before the issue is in maintenance.
  assert.equal((await call('POST', `/alerts/${alertId}/complete`)).status, 409);
  assert.equal((await call('POST', `/alerts/${alertId}/review`)).body.status, 'reviewed');
  assert.equal((await call('POST', `/alerts/${alertId}/assign`, { team_name: '' })).status, 400);
  assert.equal((await call('POST', `/alerts/${alertId}/assign`, { team_name: 'Fitter gang A' })).body.status, 'assigned');
  assert.equal((await call('POST', `/alerts/${alertId}/start`)).body.status, 'under_maintenance');
  assert.equal((await call('POST', `/alerts/${alertId}/complete`)).body.status, 'awaiting_verification');

  // Reporting completion does not set the zone to Normal.
  let detail = (await call('GET', `/pipelines/${pipe.id}`)).body;
  assert.equal(detail.classification, 'critical');

  // First normal reading: still awaiting verification.
  const v1 = await call('POST', '/simulation/run', { pipeline_id: pipe.id, damage_enabled: false, ...normal });
  assert.equal(v1.body.zone, 'critical');
  assert.equal((await call('GET', `/alerts/${alertId}`)).body.status, 'awaiting_verification');

  // Second consecutive normal reading: resolved and Normal.
  const v2 = await call('POST', '/simulation/run', { pipeline_id: pipe.id, damage_enabled: false, ...normal });
  assert.equal(v2.body.alert_action, 'resolve');
  const resolved = (await call('GET', `/alerts/${alertId}`)).body;
  assert.equal(resolved.status, 'resolved');
  assert.ok(resolved.history.some(h => /Verified: 2 consecutive normal readings/.test(h.note)));
  detail = (await call('GET', `/pipelines/${pipe.id}`)).body;
  assert.equal(detail.classification, 'normal');
  assert.equal(detail.open_alert, null);

  summary = (await call('GET', '/areas/indiranagar/summary')).body;
  assert.equal(summary.active_alerts, 0);
  assert.equal(summary.normal, 1);
});

test('failed verification keeps the issue open', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const pipe = (await call('GET', '/areas/indiranagar/network')).body.pipelines[5];
  const r = await call('POST', '/simulation/run', { pipeline_id: pipe.id, damage_enabled: false, ...normal, vibration_mms: 6 });
  assert.equal(r.body.zone, 'suspicious');
  const id = r.body.alert_id;
  for (const [a, b] of [['review'], ['assign', { team_name: 'Team B' }], ['start'], ['complete']]) await call('POST', `/alerts/${id}/${a}`, b);
  await call('POST', '/simulation/run', { pipeline_id: pipe.id, damage_enabled: false, ...normal });
  const again = await call('POST', '/simulation/run', { pipeline_id: pipe.id, damage_enabled: false, ...normal, vibration_mms: 6 });
  assert.equal(again.body.alert_action, 'update');
  const alert = (await call('GET', `/alerts/${id}`)).body;
  assert.equal(alert.status, 'awaiting_verification');
  assert.equal(alert.verify_normal_count, 0);
  assert.ok(alert.history.some(h => /Verification failed/.test(h.note)));
});
