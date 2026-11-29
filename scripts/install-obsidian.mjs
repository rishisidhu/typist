// Copies the built plugin into a vault: npm run install:obsidian -- "/path/to/vault"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const vault = process.argv[2];
if (!vault) {
  console.error('Usage: npm run install:obsidian -- "/path/to/vault"');
  process.exit(1);
}
const configDir = path.join(vault, '.obsidian');
if (!fs.existsSync(configDir)) {
  console.error(`No .obsidian folder in ${vault}. Open the folder as a vault in Obsidian once, then retry.`);
  process.exit(1);
}
const from = path.join(root, 'dist', 'obsidian', 'typist');
if (!fs.existsSync(from)) {
  console.error('Plugin not built yet. Run: npm run build');
  process.exit(1);
}
const to = path.join(configDir, 'plugins', 'typist');
fs.mkdirSync(to, { recursive: true });
// Remove files from earlier builds; data.json holds the user's settings and is kept.
for (const f of fs.readdirSync(to)) {
  if (f !== 'data.json' && !fs.existsSync(path.join(from, f))) fs.rmSync(path.join(to, f), { recursive: true });
}
for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f));
console.log(`Installed to ${to}`);
console.log('In Obsidian: Settings > Community plugins > enable "Typist" (reload the app if it was already enabled).');
