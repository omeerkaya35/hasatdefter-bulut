/*
 * HasatDefter derleme adımı (npm run build).
 *
 * Uygulama hiçbir CDN'e bağlı değildir. Bu betik:
 *  0. src/ altındaki ekran betiklerini app.js, src/ledger/ altındaki hesapları ledger.js dosyasında birleştirir,
 *  1. index.html ve app.js içinde kullanılan Tailwind sınıflarını vendor/tailwind.css dosyasına derler,
 *  2. Chart.js, supabase-js ve yazı tiplerini vendor/ altına kopyalar,
 *  3. yalnızca kullanılan Lucide simgelerini vendor/icons.js dosyasına yazar,
 *  4. satır içi betiklerin SHA-256 özetlerini firebase.json içindeki güvenlik politikasına işler.
 * Üretilen dosyalar depoda tutulur; GitHub Actions yayından önce betiği yeniden çalıştırır.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { contentSecurityPolicy } from './csp.mjs';
import pageTools from './page.cjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const modules = path.join(root, 'node_modules');
const vendor = path.join(root, 'vendor');
const write = (name, content) => fs.writeFileSync(path.join(vendor, name), content);
fs.mkdirSync(path.join(vendor, 'fonts'), { recursive: true });

// 0. Ekran betikleri: src/*.js → app.js (elle düzenlenmez)
fs.writeFileSync(path.join(root, 'app.js'), pageTools.readSource(root));
fs.writeFileSync(path.join(root, 'ledger.js'), pageTools.readLedger(root));

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const page = pageTools.readPage(root);

// 1. Tailwind
const input = path.join(vendor, '.input.css');
fs.writeFileSync(input, '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n');
try {
  execFileSync(process.execPath, [
    path.join(modules, 'tailwindcss/lib/cli.js'),
    '-c', path.join(root, 'tailwind.config.cjs'), '-i', input, '-o', path.join(vendor, 'tailwind.css'), '--minify'
  ], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
} finally {
  fs.rmSync(input, { force: true });
}

// 2. Kütüphaneler ve yazı tipleri
const stripMap = source => source.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '\n');
write('chart.umd.js', stripMap(fs.readFileSync(path.join(modules, 'chart.js/dist/chart.umd.js'), 'utf8')));
write('supabase.js', stripMap(fs.readFileSync(path.join(modules, '@supabase/supabase-js/dist/umd/supabase.js'), 'utf8')));

const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const fonts = [
  ['Inter', '100 900', '@fontsource-variable/inter/files/inter-%-wght-normal.woff2'],
  ['Fraunces', '100 900', '@fontsource-variable/fraunces/files/fraunces-%-opsz-normal.woff2'],
  ['DM Mono', '400', '@fontsource/dm-mono/files/dm-mono-%-400-normal.woff2']
];
let fontCss = '/* npm run build ile üretilir. */\n';
for (const [family, weight, pattern] of fonts) {
  for (const [subset, range] of [['latin-ext', LATIN_EXT], ['latin', LATIN]]) {
    const source = pattern.replace('%', subset);
    const file = path.basename(source);
    fs.copyFileSync(path.join(modules, source), path.join(vendor, 'fonts', file));
    fontCss += `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url(./fonts/${file}) format('woff2');unicode-range:${range}}\n`;
  }
}
write('fonts.css', fontCss);

// 3. Simgeler
const { icons } = require(path.join(modules, 'lucide/dist/cjs/lucide.js'));
const names = [...new Set([...page.matchAll(/data-lucide="([a-z0-9-]+)"/g)].map(match => match[1]))].sort();
const nodes = {};
for (const name of names) {
  const key = name.replace(/(^|-)([a-z0-9])/g, (_, __, letter) => letter.toUpperCase());
  if (!icons[key]) throw new Error(`Lucide simgesi bulunamadı: ${name}`);
  // Lucide 0.460 bir simgeyi ['svg', nitelikler, çocuklar] olarak verir.
  nodes[name] = icons[key][2].map(([tag, attributes]) => [tag, attributes]);
}
write('icons.js', `/* Lucide 0.460.0 (ISC) simgelerinden seçki; npm run build ile üretilir. */
(function (root) {
  'use strict';
  var ICONS = ${JSON.stringify(nodes)};
  var NS = 'http://www.w3.org/2000/svg';
  function createIcons() {
    root.document.querySelectorAll('i[data-lucide]').forEach(function (holder) {
      var children = ICONS[holder.getAttribute('data-lucide')];
      if (!children) return;
      var svg = root.document.createElementNS(NS, 'svg');
      var base = { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
      Object.keys(base).forEach(function (key) { svg.setAttribute(key, base[key]); });
      svg.setAttribute('class', holder.className);
      children.forEach(function (child) {
        var node = root.document.createElementNS(NS, child[0]);
        Object.keys(child[1]).forEach(function (key) { node.setAttribute(key, child[1][key]); });
        svg.appendChild(node);
      });
      holder.replaceWith(svg);
    });
  }
  root.lucide = { createIcons: createIcons };
})(window);
`);

// 4. İçerik güvenlik politikası
const firebasePath = path.join(root, 'firebase.json');
const firebase = JSON.parse(fs.readFileSync(firebasePath, 'utf8'));
const header = firebase.hosting.headers.flatMap(entry => entry.headers).find(entry => entry.key === 'Content-Security-Policy');
if (!header) throw new Error('firebase.json içinde Content-Security-Policy başlığı yok.');
const policy = contentSecurityPolicy(html);
if (header.value !== policy) {
  const source = fs.readFileSync(firebasePath, 'utf8');
  fs.writeFileSync(firebasePath, source.replace(JSON.stringify(header.value), () => JSON.stringify(policy)));
}

console.log(`Derleme tamam: app.js ${pageTools.sourceFiles(root).length} parça, ledger.js ${pageTools.ledgerFiles(root).length} parça, ${names.length} simge, ${fonts.length} yazı tipi, tailwind.css ${fs.statSync(path.join(vendor, 'tailwind.css')).size} bayt.`);
