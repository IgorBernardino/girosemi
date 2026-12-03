
'use strict';

const { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const path = require('node:path');

const output = path.join(__dirname, 'dist');
const destination = path.join(output, 'inventory.js');

function readInventory(value) {
  if (!['preview', 'production'].includes(process.env.VERCEL_ENV)) {
    throw new Error('O estoque da loja deve ser gerado em um ambiente do Vercel.');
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

const stock = process.env.GIRO_ESTOQUE_GZIP;
const inventory = stock ? readInventory(stock) : null;

mkdirSync(output, { recursive: true });
for (const file of ['styles.css', 'model.js', 'proposal-pdf.js', 'app.js', 'logo-grupo-comeri.png']) {
  copyFileSync(path.join(__dirname, file), path.join(output, file));
}
copyFileSync(require.resolve('jspdf/dist/jspdf.umd.min.js'), path.join(output, 'jspdf.umd.min.js'));

cpSync(path.join(__dirname, 'illustrative'), path.join(output, 'illustrative'), { recursive: true });

const index = readFileSync(path.join(__dirname, 'index.html'), 'utf8');
writeFileSync(path.join(output, 'index.html'), index
  .replace('src="inventory-demo.js"', 'src="inventory.js"')
  .replace('https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js', 'jspdf.umd.min.js'), 'utf8');

if (inventory) {
  writeFileSync(destination, 'globalThis.GiroComeriInventory = ' + JSON.stringify(inventory) + ';\n', 'utf8');
} else {
  copyFileSync(path.join(__dirname, 'inventory-demo.js'), destination);
}
