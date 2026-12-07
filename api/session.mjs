import { createHmac, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import directory from '../profiles.js';

const scryptAsync = promisify(scrypt);
const cookieName = '__Host-giro_session';
const durationSeconds = 8 * 60 * 60;
const attemptWindowMs = 10 * 60 * 1000;
const attempts = new Map();
const idExists = (id) => directory.profiles.some((profile) => profile.id === id);
let config;
let stock;

function authConfig() {
  if (config) return config;
  const { salt, passwordHash, sessionKey } = JSON.parse(process.env.GIRO_AUTH || '{}');
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(passwordHash) || !/^[a-f0-9]{64}$/.test(sessionKey)) {
    throw new Error('Autenticação indisponível.');
  }
  config = {
    salt: Buffer.from(salt, 'hex'),
    passwordHash: Buffer.from(passwordHash, 'hex'),
    sessionKey: Buffer.from(sessionKey, 'hex'),
  };
  return config;
}

function inventory() {
  if (stock) return stock;
  const encoded = process.env.GIRO_ESTOQUE_GZIP;
  if (!encoded && process.env.VERCEL_ENV !== 'production') return null;
  const candidate = JSON.parse(gunzipSync(Buffer.from(encoded || '', 'base64'), { maxOutputLength: 1024 * 1024 }));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate?.date) ||
      !Array.isArray(candidate.stores) || !candidate.stores.length ||
      !Array.isArray(candidate.vehicles) || !candidate.vehicles.length ||
      candidate.vehicles.some((vehicle) => !vehicle.id || !candidate.stores.includes(vehicle.store))) {
    throw new Error('Estoque indisponível.');
  }
  stock = candidate;
  return stock;
}

function sign(value) {
  return createHmac('sha256', authConfig().sessionKey).update(value).digest();
}

export function currentProfile(cookie) {
  const token = (cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`));
  const match = /^([a-z0-9]+)\.(\d{10})\.([a-zA-Z0-9_-]{43})$/.exec(token?.slice(cookieName.length + 1) ?? '');
  if (!match) return null;
  const [, id, exp, signature] = match;
  const expiresAt = Number(exp) * 1000;
  if (!idExists(id) || expiresAt <= Date.now()) return null;
  const actual = Buffer.from(signature, 'base64url');
  return timingSafeEqual(sign(`${id}.${exp}`), actual) ? { profileId: id, expiresAt } : null;
}

function sessionCookie(value, maxAge) {
  return `${cookieName}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

export function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export function sameOrigin(req) {
  return req.headers.origin === `https://${req.headers.host}`;
}

function registerAttempt(req) {
  const now = Date.now();
  const address = req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress || 'unknown';
  for (const [ip, limit] of attempts) {
    if (limit.expires <= now) attempts.delete(ip);
  }
  const limit = attempts.get(address) ?? { count: 0, expires: now + attemptWindowMs };
  if (limit.count >= 10) return null;
  limit.count += 1;
  attempts.set(address, limit);
  return address;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return json(res, 405, { error: 'Método indisponível.' });
  }
  if (req.method !== 'GET' && !sameOrigin(req)) {
    return json(res, 403, { error: 'Origem inválida.' });
  }
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    res.statusCode = 204;
    return res.end();
  }
  try {
    const credentials = authConfig();
    if (req.method === 'GET') {
      const session = currentProfile(req.headers.cookie);
      if (!session) return json(res, 401, { error: 'Faça login para continuar.' });
      return json(res, 200, { ...session, inventory: inventory() });
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return json(res, 415, { error: 'Formato inválido.' });
    }
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || username.length > 50 || typeof password !== 'string' || password.length > 128) {
      return json(res, 400, { error: 'Informe o usuário e a senha.' });
    }
    const address = registerAttempt(req);
    if (!address) {
      res.setHeader('Retry-After', '600');
      return json(res, 429, { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
    }
    const expected = await scryptAsync(password, credentials.salt, credentials.passwordHash.length);
    const profileId = username.trim().toLowerCase();
    if (!timingSafeEqual(credentials.passwordHash, expected) || !idExists(profileId)) {
      return json(res, 401, { error: 'Usuário ou senha inválidos.' });
    }
    const data = inventory();
    attempts.delete(address);
    const expiration = Math.floor(Date.now() / 1000) + durationSeconds;
    const payload = `${profileId}.${expiration}`;
    res.setHeader('Set-Cookie', sessionCookie(`${payload}.${sign(payload).toString('base64url')}`, durationSeconds));
    return json(res, 200, { profileId, expiresAt: expiration * 1000, inventory: data });
  } catch {
    return json(res, 503, { error: 'Login temporariamente indisponível. Tente novamente mais tarde.' });
  }
}
