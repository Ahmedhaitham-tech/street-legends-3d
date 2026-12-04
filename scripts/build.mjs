// Bundles the game into one self-contained HTML file (no network needed to play it).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const esbuild = process.env.ESBUILD || 'esbuild';
mkdirSync('dist', { recursive: true });
mkdirSync('docs', { recursive: true });
execFileSync(esbuild, [
  'src/main.tsx', '--bundle', '--minify', '--format=iife', '--target=es2020', '--jsx=automatic',
  '--loader:.woff=dataurl', '--define:process.env.NODE_ENV="production"', '--outdir=dist/.tmp',
], { stdio: 'inherit', env: process.env });
const js = readFileSync('dist/.tmp/main.js', 'utf8').replace(/<\/script/gi, '<\\/script');
const css = readFileSync('dist/.tmp/main.css', 'utf8');
const html = readFileSync('index.html', 'utf8')
  .replace('</head>', () => `<style>${css}</style></head>`)
  .replace('<script type="module" src="/src/main.tsx"></script>', () => `<script>${js}</script>`);
writeFileSync('dist/street-legends-3d.html', html);
// docs/index.html is what GitHub Pages serves (Settings > Pages > main > /docs).
copyFileSync('dist/street-legends-3d.html', 'docs/index.html');
// Offline support: manifest + icons + a service worker whose cache name changes with every build.
for (const f of readdirSync('public')) { copyFileSync('public/' + f, 'docs/' + f); copyFileSync('public/' + f, 'dist/' + f); }
const version = createHash('sha1').update(html).update(readFileSync('public/manifest.webmanifest')).digest('hex').slice(0, 10);
const sw = readFileSync('scripts/sw.template.js', 'utf8').replaceAll('__VERSION__', () => version);
writeFileSync('docs/sw.js', sw);
writeFileSync('dist/sw.js', sw);
console.log('offline cache version', version);
console.log('built dist/street-legends-3d.html', (html.length / 1024).toFixed(0) + ' KB');
