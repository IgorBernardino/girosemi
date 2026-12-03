
'use strict';

const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const path = require('node:path');

const output = path.join(__dirname, 'dist');
const stockFile = path.join(output, 'inventory.js');
const stock = process.env.GIRO_ESTOQUE_GZIP;

function readPrivateInventory(value) {
  if (process.env.VERCEL_ENV !== 'preview') {
    throw new Error('O estoque da loja só pode ser gerado para uma prévia privada.');
  }
  const inventory = JSON.parse(gunzipSync(Buffer.from(value, 'base64'), { maxOutputLength: 1024 * 1024 }));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inventory?.date) ||
      !Array.isArray(inventory.stores) || !inventory.stores.length ||
      !Array.isArray(inventory.vehicles) || !inventory.vehicles.length ||
      inventory.vehicles.some((vehicle) => !vehicle.id || !inventory.stores.includes(vehicle.store))) {
    throw new Error('O estoque da loja tem um formato inválido.');
  }
  return inventory;
}

const inventory = stock ? readPrivateInventory(stock) : null;
mkdirSync(output, { recursive: true });
for (const file of ['index.html', 'styles.css', 'model.js', 'app.js']) {
  copyFileSync(path.join(__dirname, file), path.join(output, file));
}

if (inventory) {
  writeFileSync(stockFile, 'globalThis.GiroComeriInventory = ' + JSON.stringify(inventory) + ';\n', 'utf8');
} else {
  copyFileSync(path.join(__dirname, 'inventory-demo.js'), stockFile);
}
