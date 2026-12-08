import { createHmac } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { get } from '@vercel/blob';
import Giro from '../model.js';
import { currentProfile, json, sameOrigin } from './session.mjs';

let cachedIndex;
const partialResultLimit = 12;

function loadIndex(pathname) {
  if (cachedIndex?.pathname === pathname && cachedIndex.expires > Date.now()) return cachedIndex.promise;
  const load = async () => {
    const blob = await get(pathname, {
      access: 'private', token: process.env.BLOB_READ_WRITE_TOKEN, abortSignal: AbortSignal.timeout(9000),
    });
    if (blob?.statusCode !== 200) throw new Error('Índice indisponível');
    const bytes = Buffer.from(await new Response(blob.stream).arrayBuffer());
    const data = JSON.parse(gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }));
    if (!data.index || !/^\d{4}-\d{2}-\d{2}$/.test(data.lastDate ?? '')) throw new Error('Índice inválido');
    return data;
  };
  const promise = load().catch((error) => {
    if (cachedIndex?.promise === promise) cachedIndex = undefined;
    throw error;
  });
  cachedIndex = { pathname, expires: Date.now() + 5 * 60 * 1000, promise };
  return promise;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Método indisponível.' });
  }
  if (!sameOrigin(req)) return json(res, 403, { error: 'Origem inválida.' });
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return json(res, 415, { error: 'Formato inválido.' });
  try {
    if (!currentProfile(req.headers.cookie)) return json(res, 401, { error: 'Entre novamente para consultar avaliações.' });
    const value = req.body?.plate;
    const input = typeof value === 'string' && value.length <= 20 ? value : '';
    const plate = Giro.fullPlate(input);
    const suffix = plate ? '' : Giro.plateSuffix(input);
    if (!plate && !suffix) return json(res, 400, { error: 'Informe a placa completa ou os quatro caracteres finais.' });
    const { key, pathname } = JSON.parse(process.env.GIRO_AAV_LOOKUP || '{}');
    if (!/^[a-f0-9]{64}$/.test(key ?? '') || !/^avaliacoes-[\w-]+\.json\.gz$/.test(pathname ?? '')) {
      throw new Error('Consulta indisponível');
    }
    const lookupValue = plate || `suffix:${suffix}`;
    const digest = createHmac('sha256', Buffer.from(key, 'hex')).update(lookupValue).digest('hex').slice(0, 24);
    const { index, tails, lastDate } = await loadIndex(pathname);
    if (plate) return json(res, 200, { results: index[digest] ?? [], lastDate });
    if (!tails) throw new Error('Índice de finais indisponível');
    const matches = (tails[digest] ?? []).map((plateKey) => index[plateKey][0]);
    matches.sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));
    return json(res, 200, { results: matches.slice(0, partialResultLimit), lastDate, vehicleCount: matches.length });
  } catch {
    return json(res, 503, { error: 'O histórico do Auto Avaliar está indisponível. Você pode preencher a troca manualmente.' });
  }
}
