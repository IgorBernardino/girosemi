import { gunzipSync } from 'node:zlib';
import { currentProfile, inventory, json } from './session.mjs';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Método indisponível.' });
  }
  try {
    if (!currentProfile(req.headers.cookie)) return json(res, 401, { error: 'Entre novamente para consultar a ficha.' });
    const id = new URL(req.url, 'https://giro.local').searchParams.get('id');
    if (!/^vw-report-[a-f0-9]{16}$/.test(id ?? '')) return json(res, 400, { error: 'Veículo inválido.' });
    const stock = inventory();
    if (!stock?.vehicles.some((vehicle) => vehicle.id === id)) return json(res, 404, { error: 'Veículo fora do estoque.' });
    const encoded = process.env.GIRO_VINS_GZIP;
    if (!encoded) return json(res, 200, { vin: null });
    const index = JSON.parse(gunzipSync(Buffer.from(encoded, 'base64'), { maxOutputLength: 32 * 1024 }));
    const vin = index.date === stock.date ? index.chassis?.[id.slice('vw-report-'.length)] : null;
    return json(res, 200, { vin: /^[A-HJ-NPR-Z0-9]{17}$/.test(vin ?? '') ? vin : null });
  } catch {
    return json(res, 503, { error: 'Não foi possível consultar o chassi.' });
  }
}
