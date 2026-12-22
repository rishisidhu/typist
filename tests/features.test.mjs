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
const text = () => ev(() => typist.text());
const scrolled = () => ev(() => -parseFloat(document.querySelector('#textIn').style.transform.slice(11)));
const lineNow = () => ev(() => typist.text().slice(0, typist.selection().head).split('\n').length);
// Count the noise bursts each sound is made of, so a silent machine fails the check.
await p.evaluateOnNewDocument(() => {
  window.__bursts = 0;
  const make = BaseAudioContext.prototype.createBufferSource;
  BaseAudioContext.prototype.createBufferSource = function () { window.__bursts++; return make.call(this); };
});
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
check('Each key makes its sound', (await ev(() => window.__bursts)) >= 4, `${await ev(() => window.__bursts)} noise bursts`);
await p.keyboard.type('eavier than ever before', { delay: 10 }); await wait(300);

// 2 correction fluid
await p.keyboard.press('Backspace'); await wait(700);
check('Correction fluid holds after backspace', (await ev(() => document.querySelectorAll('.ghost.fluid').length)) > 0);
await wait(2000);
check('Correction fluid fades afterwards', (await ev(() => document.querySelectorAll('.ghost.fluid').length)) === 0);

// 2b deleting mid-line: the following text slides left, so no white-out may linger there
await ev(() => typist.select(3));
await p.keyboard.press('Backspace'); await wait(700);
check('Mid-line delete leaves no lingering white-out', (await ev(() => document.querySelectorAll('.ghost.fluid').length)) === 0);
await combo(['Meta'], 'KeyZ'); await p.keyboard.press('End'); await wait(300);
// 2c a white-out mark at the line end is cleared when an edit earlier on the line reflows it
await p.keyboard.press('Backspace'); await wait(500);
await ev(() => typist.select(2));
await p.keyboard.type('z'); await wait(300);
check('Reflowing edit clears earlier white-out', (await ev(() => document.querySelectorAll('#memory .ghost.fluid').length)) === 0);
await combo(['Meta'], 'KeyZ'); await combo(['Meta'], 'KeyZ'); await p.keyboard.press('End'); await wait(1500);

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
await ev(() => typist.select(0, 7));
await p.keyboard.type('L'); await wait(150);
check('Typing over a selection replaces it with effects', (await text()).startsWith('L than') && (await ev(() => document.querySelectorAll('.ghost.fluid').length)) > 0);

// 6 undo
await combo(['Meta'], 'KeyZ'); await wait(150);
check('Undo restores text', (await text()) === before, JSON.stringify((await text()).slice(0, 12)));
await p.keyboard.press('End');

// 7 paste types itself out
await ev(() => { const t = document.querySelector('#input'); t.focus(); const dt = new DataTransfer(); dt.setData('text/plain', ' and the long paste that types itself out across the page slowly.'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
await wait(250); const mid = (await text()).length; await wait(1200); const end = (await text()).length;
check('Paste types out gradually', mid < end, `${mid} -> ${end}`);

// 8 enter rolls the paper
const s0 = await scrolled();
await p.keyboard.press('Enter'); await p.keyboard.type('next', { delay: 10 }); await wait(400);
check('Enter advances the paper', (await scrolled()) > s0);

// 9 wheel moves cursor line by line
const l0 = await lineNow();
await ev(() => document.querySelector('#text').dispatchEvent(new WheelEvent('wheel', { deltaY: -45, bubbles: true, cancelable: true })));
await wait(300);
check('Scrolling moves the cursor up a line', (await lineNow()) === l0 - 1);
await combo(['Meta'], 'ArrowDown'); await wait(300);

// 9b continuous scrolling keeps working across page turns (no click needed)
{
  const long = Array.from({ length: 90 }, (_, i) => 'Row ' + (i + 1)).join('\n');
  const saved = await text();
  await ev((t) => { typist.focus(); typist.select(0, typist.text().length); typist.insert(t); }, long);
  await wait(1500);
  const start = await lineNow();
  // 3 seconds of steady upward scrolling, like a long trackpad swipe: crosses two page boundaries
  await ev(async () => {
    const ta = document.querySelector('#text');
    for (let i = 0; i < 100; i++) { ta.dispatchEvent(new WheelEvent('wheel', { deltaY: -14, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 30)); }
  });
  await wait(1200);
  const end = await lineNow();
  // page 3 starts at line 81; reaching well into page 2 means scrolling resumed after the turn
  check('Continuous scrolling keeps going after a page turn', end <= 75, `line ${start} -> ${end}`);
  await ev((t) => { typist.select(0, typist.text().length); typist.insert(t); }, saved);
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
check('The card has no Light, Motion or Margins', (await ev(() => [...document.querySelectorAll('#card .lbl')].map((n) => n.textContent).join())) === 'Eraser,Lamp,Sound,White-out,Machine');
await p.keyboard.press('Escape'); await wait(300);

// 13 shortcut bar
await p.mouse.move(300, 300); await p.mouse.move(340, 330); await wait(300);
check('Shortcut bar appears on mouse move', await ev(() => document.querySelector('#hint').classList.contains('show')));
await p.keyboard.type('x'); await wait(100);
check('Shortcut bar hides when typing', !(await ev(() => document.querySelector('#hint').classList.contains('show'))));
await p.keyboard.press('Backspace'); await wait(500);

// 13b type size bar
await p.mouse.move(300, 300); await p.mouse.move(340, 330); await wait(300);
{
  const at = (n) => ev((n) => { const r = document.querySelectorAll('#sizer button')[n].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, n);
  const fs = () => ev(() => parseInt(getComputedStyle(document.querySelector('.typist')).getPropertyValue('--fs')));
  const cols = () => ev(() => getComputedStyle(document.querySelector('.typist')).getPropertyValue('--cols'));
  const fs0 = await fs(), cols0 = await cols();
  await p.mouse.click(...(await at(0))); await wait(100);
  check('Type size + makes the letters larger and keeps focus', (await fs()) === fs0 + 1 && (await cols()) === cols0 && await ev(() => document.activeElement === document.querySelector('#input')));
  check('The size is shown and saved', await ev((v) => document.querySelector('#sizer .val').textContent === String(v) && JSON.parse(localStorage.getItem('typist.settings.v4')).fontSize === v, fs0 + 1));
  await p.mouse.click(...(await at(1))); await wait(100);
  check('Type size − makes them smaller', (await fs()) === fs0);
  await p.mouse.move(...(await at(1))); await p.mouse.down(); await wait(1500); await p.mouse.up(); await wait(100);
  check('Holding − stops at the smallest size', (await fs()) === 14 && await ev(() => document.querySelectorAll('#sizer button')[1].disabled));
  for (let i = 14; i < fs0; i++) await p.mouse.click(...(await at(0)));
  await wait(100);
}

// 13c the ruler and its margin stops
{
  const before = await text(), vp = p.viewport();
  const geo = () => ev(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), v = (n) => getComputedStyle(document.querySelector('.typist')).getPropertyValue(n);
    const g = r('#page'), m = r('#machine .roller'), mid = (x) => x.left + x.width / 2, line = [...document.querySelectorAll('#lines .line')].find((n) => n.textContent.trim()).getBoundingClientRect();
    return { cols: +v('--cols'), fs: v('--fs'), l: mid(r('#ruler .stop.l')), r: mid(r('#ruler .stop.r')), y: r('#ruler .stop.r').top + 14, text: line.left, cw: parseFloat(v('--cw')),
      inside: g.left >= 0 && g.right <= innerWidth, covered: m.left <= g.left && m.right >= g.right, shown: document.querySelector('#ruler').classList.contains('show'),
      count: document.querySelector('#ruler .count').textContent, saved: JSON.parse(localStorage.getItem('typist.settings.v4') || '{}').columns, focus: document.activeElement === document.querySelector('#input') }; });
  const wake = async () => { await p.mouse.move(300, 300); await p.mouse.move(340, 330); await wait(100); };
  const drag = async (side, dx) => { await wake(); const g = await geo(); await p.mouse.move(g[side], g.y); await p.mouse.down(); await p.mouse.move(g[side] + dx, g.y, { steps: 6 }); await p.mouse.up(); await wait(120); return geo(); };
  await wake();
  const g0 = await geo();
  check('The ruler shows on mouse move, with the stops at the ends of the text', g0.shown && Math.abs(g0.l - g0.text) < 1.5 && Math.abs(g0.r - g0.l - g0.cols * g0.cw) < 1.5, JSON.stringify(g0));
  const g1 = await drag('r', g0.cw * 5);
  check('Dragging the right stop out lengthens the line', g1.cols === g0.cols + 10 && g1.saved === g1.cols && g1.fs === g0.fs && g1.focus && g1.count === g1.cols + ' letters a line', JSON.stringify(g1));
  const g2 = await drag('l', g0.cw * 8);
  check('Dragging the left stop in shortens it', g2.cols === g1.cols - 16 && Math.abs(g2.l - g2.text) < 1.5, JSON.stringify(g2));
  const g3 = await drag('r', 900);
  check('Pulled all the way out it fills the window, inside the roller', g3.saved === 0 && g3.cols > 80 && g3.inside && g3.covered && g3.fs === g0.fs, JSON.stringify(g3));
  await p.setViewport({ ...vp, width: vp.width + 300 }); await wait(250);
  const g4 = await geo();
  check('A full-width page follows the window', g4.cols > g3.cols && g4.inside && g4.covered, JSON.stringify(g4));
  await p.setViewport({ ...vp, width: 700 }); await wait(250);
  const g5 = await geo();
  check('In a narrow window the line gets shorter, not the letters', g5.cols < 62 && g5.fs === g0.fs && g5.inside && g5.covered, JSON.stringify(g5));
  await p.setViewport(vp); await wait(250);
  const g6 = await drag('l', 900);
  check('The stops keep a shortest line', g6.cols === 30, JSON.stringify(g6));
  await wake(); const g = await geo(); await p.mouse.click(g.r, g.y, { count: 2 }); await wait(150);
  check('A double click returns to the standard page', (await geo()).cols === 62 && (await geo()).saved === 62);
  await ev(() => { typist.moveMargins(1); });
  check('The command moves the margins out', (await geo()).cols === 64);
  await ev(() => { typist.moveMargins(-1); }); await wait(100);
  check('Moving the margins leaves the text alone', (await text()) === before);
  await p.keyboard.type('x'); await wait(60);
  check('The ruler hides when typing', !(await geo()).shown);
  await p.keyboard.press('Backspace'); await wait(500);
}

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
const lineY = {}, lights = new Set();
for (const m of ['roller', 'paper', 'full']) {
  await ev((m) => { const s = JSON.parse(localStorage.getItem('typist.settings.v4')); s.machine = m; localStorage.setItem('typist.settings.v4', JSON.stringify(s)); }, m);
  await p.reload({ waitUntil: 'networkidle0' }); await wait(400);
  // Count typebar animations as they start, so a busy machine cannot miss the short tap.
  await ev(() => { const bar = document.querySelector('#typebar'); window.__taps = 0;
    const animate = bar.animate.bind(bar); bar.animate = (...a) => { window.__taps++; return animate(...a); }; });
  await p.keyboard.type('m'); await wait(60);
  const st = await ev(() => ({ cls: document.querySelector('.typist').className, bar: window.__taps,
    light: ['--room', '--bu', '--pool-rx', '--pool-ry', '--shade', '--spread'].map((n) => getComputedStyle(document.querySelector('.typist')).getPropertyValue(n)).join(),
    lineY: document.querySelector('#input').getBoundingClientRect().top / innerHeight }));
  lineY[m] = st.lineY; lights.add(st.light);
  check(`Machine mode "${m}" applies and typebar taps`, (m === 'full' ? !/machine-/.test(st.cls) : st.cls.includes('machine-' + m)) && st.bar > 0);
  await p.keyboard.press('Backspace'); await wait(400);
}
{
  // Switching in the card changes the machine and nothing else, at any width and margin setting.
  const vp = p.viewport(), seen = [];
  for (const [width, columns, fontSize] of [[vp.width, 62, 20], [vp.width, 0, 14], [1700, 0, 20], [600, 62, 24]]) {
    await p.setViewport({ ...vp, width });
    await ev((c) => { const s = JSON.parse(localStorage.getItem('typist.settings.v4')); Object.assign(s, c, { machine: 'full', lampShape: 'spot', sound: false, inkMemory: true }); localStorage.setItem('typist.settings.v4', JSON.stringify(s)); }, { columns, fontSize });
    await p.reload({ waitUntil: 'networkidle0' }); await wait(300);
    const state = () => ev(() => { const el = document.querySelector('.typist'), v = (n) => getComputedStyle(el).getPropertyValue(n);
      const { machine, ...rest } = JSON.parse(localStorage.getItem('typist.settings.v4')); const line = [...document.querySelectorAll('#lines .line')].find((n) => n.textContent.trim());
      return { machine, rest: JSON.stringify([rest, ['--cols', '--paper-cols', '--fs', '--cw', '--bu', '--roller-top'].map(v), Math.round(line?.getBoundingClientRect().left ?? 0), typist.selection(), typist.text()]) }; });
    const start = await state();
    for (const m of ['Roller only', 'Paper only', 'Full']) {
      await ev((m) => { typist.toggleSettings(); [...document.querySelectorAll('#card .choice')].find((c) => c.textContent === m && c.closest('.opt').textContent.startsWith('Machine')).click(); typist.toggleSettings(); }, m);
      await wait(120);
      const now = await state();
      if (now.rest !== start.rest) seen.push(`${width}/${columns} ${m}: ${start.rest} -> ${now.rest}`);
    }
  }
  check('Switching the machine changes no other setting, size, margin or position', !seen.length, seen.join(' ; ').slice(0, 900));
  await p.setViewport(vp);
}
{
  // Roller only: lines after the typing line show below the roller, so the paper must reach under them.
  const load = (text, machine) => ev((t, machine) => typist.load(t, { ...JSON.parse(localStorage.getItem('typist.settings.v4')), machine }), text, machine);
  const before = await ev(() => typist.getMarkdown());
  await load('one\ntwo\nthree\nfour\nfive\nsix', 'roller');
  const at = async (offset) => {
    await ev((o) => { const n = typist.text().length; typist.select(o < 0 ? n : o, o < 0 ? n : o); }, offset); await wait(700);
    return ev(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), sheet = r('#sheet'), shade = r('#below'), roller = r('#machine .roller');
      const last = [...document.querySelectorAll('#lines .line')].filter((n) => n.textContent === 'six')[0].getBoundingClientRect();
      return { sheet: sheet.bottom, last: last.bottom, roller: roller.bottom, shadeTop: shade.top, shade: shade.height ? shade.bottom : 0 }; });
  };
  const top = await at(0), end = await at(-1);
  check('Roller only: paper lies under the lines below the roller, in shade', top.last > top.roller && top.sheet > top.last && top.shadeTop <= top.roller && Math.abs(top.shade - top.sheet) < 1, JSON.stringify(top));
  check('Roller only: at the last line the paper ends behind the roller', end.sheet <= end.roller && !end.shade, JSON.stringify(end));
  await load(before, 'full');
}
check('The room and lamp are the same in every mode', lights.size === 1, [...lights].join(' | '));
check('The typing line is at eye level, at the same height in every mode', lineY.full > .4 && lineY.full < .65
  && Math.abs(lineY.roller - lineY.full) < .002 && Math.abs(lineY.paper - lineY.full) < .002, JSON.stringify(lineY));
{
  // Focus mode: only the paper; nothing saved, and everything as it was afterwards, in every machine setting.
  const focusKey = () => combo(['Meta', 'Shift'], 'Enter');
  const saved = await ev(() => typist.getMarkdown());
  const base = await ev(() => JSON.parse(localStorage.getItem('typist.settings.v4')));
  const shown = (s) => ev((s) => { const n = document.querySelector(s); return !!n && getComputedStyle(n).display !== 'none'; }, s);
  const state = () => ev(() => {
    const el = document.querySelector('.typist'), v = (n) => getComputedStyle(el).getPropertyValue(n);
    const line = [...document.querySelectorAll('#lines .line')].find((n) => n.textContent.trim());
    return JSON.stringify([el.className, typist.settings(), localStorage.getItem('typist.settings.v4'), typist.text(), typist.selection(),
      ['--cols', '--paper-cols', '--fs', '--cw', '--roller-top'].map(v), Math.round(line?.getBoundingClientRect().left ?? 0),
      document.querySelector('#textIn').style.transform, document.querySelector('#input').style.transform]);
  });
  const sheetTop = () => ev(() => Math.round(document.querySelector('#sheet').getBoundingClientRect().top));
  const caretY = () => ev(() => Math.round(document.querySelector('#input').getBoundingClientRect().top));
  const issues = [];
  for (const machine of ['full', 'roller', 'paper']) {
    await ev((s) => localStorage.setItem('typist.settings.v4', JSON.stringify(s)), { ...base, machine, backspace: 'fluid', sound: true });
    await p.reload({ waitUntil: 'networkidle0' }); await wait(300);
    await ev(() => { typist.focus(); typist.select(0, typist.text().length); typist.insert('Focus test\nsecond line'); });
    await wait(600);
    const before = await state();
    await focusKey(); await wait(500);
    const on = await ev(() => typist.focused() && document.querySelector('.typist').classList.contains('focus-mode'));
    const visible = [];
    for (const s of ['#machine', '#slot', '#tguide', '#armLayer', '#lamp', '#cord', '#shade', '#ruler', '#sizer', '#hint']) if (await shown(s)) visible.push(s);
    if (!on || visible.length) issues.push(`${machine}: on ${on}, still shown ${visible}`);
    // typing: a sound but no typebar or stamp
    const bursts = await ev(() => window.__bursts);
    await p.keyboard.down('KeyX'); await wait(30);
    const strikeSeen = await ev(() => document.querySelector('#typebar').getAnimations().length + document.querySelectorAll('.ghost.stamp').length);
    await p.keyboard.up('KeyX'); await wait(150);
    if (strikeSeen || (await ev(() => window.__bursts)) <= bursts) issues.push(`${machine}: strike ${strikeSeen}, sound ${bursts}`);
    // the page stays put and the caret goes down it
    const s0 = await sheetTop(), c0 = await caretY();
    await p.keyboard.press('Enter'); await p.keyboard.type('third', { delay: 5 }); await wait(500);
    const s1 = await sheetTop(), c1 = await caretY();
    if (s1 !== s0 || c1 <= c0) issues.push(`${machine}: sheet ${s0}->${s1}, caret ${c0}->${c1}`);
    // Backspace is vanishing ink though the setting says correction fluid; switching the eraser changes nothing
    await p.keyboard.press('Backspace'); await wait(120);
    if (!(await ev(() => document.querySelectorAll('.spark').length))) issues.push(`${machine}: no vanishing ink`);
    await combo(['Meta', 'Shift'], 'KeyE'); await wait(100);
    // the mouse brings nothing back
    await p.mouse.move(300, 300); await p.mouse.move(340, 330); await wait(200);
    if (await shown('#hint') || await shown('#sizer')) issues.push(`${machine}: hint shown on mouse move`);
    const mid = await ev(() => localStorage.getItem('typist.settings.v4'));
    await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace');
    await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace'); await wait(1200);
    await p.keyboard.press('Escape'); await wait(600);
    const after = await state();
    if (await ev(() => typist.focused())) issues.push(`${machine}: Esc did not leave`);
    if (mid !== JSON.parse(before)[2]) issues.push(`${machine}: settings saved during focus mode`);
    if (after !== before) issues.push(`${machine}: ${before} -> ${after}`);
  }
  check('Focus mode leaves only the paper, keeps the sound, and restores everything in every machine setting', !issues.length, issues.join(' ; ').slice(0, 1200));

  // A page taller than the screen slides by a third of it, never line by line. With Reduce motion the
  // sheet jumps, so every reading is where it settled.
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await ev((s) => localStorage.setItem('typist.settings.v4', JSON.stringify(s)), { ...base, machine: 'full' });
  await p.reload({ waitUntil: 'networkidle0' }); await wait(300);
  await ev(() => { typist.focus(); typist.select(0, typist.text().length); typist.insert('Top'); typist.select(0); });
  await focusKey(); await wait(500);
  const tops = [await sheetTop()];
  for (let i = 0; i < 36; i++) { await p.keyboard.press('Enter'); await wait(25); tops.push(await sheetTop()); }
  await wait(450);
  for (let i = 0; i < 36; i++) { await p.keyboard.press('ArrowUp'); await wait(25); tops.push(await sheetTop()); }
  await wait(450);
  const moves = [];
  for (let i = 1; i < tops.length; i++) if (tops[i] !== tops[i - 1]) moves.push(tops[i] - tops[i - 1]);
  const lh = await ev(() => parseFloat(getComputedStyle(document.querySelector('.typist')).getPropertyValue('--lh')));
  const caretOnScreen = await ev(() => { const r = document.querySelector('#input').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  check('A tall page slides in large steps and keeps the caret on screen', moves.length >= 1 && moves.length <= 8 && moves.every((d) => Math.abs(d) >= lh * 2) && caretOnScreen,
    JSON.stringify({ moves, lh }));
  check('The first line of a new page starts at the top of the page', (await ev(() => typist.selection().head)) === 0 && (await caretY()) - (await sheetTop()) < lh * 4);
  await p.keyboard.press('Escape'); await wait(300);
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);

  // A page that fits is centred, whole.
  const vp = p.viewport();
  await p.setViewport({ width: 1280, height: 1400 });
  await ev((s) => localStorage.setItem('typist.settings.v4', JSON.stringify(s)), { ...base, fontSize: 14 });
  await p.reload({ waitUntil: 'networkidle0' }); await wait(300);
  await focusKey(); await wait(500);
  const fit = await ev(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom) }; });
  check('A page that fits the screen is shown whole and centred', fit.top > 0 && fit.bottom > 0 && Math.abs(fit.top - fit.bottom) <= 2, JSON.stringify(fit));
  await p.keyboard.press('Escape'); await wait(300);
  await p.setViewport(vp);
  await ev((s) => localStorage.setItem('typist.settings.v4', JSON.stringify(s)), base);
  await p.reload({ waitUntil: 'networkidle0' }); await wait(300);
  await ev((m) => typist.load(m), saved);
}
console.log(results.join('\n'));
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
server.close();
process.exit(results.some((r) => r.startsWith('FAIL')) || errs.length ? 1 : 0);
