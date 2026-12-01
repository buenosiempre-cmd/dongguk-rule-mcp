'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const DEFINITIONS = [
  { file: 'favicon.ico', mimeType: 'image/x-icon', sizes: ['16x16', '32x32', '48x48'] },
  { file: 'icon-192.png', mimeType: 'image/png', sizes: ['192x192'] },
  { file: 'icon.png', mimeType: 'image/png', sizes: ['512x512'] },
];

function publicBaseUrl(value) {
  if (value === undefined || value === '') return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    return url.origin;
  } catch { throw new Error('DONGGUK_MCP_PUBLIC_BASE_URL must be an HTTP(S) origin without credentials, path, query or fragment.'); }
}

function requestIconBase(req, configuredBase) {
  if (configuredBase) return configuredBase;
  const host = req.headers.host;
  if (typeof host !== 'string' || !host || /[\s\\/@?#]/.test(host)) return null;
  try {
    const url = new URL(`http://${host}`);
    // Public HTTP runs behind a TLS reverse proxy. Do not trust forwarded headers.
    const local = url.hostname === 'localhost' || url.hostname === '[::1]' || (net.isIPv4(url.hostname) && url.hostname.startsWith('127.'));
    url.protocol = req.socket.encrypted || !local ? 'https:' : 'http:';
    return url.origin;
  } catch { return null; }
}

function serverIcons(base) {
  return base ? DEFINITIONS.map(({ file, ...metadata }) => ({ src: `${base}/${file}`, ...metadata })) : undefined;
}

function loadIconAssets() {
  return new Map(DEFINITIONS.map(({ file, mimeType }) => [
    `/${file}`, { mimeType, body: fs.readFileSync(path.join(__dirname, '../assets/icons', file)) },
  ]));
}

module.exports = { publicBaseUrl, requestIconBase, serverIcons, loadIconAssets };
