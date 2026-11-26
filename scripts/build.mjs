// Builds the distributable outputs from prototype/index.html:
//   dist/web/typist.html        page body for hosts that supply their own document wrapper
//   dist/obsidian/typist/       the Obsidian plugin folder (manifest, main.js, styles.css, typist.html)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'prototype', 'index.html'), 'utf8');

// Web copy: head contents and body contents only.
const head = src.match(/<head>([\s\S]*?)<\/head>/)[1]
  .replace(/\s*<meta charset="utf-8">\s*/, '\n')
  .replace(/\s*<meta name="viewport"[^>]*>\s*/, '\n')
  .replace('<title>Typist prototype</title>', '<title>Typist</title>');
const body = src.match(/<body>([\s\S]*?)<\/body>/)[1];
fs.mkdirSync(path.join(root, 'dist', 'web'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'web', 'typist.html'), `${head.trim()}\n${body.trim()}\n`);

// Obsidian plugin folder.
const out = path.join(root, 'dist', 'obsidian', 'typist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of ['manifest.json', 'main.js', 'styles.css']) {
  fs.copyFileSync(path.join(root, 'plugin', f), path.join(out, f));
}
fs.writeFileSync(path.join(out, 'typist.html'), src);

console.log('Built dist/web/typist.html and dist/obsidian/typist/');
