// Takes the README's screenshots from the built surface: npm run screenshots
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CHAPTER = `# Chapter One

The ferry came in late, with its lamps already lit.

Mara counted the passengers *twice*. There was one fewer than
the list, and the list was **never** wrong.

`;
const STORM = `# The storm

It came in from the west a little after four.

> Barometer falling since noon.

- The boats were still out
- The lamp at the point was dark

By evening the water stood as high as the chapel steps, and
the bell at [[The harbour]] had stopped.
`;
const NOTES = [['The storm', 'Chapters'], ['The harbour', 'Places'], ['Storm warnings', 'Research'], ['Passenger list'], ['Timeline']];

const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
async function shot(name, { width = 1200, height = 750, settings = {}, text = CHAPTER, run }) {
  const p = await b.newPage();
  await p.setViewport({ width, height, deviceScaleFactor: 1.5 });
  await p.setContent(`<!doctype html><body style="margin:0"><div id="pane" style="width:${width}px;height:${height}px"></div></body>`);
  await p.addScriptTag({ content: fs.readFileSync(path.join(root, 'dist', 'web', 'surface.js'), 'utf8') });
  await p.evaluate((text, settings, notes, storm) => {
    window.s = TypistSurface.createSurface({ mount: document.getElementById('pane'), host: {
      markdown: text, settings: { sound: false, ...settings },
      linkSuggester: () => (q) => notes.filter(([n]) => n.toLowerCase().includes(q.toLowerCase())).map(([n, d]) => ({ label: n, target: n, detail: d })),
      openLink: async (t) => ({ kind: 'note', title: t, target: t, markdown: storm }),
    } });
    s.focus();
  }, text, settings, NOTES, STORM);
  await wait(500);
  await run(p);
  await wait(900);
  await p.screenshot({ path: path.join(root, 'docs', 'images', name + '.jpg'), type: 'jpeg', quality: 86 });
  await p.close();
}
const type = (t) => (p) => p.keyboard.type(t, { delay: 15 });

await shot('typewriter', { run: type('She went back out to the rail') });
await shot('roller', { settings: { machine: 'roller' }, run: type('She went back out to the rail') });
await shot('paper', { settings: { machine: 'paper' }, run: type('She went back out to the rail') });
await shot('links', { run: type('It had been like this before [[sto') });
await shot('copy-holder', {
  width: 1600, height: 850, settings: { fontSize: 18 }, text: CHAPTER + 'It had been like this before [[The storm]].\n\n',
  run: async (p) => {
    const [x, y] = await p.evaluate(() => { const r = document.querySelector('#lines .md-link').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; });
    await p.mouse.click(x, y);
    await wait(400);
    await p.keyboard.type('The bell had stopped then, too', { delay: 15 });
  },
});
await shot('ruler', { run: async (p) => { await type('She went back out to the rail')(p); await p.mouse.move(300, 200); await p.mouse.move(330, 230); } });
await b.close();
console.log('Wrote docs/images/');
