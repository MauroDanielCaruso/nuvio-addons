'use strict';

// Construye todos los addons de addons/<nombre>/build.js en dist/<nombre>/
// y una página índice con la URL de instalación de cada uno.
// Uso: node scripts/build.js [--base-url https://usuario.github.io/repo]

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const argBase = process.argv.indexOf('--base-url');
const BASE_URL = (argBase > 0 ? process.argv[argBase + 1] : process.env.BASE_URL || '').replace(/\/$/, '');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(path.join(DIST, '.nojekyll'), ''); // que Pages sirva los archivos tal cual

  const built = [];
  const addonsDir = path.join(ROOT, 'addons');
  for (const name of fs.readdirSync(addonsDir).sort()) {
    const entry = path.join(addonsDir, name, 'build.js');
    if (!fs.existsSync(entry)) continue;
    const outDir = path.join(DIST, name);
    let files = 0;
    const write = (rel, data) => {
      const file = path.join(outDir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.isBuffer(data) ? data : JSON.stringify(data));
      files++;
    };
    const info = await require(entry).build({ write, baseUrl: `${BASE_URL}/${name}` });
    console.log(`[${name}] ${info.summary} (${files} archivos)`);
    built.push({ dir: name, ...info });
  }

  const rows = built.map((a) => {
    const url = `${BASE_URL}/${a.dir}/manifest.json`;
    return `<li><strong>${esc(a.name)}</strong> — ${esc(a.summary)}<br><code>${esc(url)}</code></li>`;
  }).join('\n');
  fs.writeFileSync(path.join(DIST, 'index.html'), `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Addons para Nuvio</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem}code{word-break:break-all}li{margin:1rem 0}</style>
</head><body><h1>Addons para Nuvio</h1>
<p>Copiá la URL del addon y agregala en Nuvio, en la sección de addons.</p>
<ul>${rows}</ul>
<p><small>Actualizado: ${new Date().toISOString()}</small></p>
</body></html>
`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
