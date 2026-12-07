
'use strict';

const { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const output = path.join(__dirname, 'dist');
if (process.env.VERCEL_ENV === 'production' && (!process.env.GIRO_AUTH || !process.env.GIRO_ESTOQUE_GZIP)) {
  throw new Error('Configure a autenticação e o estoque antes de publicar o Giro.');
}
mkdirSync(output, { recursive: true });
rmSync(path.join(output, 'inventory.js'), { force: true });
for (const file of ['styles.css', 'model.js', 'profiles.js', 'ai-scenarios.js', 'inventory-demo.js', 'proposal-pdf.js', 'app.js', 'logo-grupo-comeri.png']) {
  copyFileSync(path.join(__dirname, file), path.join(output, file));
}
copyFileSync(require.resolve('jspdf/dist/jspdf.umd.min.js'), path.join(output, 'jspdf.umd.min.js'));

cpSync(path.join(__dirname, 'illustrative'), path.join(output, 'illustrative'), { recursive: true });

const index = readFileSync(path.join(__dirname, 'index.html'), 'utf8');
writeFileSync(path.join(output, 'index.html'), index
  .replace('<html lang="pt-BR">', '<html lang="pt-BR" data-server-login>')
  .replace('https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js', 'jspdf.umd.min.js'), 'utf8');
