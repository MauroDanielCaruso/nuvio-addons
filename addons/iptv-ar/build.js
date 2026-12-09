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

async function build({ write, baseUrl }) {
  const res = await fetch(config.m3uUrl, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} al bajar ${config.m3uUrl}`);
  const channels = buildChannels(parseM3U(await res.text()), config);
  if (!channels.length) throw new Error('La lista no tiene canales: no se publica un addon vacío');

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
