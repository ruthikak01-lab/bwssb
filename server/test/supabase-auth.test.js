// Supabase Auth sign-in exchange, verified offline: the test creates its own
// signing key and passes the matching public key as SUPABASE_JWKS.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';

const PROJECT = 'https://example-project.supabase.co';
const key = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const otherKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
process.env.SUPABASE_URL = PROJECT;
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_only';
process.env.SUPABASE_JWKS = JSON.stringify({ keys: [{ ...key.publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'ES256', use: 'sig' }] });
process.env.JWT_SECRET ||= 'test-only-secret';

const { createPool, setupDatabase } = await import('../src/db/index.js');
const { createApp } = await import('../src/app.js');
const { attachRealtime } = await import('../src/realtime.js');

const token = (overrides = {}, signWith = key.privateKey) => jwt.sign(
  { sub: '11111111-2222-3333-4444-555555555555', email: 'Field.Staff@example.test', role: 'authenticated', aud: 'authenticated',
    iss: `${PROJECT}/auth/v1`, user_metadata: { name: 'Field Staff' }, exp: Math.floor(Date.now() / 1000) + 3600, ...overrides },
  signWith, { algorithm: 'ES256', keyid: 'test-key' });

let pool, server, base;
const call = async (method, path, body, cookie = '') => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
};

before(async () => {
  pool = createPool('memory://');
  await setupDatabase(pool);
  server = http.createServer();
  server.on('request', createApp(pool, attachRealtime(server)));
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server?.close(); await pool?.end(); });

test('config reports Supabase sign-in with the publishable key only', async () => {
  const { body } = await call('GET', '/auth/config');
  assert.deepEqual(body, { mode: 'supabase', supabase: { url: PROJECT, publishableKey: 'sb_publishable_test_only' } });
});

test('local register and login are disabled in Supabase mode', async () => {
  assert.equal((await call('POST', '/auth/register', { name: 'x', email: 'x@example.test', password: 'password123' })).status, 400);
  assert.equal((await call('POST', '/auth/login', { email: 'x@example.test', password: 'password123' })).status, 400);
});

test('a valid Supabase token creates a session; the same user signs in again', async () => {
  const first = await call('POST', '/auth/supabase', { access_token: token() });
  assert.equal(first.status, 200);
  assert.equal(first.body.email, 'field.staff@example.test');
  assert.equal(first.body.name, 'Field Staff');
  assert.equal((await call('GET', '/auth/me', null, first.cookie)).body.id, first.body.id);
  assert.equal((await call('GET', '/areas', null, first.cookie)).status, 200);

  const again = await call('POST', '/auth/supabase', { access_token: token() });
  assert.equal(again.body.id, first.body.id);
});

test('invalid Supabase tokens are rejected', async () => {
  assert.equal((await call('POST', '/auth/supabase', {})).status, 401);
  assert.equal((await call('POST', '/auth/supabase', { access_token: 'not-a-token' })).status, 401);
  assert.equal((await call('POST', '/auth/supabase', { access_token: token({ iss: 'https://other-project.supabase.co/auth/v1' }) })).status, 401);
  assert.equal((await call('POST', '/auth/supabase', { access_token: token({ exp: Math.floor(Date.now() / 1000) - 60 }) })).status, 401);
  assert.equal((await call('POST', '/auth/supabase', { access_token: token({}, otherKey.privateKey) })).status, 401);
});
