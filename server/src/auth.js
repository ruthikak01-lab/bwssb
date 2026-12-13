import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { verifyCredentials } from '@supabase/server/core';
import { fromSupabaseUrl } from '@supabase/server';
import { HttpError } from './services.js';

// Supabase Auth is used when SUPABASE_URL is set; otherwise local email and password.
export const supabaseAuthEnabled = () => Boolean(process.env.SUPABASE_URL);

export function checkSupabaseAuthConfig() {
  if (!supabaseAuthEnabled()) return;
  const missing = ['SUPABASE_PUBLISHABLE_KEY'].filter(k => !process.env[k]);
  if (!process.env.SUPABASE_JWKS_URL && !process.env.SUPABASE_JWKS) missing.push('SUPABASE_JWKS_URL');
  if (missing.length) throw new Error(`SUPABASE_URL is set but ${missing.join(' and ')} is missing`);
}

export const COOKIE = 'bwssd_token';
const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');
  return process.env.JWT_SECRET;
};

const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 3600 * 1000 };
const publicUser = u => ({ id: u.id, email: u.email, name: u.name, created_at: u.created_at });

export function verifyToken(token) {
  try { return jwt.verify(token, secret()); } catch { return null; }
}

export function requireAuth(req, _res, next) {
  const payload = req.cookies?.[COOKIE] && verifyToken(req.cookies[COOKIE]);
  if (!payload) return next(new HttpError(401, 'Not signed in'));
  req.userId = payload.sub;
  next();
}

export function authRoutes(router, pool) {
  const signIn = (res, user) => {
    res.cookie(COOKIE, jwt.sign({ sub: user.id }, secret(), { expiresIn: '7d' }), cookieOpts);
    res.json(publicUser(user));
  };

  // Tells the browser which sign-in to show. The publishable key is meant for browsers.
  router.get('/auth/config', (_req, res) => {
    res.json(supabaseAuthEnabled()
      ? { mode: 'supabase', supabase: { url: process.env.SUPABASE_URL, publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY } }
      : { mode: 'local' });
  });

  // Exchanges a Supabase Auth access token for this app's session cookie.
  router.post('/auth/supabase', async (req, res) => {
    if (!supabaseAuthEnabled()) throw new HttpError(400, 'Supabase sign-in is not configured');
    const { data: auth, error } = await verifyCredentials(
      { token: String(req.body.access_token || '') || null, apikey: null },
      { auth: 'user', issuer: fromSupabaseUrl(process.env.SUPABASE_URL) },
    );
    if (error) throw new HttpError(401, 'Supabase sign-in could not be verified');
    const claims = auth.userClaims;
    const email = String(claims.email || '').toLowerCase();
    if (!email) throw new HttpError(400, 'Supabase account has no email address');
    const name = String(claims.userMetadata?.name || '').trim() || email.split('@')[0];
    // Link to an existing account with the same email (created with local sign-in), or create one.
    let { rows: [user] } = await pool.query('SELECT * FROM users WHERE auth_id = $1', [claims.id]);
    if (!user) ({ rows: [user] } = await pool.query('UPDATE users SET auth_id = $1 WHERE email = $2 AND auth_id IS NULL RETURNING *', [claims.id, email]));
    if (!user) ({ rows: [user] } = await pool.query('INSERT INTO users (auth_id, email, name) VALUES ($1,$2,$3) RETURNING *', [claims.id, email, name]));
    signIn(res, user);
  });

  const localOnly = (_req, _res, next) => next(supabaseAuthEnabled() ? new HttpError(400, 'This server uses Supabase sign-in') : undefined);

  router.post('/auth/register', localOnly, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim();
    const password = String(req.body.password || '');
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
    if (!name) throw new HttpError(400, 'Name is required');
    if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    const hash = await bcrypt.hash(password, 10);
    const { rows: [user] } = await pool.query(
      'INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING *', [email, name, hash]);
    if (!user) throw new HttpError(409, 'An account with this email already exists');
    signIn(res, user);
  });

  router.post('/auth/login', localOnly, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (!user?.password_hash || !(await bcrypt.compare(String(req.body.password || ''), user.password_hash))) throw new HttpError(401, 'Incorrect email or password');
    signIn(res, user);
  });

  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, async (req, res) => {
    const { rows: [user] } = await pool.query('SELECT * FROM users WHERE id = $1', [req.userId]);
    if (!user) throw new HttpError(401, 'Not signed in');
    res.json(publicUser(user));
  });

  router.patch('/profile', requireAuth, async (req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw new HttpError(400, 'Name is required');
    const { rows: [user] } = await pool.query('UPDATE users SET name = $2 WHERE id = $1 RETURNING *', [req.userId, name]);
    res.json(publicUser(user));
  });
}
