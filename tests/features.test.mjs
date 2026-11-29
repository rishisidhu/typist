// Feature check for the standalone page (dist/web/index.html): drives it in headless Chrome and
// verifies each feature through what appears on the page. Run with `npm test`, which builds first.
// Set CHROME_PATH if Chrome is not in the default macOS location.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'web');
const server = http.createServer((req, res) => {
  // an empty page on the same origin, used to reset storage before the page loads
  if (req.url === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html>'); return; }
  const file = path.join(root, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: { width: 1280, height: 800 } });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
const ev = (fn, ...a) => p.evaluate(fn, ...a);
const combo = async (mods, code) => { for (const m of mods) await p.keyboard.down(m); await p.keyboard.press(code); for (const m of [...mods].reverse()) await p.keyboard.up(m); };
const text = () => ev(() => document.querySelector('#ta').value);
await p.goto(`${BASE}/blank`, { waitUntil: 'load' }).catch(() => {});
await ev(() => localStorage.clear());
await p.goto(BASE + '/', { waitUntil: 'networkidle0' }); await wait(500);

// 1 strike + stamp + key press + type guide
const g0 = await ev(() => document.querySelector('#tguide').style.transform);
await p.keyboard.down('KeyH'); await wait(30);
const strike = await ev(() => ({ bar: document.querySelector('#typebar').getAnimations().length, stamp: document.querySelectorAll('.ghost.stamp').length, key: document.querySelectorAll('.key.down').length }));
await p.keyboard.up('KeyH'); await wait(200);
check('Typebar tap on keystroke', strike.bar > 0); check('Impact stamp on letter', strike.stamp > 0); check('On-screen key goes down', strike.key > 0);
check('Type guide moves with cursor', (await ev(() => document.querySelector('#tguide').style.transform)) !== g0);
await p.keyboard.type('eavier than ever before', { delay: 10 }); await wait(300);

// 2 correction fluid
await p.keyboard.press('Backspace'); await wait(700);
check('Correction fluid holds after backspace', (await ev(() => document.querySelectorAll('.ghost.fluid').length)) > 0);
await wait(2000);
check('Correction fluid fades afterwards', (await ev(() => document.querySelectorAll('.ghost.fluid').length)) === 0);

// 2b deleting mid-line: the following text slides left, so no white-out may linger there
await ev(() => { const t = document.querySelector('#ta'); t.setSelectionRange(3, 3); });
await p.keyboard.press('Backspace'); await wait(700);
check('Mid-line delete leaves no lingering white-out', (await ev(() => document.querySelectorAll('.ghost.fluid').length)) === 0);
await ev(() => document.execCommand('undo')); await p.keyboard.press('End'); await wait(300);
// 2c a white-out mark at the line end is cleared when an edit earlier on the line reflows it
await p.keyboard.press('Backspace'); await wait(500);
await ev(() => { const t = document.querySelector('#ta'); t.setSelectionRange(2, 2); });
await p.keyboard.type('z'); await wait(300);
check('Reflowing edit clears earlier white-out', (await ev(() => document.querySelectorAll('#memory .ghost.fluid').length)) === 0);
await ev(() => document.execCommand('undo')); await ev(() => document.execCommand('undo')); await p.keyboard.press('End'); await wait(1500);

// 3 eraser switch + vanishing ink
await combo(['Meta', 'Shift'], 'KeyE'); await wait(100);
check('Eraser switch notice', (await ev(() => document.querySelector('#toast').classList.contains('on') && document.querySelector('#toast').textContent)) === 'Eraser: vanishing ink');
await p.keyboard.press('Backspace'); await wait(120);
check('Vanishing ink sparks', (await ev(() => document.querySelectorAll('.spark').length)) > 0);
await combo(['Meta', 'Shift'], 'KeyE'); await wait(1500);

// 4 ink memory
await ev(() => { const s = JSON.parse(localStorage.getItem('typist.settings.v4')); s.inkMemory = true; localStorage.setItem('typist.settings.v4', JSON.stringify(s)); });
await p.reload({ waitUntil: 'networkidle0' }); await wait(500);
await p.keyboard.press('End'); await p.keyboard.press('Backspace'); await wait(3000);
check('Ink memory keeps faint white-out', (await ev(() => [...document.querySelectorAll('.ghost.fluid')].some(x => +getComputedStyle(x).opacity > .3 && +getComputedStyle(x).opacity < .7))));
await ev(() => { const s = JSON.parse(localStorage.getItem('typist.settings.v4')); s.inkMemory = false; localStorage.setItem('typist.settings.v4', JSON.stringify(s)); });
await p.reload({ waitUntil: 'networkidle0' }); await wait(500);

// 5 typing over a selection
const before = await text();
await ev(() => { const t = document.querySelector('#ta'); t.setSelectionRange(0, 7); });
await p.keyboard.type('L'); await wait(150);
check('Typing over a selection replaces it with effects', (await text()).startsWith('L than') && (await ev(() => document.querySelectorAll('.ghost.fluid').length)) > 0);

// 6 undo
await ev(() => document.execCommand('undo')); await wait(150);
check('Undo restores text', (await text()) === before, JSON.stringify((await text()).slice(0, 12)));
await p.keyboard.press('End');

// 7 paste types itself out
await ev(() => { const t = document.querySelector('#ta'); t.focus(); const dt = new DataTransfer(); dt.setData('text/plain', ' and the long paste that types itself out across the page slowly.'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
await wait(250); const mid = (await text()).length; await wait(1200); const end = (await text()).length;
check('Paste types out gradually', mid < end, `${mid} -> ${end}`);

// 8 enter rolls the paper
const s0 = await ev(() => document.querySelector('#ta').scrollTop);
await p.keyboard.press('Enter'); await p.keyboard.type('next', { delay: 10 }); await wait(400);
check('Enter advances the paper', (await ev(() => document.querySelector('#ta').scrollTop)) > s0);

// 9 wheel moves cursor line by line
const l0 = await ev(() => { const t = document.querySelector('#ta'); return t.value.slice(0, t.selectionStart).split('\n').length; });
await ev(() => document.querySelector('#ta').dispatchEvent(new WheelEvent('wheel', { deltaY: -45, bubbles: true, cancelable: true })));
await wait(300);
check('Scrolling moves the cursor up a line', (await ev(() => { const t = document.querySelector('#ta'); return t.value.slice(0, t.selectionStart).split('\n').length; })) === l0 - 1);
await combo(['Meta'], 'ArrowDown'); await wait(300);

// 9b continuous scrolling keeps working across page turns (no click needed)
{
  const long = Array.from({ length: 90 }, (_, i) => 'Row ' + (i + 1)).join('\n');
  const saved = await text();
  await ev((t) => { const ta = document.querySelector('#ta'); ta.focus(); ta.select(); document.execCommand('insertText', false, t); }, long);
  await wait(1500);
  const lineNow = () => ev(() => { const t = document.querySelector('#ta'); return t.value.slice(0, t.selectionStart).split('\n').length; });
  const start = await lineNow();
  // 3 seconds of steady upward scrolling, like a long trackpad swipe: crosses two page boundaries
  await ev(async () => {
    const ta = document.querySelector('#ta');
    for (let i = 0; i < 100; i++) { ta.dispatchEvent(new WheelEvent('wheel', { deltaY: -14, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 30)); }
  });
  await wait(1200);
  const end = await lineNow();
  // page 3 starts at line 81; reaching well into page 2 means scrolling resumed after the turn
  check('Continuous scrolling keeps going after a page turn', end <= 75, `line ${start} -> ${end}`);
  await ev((t) => { const ta = document.querySelector('#ta'); ta.select(); document.execCommand('insertText', false, t); }, saved);
  await wait(1500);
}

// 10 lever inserts a page break
const lv = await ev(() => { const r = document.querySelector('.lever').getBoundingClientRect(); return [r.x + r.width / 2, r.y + 8]; });
await p.mouse.click(lv[0], lv[1]); await wait(1500);
check('Lever inserts a page break', (await text()).includes('\f'));
check('Page number shown', (await ev(() => document.querySelector('#sheet').dataset.page)) === '2');
await p.keyboard.type('Page two', { delay: 10 }); await wait(500);

// 11 pages picker
await combo(['Meta'], 'KeyO'); await wait(500);
check('Pages picker lists pages', (await ev(() => document.querySelectorAll('.sheet-card').length)) === 3);
await p.keyboard.press('Escape'); await wait(300);

// 12 settings card
await combo(['Meta'], 'Period'); await wait(400);
check('Settings card opens', await ev(() => document.querySelector('#cardOv').classList.contains('open')));
await p.keyboard.press('Escape'); await wait(300);

// 13 shortcut bar
await p.mouse.move(300, 300); await p.mouse.move(340, 330); await wait(300);
check('Shortcut bar appears on mouse move', await ev(() => document.querySelector('#hint').classList.contains('show')));
await p.keyboard.type('x'); await wait(100);
check('Shortcut bar hides when typing', !(await ev(() => document.querySelector('#hint').classList.contains('show'))));
await p.keyboard.press('Backspace'); await wait(500);

// 13b type size bar
await p.mouse.move(300, 300); await p.mouse.move(340, 330); await wait(300);
const track = await ev(() => { const r = document.querySelector('#sizer .track').getBoundingClientRect(); return [r.x + r.width / 2, r.y, r.height]; });
const fs0 = await ev(() => getComputedStyle(document.querySelector('.typist')).getPropertyValue('--fs'));
const knob0 = await ev(() => parseFloat(document.querySelector('#sizer .knob').style.top) / 100);
await p.mouse.move(track[0], track[1] + track[2] * .5); await p.mouse.down();
await p.mouse.move(track[0], track[1] + track[2] * .95, { steps: 4 }); await p.mouse.up(); await wait(300);
const fs1 = await ev(() => getComputedStyle(document.querySelector('.typist')).getPropertyValue('--fs'));
check('Size bar drag changes type size and keeps focus', fs1 !== fs0 && parseInt(fs1) < parseInt(fs0)
  && (await ev(() => document.activeElement === document.querySelector('#ta'))), `${fs0} -> ${fs1}`);
check('Size bar saves the size', (await ev(() => JSON.parse(localStorage.getItem('typist.settings.v4')).fontSize)) === parseInt(fs1));
await p.mouse.move(track[0], track[1] + track[2] * .5); await p.mouse.down();
await p.mouse.move(track[0], track[1] + track[2] * knob0, { steps: 4 }); await p.mouse.up(); await wait(300);
check('Size bar returns to the starting size', (await ev(() => getComputedStyle(document.querySelector('.typist')).getPropertyValue('--fs'))) === fs0);

// 14 lamp + cord
const lamp = await ev(() => { const r = document.querySelector('#lamp').getBoundingClientRect(); return [r.x + r.width / 2, r.y + 8]; });
await p.mouse.click(lamp[0], lamp[1]); await wait(200);
check('Clicking the lamp switches it off', await ev(() => document.querySelector('.typist').classList.contains('lamp-unlit')));
await wait(450);
// the typing line must be clearly darker with the lamp off: compare the paper's rendered brightness
const shot = async () => {
  const png = await p.screenshot({ clip: { x: 900, y: 455, width: 40, height: 20 }, encoding: 'base64' });
  return ev(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
    return sum / (d.length / 4);
  }, png);
};
const off = await shot();
await p.mouse.click(lamp[0], lamp[1]); await wait(450);
const on = await shot();
check('Lamp off visibly darkens the page', on - off > 60, `brightness on ${Math.round(on)}, off ${Math.round(off)}`);
await p.mouse.click(lamp[0], lamp[1]); await wait(100);
await p.mouse.click(lamp[0], lamp[1]); await wait(200);
const cord = await ev(() => { const r = document.querySelector('#cord').getBoundingClientRect(); return [r.x + 8, r.y + 42]; });
await p.mouse.click(cord[0], cord[1]); await wait(300);
check('Pull cord switches to even light', await ev(() => document.querySelector('.typist').classList.contains('lamp-wide')));
await p.mouse.click(cord[0] + 0, cord[1]); await wait(600);

// 15 knobs
const kl = await ev(() => { const r = document.querySelector('.knob.l').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
await p.mouse.click(kl[0], kl[1]); await wait(400);
check('Left knob opens pages', await ev(() => document.querySelector('#sheets').classList.contains('open')));
await p.keyboard.press('Escape'); await wait(300);
const kr = await ev(() => { const r = document.querySelector('.knob.r').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
await p.mouse.click(kr[0], kr[1]); await wait(400);
check('Right knob opens settings', await ev(() => document.querySelector('#cardOv').classList.contains('open')));
await p.keyboard.press('Escape'); await wait(300);

// 16 dev panel
await combo(['Meta', 'Alt'], 'Period'); await wait(200);
check('Development panel opens', await ev(() => document.querySelector('#panel').classList.contains('open')));
await p.keyboard.press('Escape'); await wait(200);

// 17 persistence
const saved = await text(); await wait(500);
await p.reload({ waitUntil: 'networkidle0' }); await wait(500);
check('Text survives reload', (await text()) === saved);
check('Saved markdown uses the page-break div', (await ev(() => localStorage.getItem('typist.doc'))).includes('page-break-after: always'));

// 18 machine modes
for (const m of ['roller', 'paper', 'full']) {
  await ev((m) => { const s = JSON.parse(localStorage.getItem('typist.settings.v4')); s.machine = m; localStorage.setItem('typist.settings.v4', JSON.stringify(s)); }, m);
  await p.reload({ waitUntil: 'networkidle0' }); await wait(400);
  // Count typebar animations as they start, so a busy machine cannot miss the short tap.
  await ev(() => { const bar = document.querySelector('#typebar'); window.__taps = 0;
    const animate = bar.animate.bind(bar); bar.animate = (...a) => { window.__taps++; return animate(...a); }; });
  await p.keyboard.type('m'); await wait(60);
  const st = await ev(() => ({ cls: document.querySelector('.typist').className, bar: window.__taps,
    rollerBottom: document.querySelector('#machine .roller').getBoundingClientRect().bottom }));
  if (m === 'roller') check('Roller only: bar sits on the bottom edge', Math.abs(st.rollerBottom - 800) < 1, `bottom ${st.rollerBottom}`);
  check(`Machine mode "${m}" applies and typebar taps`, (m === 'full' ? !/machine-/.test(st.cls) : st.cls.includes('machine-' + m)) && st.bar > 0);
  await p.keyboard.press('Backspace'); await wait(400);
}
console.log(results.join('\n'));
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
server.close();
process.exit(results.some((r) => r.startsWith('FAIL')) || errs.length ? 1 : 0);
