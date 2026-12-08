import { createHmac } from 'node:crypto';
import Giro from '../model.js';
import { currentProfile, inventory, json, sameOrigin } from './session.mjs';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Método indisponível.' });
  }
  if (!sameOrigin(req)) return json(res, 403, { error: 'Origem inválida.' });
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    return json(res, 415, { error: 'Formato inválido.' });
  }
  try {
    if (!currentProfile(req.headers.cookie)) return json(res, 401, { error: 'Entre novamente para buscar pela placa.' });
    const input = req.body?.plate;
    const plate = typeof input === 'string' && input.length <= 20 ? Giro.fullPlate(input) : '';
    if (!plate) return json(res, 400, { error: 'Informe uma placa completa.' });
    const { key, date, ids } = JSON.parse(process.env.GIRO_PLATE_LOOKUP || '{}');
    const stock = inventory();
    if (!stock || stock.date !== date || !/^[a-f0-9]{64}$/.test(key ?? '') || !ids) {
      return json(res, 503, { error: 'Busca pela placa indisponível. Tente pelo final da placa.' });
    }
    const hash = createHmac('sha256', Buffer.from(key, 'hex')).update(plate).digest('hex').slice(0, 16);
    const id = Object.hasOwn(ids, hash) ? `vw-report-${ids[hash]}` : '';
    return json(res, 200, { vehicleId: stock.vehicles.some((vehicle) => vehicle.id === id) ? id : null });
  } catch {
    return json(res, 503, { error: 'Busca pela placa indisponível. Tente pelo final da placa.' });
  }
}
