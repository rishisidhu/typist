// Pane check: mounts the surface the way the Obsidian view does (in a shadow root, inside a pane
// offset by a sidebar and a header) and verifies what differs from the standalone page: geometry
// relative to the pane, keys and wheel staying inside it, the host interface and the round trip.
// Run with `npm test`, which builds first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'web');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);

const NOTE = '---\r\ntags: [draft]\r\n---\r\nFirst page.\r\n<div style="page-break-after:always"></div>\r\nSecond page.';
const PANE = { left: 260, top: 40, width: 900, height: 700 };

const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: { width: 1400, height: 800 } });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const ev = (fn, ...a) => p.evaluate(fn, ...a);
await p.setContent(`<!doctype html><html><body style="margin:0">
  <div id="side" style="position:absolute;left:0;top:0;width:${PANE.left}px;height:100vh;overflow:auto">
    <input id="search"><div style="height:2000px"></div></div>
  <div id="pane" style="position:absolute;left:${PANE.left}px;top:${PANE.top}px;width:${PANE.width}px;height:${PANE.height}px"></div>
</body></html>`);
await p.addScriptTag({ content: fs.readFileSync(path.join(dist, 'surface.js'), 'utf8') });
await ev((note) => {
  window.hostLog = { saves: [], settings: 0, exits: 0, docKeys: [] };
  // Keys that reach the document are the ones Obsidian would see.
  document.addEventListener('keydown', (e) => window.hostLog.docKeys.push((e.metaKey ? 'Meta+' : '') + e.key));
  window.surface = TypistSurface.createSurface({
    mount: document.getElementById('pane'), shadow: true,
    host: {
      markdown: null, embedded: true, settings: { motion: true },
      save: (md) => window.hostLog.saves.push(md),
      saveSettings: () => { window.hostLog.settings++; },
      exit: () => { window.hostLog.exits++; },
    },
  });
  window.q = (s) => document.getElementById('pane').shadowRoot.querySelector(s);
  window.surface.load(note);
  window.surface.focus();
}, NOTE);
await wait(600);

// Document round trip
check('Frontmatter is kept off the paper', await ev(() => surface.text()) === 'First page.\n\f\nSecond page.');
check('Markdown round trip is exact', await ev((n) => surface.getMarkdown() === n, NOTE));
check('Nothing is saved before an edit', (await ev(() => hostLog.saves.length)) === 0);

// Geometry relative to the pane
const box = await ev(() => {
  const r = (s) => { const x = q(s).getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; };
  return { lamp: r('#lamp'), machine: r('#machine'), page: r('#page') };
});
check('Lamp hangs from the top of the pane', Math.abs(box.lamp.t - PANE.top) < 1, `top ${box.lamp.t}`);
check('Machine sits at the bottom of the pane', Math.abs(box.machine.b - (PANE.top + PANE.height)) < 1, `bottom ${box.machine.b}`);
check('Page is centred in the pane', Math.abs((box.page.l + box.page.r) / 2 - (PANE.left + PANE.width / 2)) < 2);

// Typing: the typebar and the guide line up with the letters
await ev(() => {
  const bar = q('#typebar'); window.taps = [];
  const animate = bar.animate.bind(bar);
  bar.animate = (...a) => { const r = bar.getBoundingClientRect(); window.taps.push((r.left + r.right) / 2); return animate(...a); };
});
await p.keyboard.type(' More', { delay: 40 }); await wait(30);
const strike = await ev(() => {
  const stamps = [...q('#content').querySelectorAll('.ghost.stamp')];
  const s = stamps[stamps.length - 1].getBoundingClientRect();
  return { tap: taps[taps.length - 1], stamp: (s.left + s.right) / 2, width: s.width };
});
check('Typebar strikes the letter', Math.abs(strike.tap - strike.stamp) < 3, `bar ${strike.tap.toFixed(1)}, letter ${strike.stamp.toFixed(1)}`);
await wait(400);
const guide = await ev(() => { const g = q('#tguide').getBoundingClientRect(); return (g.left + g.right) / 2; });
check('Type guide waits at the next column', Math.abs(guide - (strike.stamp + strike.width)) < 4, `guide ${guide.toFixed(1)}, next ${(strike.stamp + strike.width).toFixed(1)}`);
check('Edit is saved through the host', (await ev(() => hostLog.saves.at(-1))) === NOTE + ' More');

// Keys: Typist's own stay inside, the rest reach the host
await ev(() => { hostLog.docKeys = []; });
await p.keyboard.down('Meta'); await p.keyboard.press('Period'); await p.keyboard.up('Meta'); await wait(300);
check('Cmd+. opens settings inside the pane', await ev(() => q('#cardOv').classList.contains('open')));
await p.keyboard.press('Escape'); await wait(300);
check('Esc closes settings without leaving', !(await ev(() => q('#cardOv').classList.contains('open'))) && (await ev(() => hostLog.exits)) === 0);
check('Typist keys do not reach the host', !(await ev(() => hostLog.docKeys.some((k) => k === 'Meta+.' || k === 'Escape'))), JSON.stringify(await ev(() => hostLog.docKeys)));
await p.keyboard.down('Meta'); await p.keyboard.press('KeyP'); await p.keyboard.up('Meta');
check('Other shortcuts reach the host (command palette)', await ev(() => hostLog.docKeys.includes('Meta+p')));
await p.keyboard.press('Escape'); await wait(100);
check('Esc with nothing open returns to the editor', (await ev(() => hostLog.exits)) === 1);

// Typing elsewhere does not touch the machine
await ev(() => surface.focus());
const before = await ev(() => surface.text());
await p.click('#search'); await p.keyboard.type('zz');
check('Typing in another pane leaves the page alone', (await ev(() => surface.text())) === before
  && (await ev(() => document.getElementById('search').value)) === 'zz' && !(await ev(() => q('.key.down'))));

// Wheel: turns the roller over the pane only
const wheel = (sel) => ev((sel) => {
  const target = sel === 'side' ? document.getElementById('side') : q('#text');
  const e = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(e); return e.defaultPrevented;
}, sel);
check('Wheel over the sidebar scrolls the sidebar', !(await wheel('side')));
check('Wheel over the page turns the roller', await wheel('page'));

// Resizing the pane re-fits the page
await ev(() => { document.getElementById('pane').style.width = '560px'; }); await wait(300);
const narrow = await ev(() => { const r = q('#page').getBoundingClientRect(); return r.width; });
check('Narrower pane shrinks the page to fit', narrow <= 560, `page ${narrow.toFixed(0)}px`);

// Tear-down
await ev(() => { hostLog.saves = []; surface.focus(); });
await p.keyboard.type('!'); await ev(() => surface.destroy());
const gone = await ev(() => !document.getElementById('pane').shadowRoot.querySelector('.typist') && hostLog.saves.length === 1);
await p.mouse.move(600, 400); await p.mouse.move(640, 420); await p.keyboard.press('KeyA'); await wait(100);
check('Destroy saves pending text and removes the surface', gone);

console.log(results.join('\n'));
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
process.exit(results.some((r) => r.startsWith('FAIL')) || errs.length ? 1 : 0);
