import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { HttpError } from './services.js';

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

  router.post('/auth/register', async (req, res) => {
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

  router.post('/auth/login', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.password_hash))) throw new HttpError(401, 'Incorrect email or password');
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
