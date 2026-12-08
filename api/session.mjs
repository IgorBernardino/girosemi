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
const roadmap = [
  ['Precificação e FIPE', 'Validar com a loja', 'amber', 'A avaliação de troca pode consultar a FipeAPI e registrar o código, o mês e a origem da referência.', 'Compare o teto de compra, os custos e a margem calculada com avaliações já aprovadas pela Comeri.'],
  ['Equipe e dados entre computadores', 'Prioridade para a operação', 'violet', 'O piloto tem perfis de administrador, gerente e vendedor. Os registros comerciais ficam no navegador.', 'Compartilhe os dados entre dispositivos com permissões no servidor e histórico de alterações.'],
  ['IA para responder objeções', 'Teste com dados fictícios', 'violet', 'Os três perfis de vendedor podem gerar uma sugestão com o Gemini na aba WhatsApp e revisar o texto.', 'Compare as sugestões com as respostas padrão antes de usar IA com conversas de clientes.'],
  ['Estoque e CRM', 'Integração futura', 'neutral', 'O estoque publicado foi carregado de um relatório da COMERI VW. Confirme a disponibilidade com a loja.', 'Valide as possibilidades de integração com DealerNet e Syonet para evitar digitação duplicada.'],
  ['Resultados e gestão de margem', 'Evolução gerencial', 'neutral', 'O painel já registra valor vendido, conversão e responsável pelas novas propostas.', 'Valide o cálculo da margem final a partir dos custos reais.'],
  ['Assinatura para outras lojas', 'Após o piloto interno', 'neutral', 'O produto comercial precisa de cadastro de concessionárias, isolamento dos dados por loja e gestão de planos.', 'Use os resultados do piloto da Comeri para definir a oferta e a cobrança.'],
];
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

export function inventory() {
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

function sessionData(session, stock) {
  return session.profileId === 'igor' ? { ...session, inventory: stock, roadmap } : { ...session, inventory: stock };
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
      return json(res, 200, sessionData(session, inventory()));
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
    return json(res, 200, sessionData({ profileId, expiresAt: expiration * 1000 }, data));
  } catch {
    return json(res, 503, { error: 'Login temporariamente indisponível. Tente novamente mais tarde.' });
  }
}
