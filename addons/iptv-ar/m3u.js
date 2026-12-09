'use strict';

// Parser de listas M3U y agrupado de entradas en canales.

const ATTR_RE = /([A-Za-z0-9_-]+)="([^"]*)"/g;

function parseExtinf(line) {
  const body = line.slice('#EXTINF:'.length);
  const attrs = {};
  for (const m of body.matchAll(ATTR_RE)) attrs[m[1].toLowerCase()] = m[2];
  // Los atributos pueden tener comas (p. ej. user-agent): se quitan antes de buscar el nombre.
  const stripped = body.replace(ATTR_RE, '');
  const comma = stripped.indexOf(',');
  return { attrs, name: comma >= 0 ? stripped.slice(comma + 1).trim() : '' };
}

function parseM3U(text) {
  const entries = [];
  let pending = null;
  let vlcopts = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      pending = parseExtinf(line);
      vlcopts = {};
    } else if (line.startsWith('#EXTVLCOPT:')) {
      const [k, ...v] = line.slice('#EXTVLCOPT:'.length).split('=');
      vlcopts[k.trim().toLowerCase()] = v.join('=').trim();
    } else if (!line.startsWith('#') && pending) {
      const headers = {};
      const ua = pending.attrs['user-agent'] || pending.attrs['http-user-agent'] || vlcopts['http-user-agent'];
      const ref = pending.attrs['http-referrer'] || pending.attrs.referrer || vlcopts['http-referrer'];
      if (ua) headers['User-Agent'] = ua;
      if (ref) headers.Referer = ref;
      entries.push({ ...pending, url: line, headers });
      pending = null;
    }
  }
  return entries;
}

const QUALITY_RE = /\((\d{3,4}p|SD|HD|FHD|4K)\)/i;

function cleanName(name) {
  return name.replace(/\s*\[[^\]]*\]/g, '').replace(new RegExp('\\s*' + QUALITY_RE.source, 'gi'), '').trim();
}

function tags(name) {
  const out = [];
  const q = name.match(QUALITY_RE);
  if (q) out.push(q[1]);
  for (const m of name.matchAll(/\[([^\]]+)\]/g)) out.push(m[1]);
  return out;
}

// Solo [a-z0-9.-]: los ids terminan siendo nombres de archivo y rutas de URL.
function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
}

function buildChannels(entries, { idPrefix, fallbackGroup }) {
  const byKey = new Map();
  for (const e of entries) {
    const display = cleanName(e.name) || e.attrs['tvg-name'] || 'Canal';
    const tvgId = (e.attrs['tvg-id'] || '').replace(/@.*$/, '');
    const key = slug(tvgId || display);
    if (!key) continue;
    let ch = byKey.get(key);
    if (!ch) {
      ch = { id: idPrefix + key, name: display, tvgId: tvgId || null, logo: null, groups: [], sources: [] };
      byKey.set(key, ch);
    }
    if (!ch.logo && e.attrs['tvg-logo']) ch.logo = e.attrs['tvg-logo'];
    for (const g of (e.attrs['group-title'] || '').split(';')) {
      const group = g.trim();
      if (group && !ch.groups.includes(group)) ch.groups.push(group);
    }
    if (!ch.sources.some((s) => s.url === e.url)) {
      ch.sources.push({ url: e.url, tags: tags(e.name), headers: e.headers });
    }
  }
  const channels = [...byKey.values()];
  for (const ch of channels) if (!ch.groups.length) ch.groups.push(fallbackGroup);
  return channels;
}

module.exports = { parseM3U, buildChannels, slug };
