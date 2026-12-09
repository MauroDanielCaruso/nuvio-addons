'use strict';

// Genera el addon IPTV como archivos JSON estáticos con las rutas del protocolo Stremio:
//   manifest.json
//   catalog/channel/<catalogId>.json
//   catalog/channel/<catalogId>/genre=<Grupo>.json
//   meta/channel/<id>.json
//   stream/channel/<id>.json
//   tiles/<id>.png   (tarjeta 16:9 con el logo chico y centrado)

const crypto = require('crypto');
const { parseM3U, buildChannels } = require('./m3u');
const { renderTiles } = require('./tiles');
const config = require('./config.json');

function preview(ch) {
  return {
    id: ch.id,
    type: 'channel',
    name: ch.name,
    poster: ch.tile,
    logo: ch.logo || undefined,
    // landscape es la tarjeta más baja que dibuja Nuvio (189×106 dp en NuvioTV).
    posterShape: 'landscape',
    genres: ch.groups,
    description: `${ch.sources.length} ${ch.sources.length === 1 ? 'fuente' : 'fuentes'} · En vivo`,
  };
}

function streams(ch) {
  return ch.sources.map((s, i) => {
    const stream = {
      url: s.url,
      name: 'EN VIVO',
      title: [`${ch.name} · fuente ${i + 1}`, s.tags.join(' · ')].filter(Boolean).join('\n'),
      behaviorHints: { notWebReady: true, bingeGroup: `${config.idPrefix}${i}` },
    };
    if (Object.keys(s.headers).length) stream.behaviorHints.proxyHeaders = { request: s.headers };
    return stream;
  });
}

function manifest(genres) {
  return {
    id: config.id,
    version: config.version,
    name: config.name,
    description: config.description,
    logo: config.logo,
    types: ['channel'],
    idPrefixes: [config.idPrefix],
    resources: ['catalog', 'meta', 'stream'],
    catalogs: [{
      type: 'channel',
      id: config.catalogId,
      name: config.name,
      // Sin "search": en un sitio estático no hay archivo para cada texto posible.
      extra: [{ name: 'genre', options: genres, isRequired: false }],
      genres,
    }],
    behaviorHints: { configurable: false },
  };
}

// Logo para los canales que no traen tvg-logo: primero logoOverrides (por id del canal o
// por nombre), después la base de iptv-org buscando por tvg-id.
async function fillMissingLogos(channels) {
  const overrides = config.logoOverrides || {};
  for (const ch of channels) {
    const manual = overrides[ch.id] || overrides[ch.name];
    if (manual) ch.logo = manual;
  }
  const missing = channels.filter((c) => !c.logo && c.tvgId);
  if (!missing.length || !config.logosUrl) return;
  let logos;
  try {
    const res = await fetch(config.logosUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    logos = await res.json();
  } catch (err) {
    console.warn(`[iptv-ar] no se pudo bajar ${config.logosUrl} (${err.message}): sigo sin esos logos`);
    return;
  }
  const byChannel = new Map();
  for (const l of logos) {
    if (!l.channel || !l.url) continue;
    const key = l.channel.toLowerCase();
    if (!byChannel.has(key)) byChannel.set(key, []);
    byChannel.get(key).push(l);
  }
  // Preferido: el logo general del canal (sin feed), en uso, y el más ancho.
  const score = (l) => (l.feed ? 0 : 4) + (l.in_use ? 2 : 0) + (l.width || 0) / 1e5;
  for (const ch of missing) {
    const found = byChannel.get(ch.tvgId.toLowerCase());
    if (found) ch.logo = found.sort((a, b) => score(b) - score(a))[0].url;
  }
}

async function build({ write, baseUrl }) {
  const res = await fetch(config.m3uUrl, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} al bajar ${config.m3uUrl}`);
  const channels = buildChannels(parseM3U(await res.text()), config);
  if (!channels.length) throw new Error('La lista no tiene canales: no se publica un addon vacío');
  await fillMissingLogos(channels);

  const genres = [...new Set(channels.flatMap((c) => c.groups))]
    .sort((a, b) => (a === config.fallbackGroup) - (b === config.fallbackGroup) || a.localeCompare(b));
  const cat = `catalog/channel/${config.catalogId}`;

  // ?v= es un hash de la imagen: cambia solo si cambia el logo, así Nuvio no la vuelve a bajar en cada build.
  await renderTiles(channels, (ch, png) => {
    write(`tiles/${ch.id}.png`, png);
    const v = crypto.createHash('sha1').update(png).digest('hex').slice(0, 10);
    ch.tile = `${baseUrl}/tiles/${ch.id}.png?v=${v}`;
  });

  write('manifest.json', manifest(genres));
  write(`${cat}.json`, { metas: channels.map(preview) });
  for (const g of genres) {
    write(`${cat}/genre=${g}.json`, { metas: channels.filter((c) => c.groups.includes(g)).map(preview) });
  }
  for (const ch of channels) {
    write(`meta/channel/${ch.id}.json`, { meta: preview(ch) });
    write(`stream/channel/${ch.id}.json`, { streams: streams(ch) });
  }
  return { name: config.name, summary: `${channels.length} canales, ${genres.length} grupos` };
}

module.exports = { build };
