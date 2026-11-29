// Builds every output from src/:
//   dist/obsidian/typist/   the Obsidian plugin (main.js, manifest.json, styles.css)
//   dist/web/index.html     standalone page, open directly in a browser
//   dist/web/typist.html    the same page without the document wrapper, for hosts that add their own
//   dist/web/surface.js     the surface alone, used by the pane test
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (...p) => path.join(root, 'dist', ...p);
const common = {
  bundle: true,
  target: 'es2022',
  loader: { '.css': 'text', '.html': 'text' },
  legalComments: 'none',
  logLevel: 'warning',
};

// Obsidian plugin.
fs.rmSync(out('obsidian'), { recursive: true, force: true });
await esbuild.build({
  ...common,
  entryPoints: [path.join(root, 'src', 'main.ts')],
  outfile: out('obsidian', 'typist', 'main.js'),
  format: 'cjs',
  platform: 'browser',
  external: ['obsidian', 'electron'],
});
for (const f of ['manifest.json', 'styles.css']) {
  fs.copyFileSync(path.join(root, f), out('obsidian', 'typist', f));
}

// Standalone page.
const bundle = async (entry, extra = {}) => (await esbuild.build({
  ...common, entryPoints: [path.join(root, 'src', entry)], format: 'iife', write: false, ...extra,
})).outputFiles[0].text;
const app = (await bundle('web.js')).replace(/<\/script/gi, '<\\/script');
const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Typist</title>`;
const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Courier+Prime&display=swap" rel="stylesheet">
<style>html, body { margin: 0; height: 100%; overflow: hidden; background: #3f3831; } #typist { height: 100%; }</style>`;
const body = `<div id="typist"></div>\n<script>\n${app}</script>`;
fs.mkdirSync(out('web'), { recursive: true });
fs.writeFileSync(out('web', 'index.html'),
  `<!doctype html>\n<html lang="en">\n<head>\n${head}\n${fonts}\n</head>\n<body>\n${body}\n</body>\n</html>\n`);
fs.writeFileSync(out('web', 'typist.html'), `<title>Typist</title>\n${fonts}\n${body}\n`);
fs.writeFileSync(out('web', 'surface.js'), await bundle('surface/surface.js', { globalName: 'TypistSurface' }));

console.log('Built dist/obsidian/typist/ and dist/web/');
