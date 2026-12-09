'use strict';

// Genera la tarjeta de cada canal: el logo chico y centrado sobre un fondo oscuro, en 16:9.
// Nuvio recorta la imagen para llenar la tarjeta; con el logo ya encuadrado, se ve como un ícono.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

// Caché de logos entre builds (el workflow la guarda con actions/cache).
const CACHE_DIR = path.resolve(__dirname, '../../.cache/logos');
const CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

const W = 480;
const H = 270;
const LOGO_W = Math.round(W * 0.5);
const LOGO_H = Math.round(H * 0.5);
const BG = { r: 28, g: 28, b: 32, alpha: 1 };
const BG_LIGHT = { r: 232, g: 232, b: 236, alpha: 1 }; // para logos oscuros
const DARK_LOGO_LUMA = 80; // intensidad media (0-255) por debajo de la cual el logo se considera oscuro
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
// Wikimedia pide un User-Agent que identifique al cliente y limita a los navegadores genéricos.
const BOT_UA = 'nuvio-addons-logo-fetcher/1.0 (static site build)';

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isWikimedia = (url) => /(^|\.)wikimedia\.org$|(^|\.)wikipedia\.org$/.test(new URL(url).hostname);

// Los pedidos a Wikimedia van de a uno y con pausa: en paralelo responde 429.
let wikimediaQueue = Promise.resolve();
function throttled(url, task) {
  if (!isWikimedia(url)) return task();
  const run = wikimediaQueue.then(task);
  wikimediaQueue = run.catch(() => {}).then(() => sleep(400));
  return run;
}

class HttpError extends Error {
  constructor(status, retryAfter) {
    super(`HTTP ${status}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

// 429/5xx/timeout: se reintenta respetando Retry-After si viene, si no con espera creciente.
async function fetchLogo(url, attempts = 5) {
  for (let i = 1; ; i++) {
    try {
      return await throttled(url, () => fetchOnce(url));
    } catch (err) {
      const retriable = err.name === 'AbortError' || (err.status && (err.status === 429 || err.status >= 500));
      if (i >= attempts || !retriable) throw err;
      const wait = err.retryAfter ? Math.min(err.retryAfter * 1000, 30000) : 2000 * 2 ** (i - 1);
      await sleep(wait);
    }
  }
}

async function fetchOnce(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const headers = { 'User-Agent': isWikimedia(url) ? BOT_UA : BROWSER_UA };
    const res = await fetch(url, { headers, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new HttpError(res.status, Number(res.headers.get('retry-after')) || 0);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

// Proxy de imágenes público, para cuando el servidor original nos limita o falla.
const viaProxy = (url) => `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=png`;

async function getLogo(url) {
  const file = path.join(CACHE_DIR, crypto.createHash('sha1').update(url).digest('hex'));
  let stale = null;
  try {
    const st = fs.statSync(file);
    stale = fs.readFileSync(file);
    if (Date.now() - st.mtimeMs < CACHE_MAX_AGE_MS) return stale;
  } catch { /* no está en caché */ }
  let buf;
  try {
    buf = await fetchLogo(url);
  } catch (err) {
    try {
      buf = await fetchLogo(viaProxy(url), 2);
    } catch {
      if (stale) return stale; // mejor un logo viejo que ninguno
      throw err;
    }
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(file, buf);
  return buf;
}

// Logo: se escala para entrar en la caja central sin deformarse ni recortarse.
async function logoLayer(buf) {
  return sharp(buf, { density: 300 })
    .resize(LOGO_W, LOGO_H, { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();
}

// Intensidad media de los píxeles visibles del logo, ponderada por su opacidad.
async function isDarkLogo(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const a = data[i + 3] / 255;
    if (a < 0.1) continue;
    // max(R,G,B): un rojo o azul saturado cuenta como claro; solo el negro o gris oscuro es oscuro.
    sum += Math.max(data[i], data[i + 1], data[i + 2]) * a;
    weight += a;
  }
  return weight > 0 && sum / weight < DARK_LOGO_LUMA;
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
      layer = await logoLayer(await getLogo(ch.logo));
    } catch (err) {
      console.warn(`[iptv-ar] logo de "${ch.name}" no disponible (${err.message}): uso el nombre`);
    }
  }
  const background = layer && (await isDarkLogo(layer)) ? BG_LIGHT : BG;
  return sharp({ create: { width: W, height: H, channels: 4, background } })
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
