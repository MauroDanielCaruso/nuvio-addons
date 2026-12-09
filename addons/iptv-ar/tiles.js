'use strict';

// Genera la tarjeta de cada canal: el logo chico y centrado sobre un fondo oscuro, en 16:9.
// Nuvio recorta la imagen para llenar la tarjeta; con el logo ya encuadrado, se ve como un ícono.

const sharp = require('sharp');

const W = 480;
const H = 270;
const LOGO_W = Math.round(W * 0.5);
const LOGO_H = Math.round(H * 0.5);
const BG = { r: 28, g: 28, b: 32, alpha: 1 };
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wikimedia y otros responden 429/503 si se les pide mucho junto: se reintenta con espera.
async function fetchLogo(url, attempts = 4) {
  for (let i = 1; ; i++) {
    try {
      return await fetchOnce(url);
    } catch (err) {
      if (i >= attempts || !/HTTP (429|5\d\d)|abort/i.test(err.message)) throw err;
      await sleep(1500 * i);
    }
  }
}

async function fetchOnce(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

// Logo: se escala para entrar en la caja central sin deformarse ni recortarse.
async function logoLayer(buf) {
  return sharp(buf, { density: 300 })
    .resize(LOGO_W, LOGO_H, { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();
}

// Sin logo (o si no se pudo bajar): el nombre del canal en texto.
function nameLayer(name) {
  const size = name.length > 16 ? 34 : name.length > 10 ? 42 : 52;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <text x="50%" y="50%" fill="#ececf1" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700"
    font-size="${size}" text-anchor="middle" dominant-baseline="central">${esc(name)}</text>
</svg>`);
}

async function renderTile(ch) {
  let layer = null;
  if (ch.logo) {
    try {
      layer = await logoLayer(await fetchLogo(ch.logo));
    } catch (err) {
      console.warn(`[iptv-ar] logo de "${ch.name}" no disponible (${err.message}): uso el nombre`);
    }
  }
  return sharp({ create: { width: W, height: H, channels: 4, background: BG } })
    .composite([{ input: layer || nameLayer(ch.name), gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// Concurrencia limitada para no saturar los servidores de los logos.
async function renderTiles(channels, onTile, concurrency = 4) {
  let next = 0;
  const worker = async () => {
    while (next < channels.length) {
      const ch = channels[next++];
      onTile(ch, await renderTile(ch));
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

module.exports = { renderTiles };
