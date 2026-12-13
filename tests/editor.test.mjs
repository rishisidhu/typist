// Editor check for the standalone page: keyboard movement, selection, mouse, clipboard, input
// methods, undo, drawing and typing speed on a long note. Run with `npm test`, which builds first.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'web');
const server = http.createServer((req, res) => {
  if (req.url === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html>'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(root, 'index.html')).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: { width: 1280, height: 800 } });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
const ev = (fn, ...a) => p.evaluate(fn, ...a);
const combo = async (mods, code) => { for (const m of mods) await p.keyboard.down(m); await p.keyboard.press(code); for (const m of [...mods].reverse()) await p.keyboard.up(m); };
const text = () => ev(() => typist.text());
const sel = () => ev(() => typist.selection());
/** Start from a note with the given text, with reduced motion so checks need no waiting. */
async function fresh(note, settings = { sound: false }, still = true) {
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: still ? 'reduce' : 'no-preference' }]);
  await p.goto(`${BASE}/blank`, { waitUntil: 'load' });
  await ev((note, settings) => { localStorage.clear(); localStorage.setItem('typist.doc', note); localStorage.setItem('typist.settings.v4', JSON.stringify(settings)); }, note, settings);
  await p.goto(BASE + '/', { waitUntil: 'networkidle0' }); await wait(200);
}

// ---- screen readers: the input mirrors the page and its selection
{
  const inp = () => ev(() => { const i = document.querySelector('#input'); return { v: i.value, a: i.selectionStart, b: i.selectionEnd }; });
  const said = () => ev(() => document.querySelector('#say').textContent.trim());
  await fresh('# One\n\nHello *world*\n\f\nSecond page');
  check('The input holds the caret\'s page', JSON.stringify(await inp()) === JSON.stringify({ v: 'Second page', a: 11, b: 11 }) || (await inp()).v.trim() === 'Second page', JSON.stringify(await inp()));
  await p.keyboard.type('!'); 
  check('It follows typing', (await inp()).v.endsWith('Second page!') && (await inp()).a === (await inp()).v.length);
  await combo(['Meta'], 'ArrowUp'); await wait(50);
  check('and moves to another page with the caret', (await inp()).v.startsWith('# One\n\nHello *world*') && (await inp()).a === 0 && (await said()) === 'Page 1 of 2', JSON.stringify([await inp(), await said()]));
  await ev(() => document.querySelector('#input').setSelectionRange(7, 12)); await wait(60);
  check('A selection made in the input moves the page\'s selection', JSON.stringify(await sel()) === '{"anchor":7,"head":12}' && (await ev(() => document.querySelectorAll('#selLayer .sel').length)) === 1, JSON.stringify(await sel()));
  await p.keyboard.type('J');
  check('and typing replaces it', (await text()).includes('\nJ *world*'));
  // As the system does for an accent: select the letter, then insert over it at once.
  await ev(() => { const i = document.querySelector('#input'); i.setSelectionRange(7, 8); i.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'É', bubbles: true, cancelable: true })); });
  check('A replacement takes the place of the letter', (await text()).includes('\nÉ *world*'), await text());
  const ax = await p.accessibility.snapshot({ interestingOnly: true });
  const flat = []; (function walk(n) { flat.push(n); (n.children || []).forEach(walk); })(ax);
  check('A screen reader finds one text field with the text', flat.filter((n) => n.role === 'textbox').length === 1 && flat.find((n) => n.role === 'textbox').name === 'Typist page' && flat.find((n) => n.role === 'textbox').value.includes('É *world*'), JSON.stringify(flat).slice(0, 300));
  await combo(['Meta'], 'Period'); await wait(60);
  const a1 = await said(); await p.keyboard.press('ArrowDown'); const a2 = await said(); await p.keyboard.press('ArrowRight'); const a3 = await said();
  check('Settings are announced', a1 === 'Eraser: Correction fluid' && a2 === 'Lamp: Focus' && a3 === 'Lamp: Even', [a1, a2, a3].join(' | '));
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Escape');
}

// ---- keyboard movement and selection
await fresh('Hello world');
await combo(['Alt'], 'ArrowLeft'); await p.keyboard.type('big ');
check('Option+Left moves by word', (await text()) === 'Hello big world', JSON.stringify(await text()));
await combo(['Meta'], 'ArrowLeft');
check('Cmd+Left goes to the line start', (await sel()).head === 0);
await combo(['Shift'], 'ArrowRight'); await combo(['Shift'], 'ArrowRight');
check('Shift+Right extends the selection', JSON.stringify(await sel()) === '{"anchor":0,"head":2}');
check('Selection is drawn', (await ev(() => document.querySelectorAll('#selLayer .sel').length)) === 1);
check('Hidden input holds the selected text for copy', await ev(() => { const i = document.querySelector('#input'); return i.value.slice(i.selectionStart, i.selectionEnd) === 'He'; }));
await p.keyboard.type('J');
check('Typing replaces the selection', (await text()) === 'Jllo big world');
await combo(['Meta'], 'KeyA'); await p.keyboard.press('Backspace');
check('Cmd+A and Backspace clear the page', (await text()) === '');
await combo(['Meta'], 'KeyZ');
check('Undo brings the text back', (await text()) === 'Jllo big world');
await combo(['Meta', 'Shift'], 'KeyZ');
check('Redo removes it again', (await text()) === '');

// ---- undo groups typing into phrases
await fresh('');
await p.keyboard.type('one two three');
await wait(1100);
await p.keyboard.type(' four');
await combo(['Meta'], 'KeyZ');
check('Undo takes back the last phrase', (await text()) === 'one two three', JSON.stringify(await text()));
await combo(['Meta'], 'KeyZ');
check('Then the one before it', (await text()) === '');

// ---- up and down keep the column; Backspace by word
await fresh('abcdefgh\nab\nabcdefgh');
await combo(['Meta'], 'ArrowUp');
for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowRight');
await p.keyboard.press('ArrowDown');
check('Down onto a short line stops at its end', (await sel()).head === 11);
await p.keyboard.press('ArrowDown');
check('Down again returns to the column', (await sel()).head === 18);
await combo(['Alt'], 'Backspace');
check('Option+Backspace deletes a word', (await text()) === 'abcdefgh\nab\ngh', JSON.stringify(await text()));
await p.keyboard.press('Enter'); await p.keyboard.press('Tab');
check('Enter and Tab type a line break and four spaces', (await text()) === 'abcdefgh\nab\n\n    gh');

// ---- mouse: click, double-click, drag
await fresh('The quick brown fox jumps over the lazy dog');
const geo = await ev(() => {
  const line = [...document.querySelectorAll('#lines .line')].find((l) => l.textContent.startsWith('The quick'));
  const r = line.getBoundingClientRect();
  return { x: r.left, y: r.top + r.height / 2, cw: parseFloat(getComputedStyle(document.querySelector('.typist')).getPropertyValue('--cw')) };
});
await p.mouse.click(geo.x + geo.cw * 4.2, geo.y);
check('Click places the caret between letters', (await sel()).head === 4, JSON.stringify(await sel()));
await p.mouse.click(geo.x + geo.cw * 12, geo.y, { clickCount: 2 });
check('Double-click selects the word', JSON.stringify(await sel()) === '{"anchor":10,"head":15}', JSON.stringify(await sel()));
await p.mouse.move(geo.x + geo.cw * 4.1, geo.y); await p.mouse.down();
await p.mouse.move(geo.x + geo.cw * 9.1, geo.y, { steps: 3 }); await p.mouse.up();
check('Dragging selects', JSON.stringify(await sel()) === '{"anchor":4,"head":9}', JSON.stringify(await sel()));
check('Clicking keeps keyboard focus', await ev(() => document.activeElement === document.querySelector('#input')));

// ---- clipboard
const clip = (type, data) => ev((type, data) => {
  const dt = new DataTransfer(); if (data) dt.setData('text/plain', data);
  const e = new ClipboardEvent(type, { clipboardData: dt, bubbles: true, cancelable: true });
  document.querySelector('#input').dispatchEvent(e);
  return dt.getData('text/plain');
}, type, data);
check('Copy puts the selection on the clipboard', (await clip('copy')) === 'quick');
check('Cut takes it off the page', (await clip('cut')) === 'quick' && (await text()) === 'The  brown fox jumps over the lazy dog');
await clip('paste', 'slow\r\nand');
check('Paste inserts at the caret, with plain line breaks', (await text()) === 'The slow\nand brown fox jumps over the lazy dog', JSON.stringify(await text()));
await combo(['Meta'], 'KeyZ');
check('A paste undoes in one step', (await text()) === 'The  brown fox jumps over the lazy dog');

// ---- input methods: composition shows in place and commits as one edit
await fresh('Text ');
const cdp = await p.createCDPSession();
await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
await cdp.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 });
const composing = await ev(() => ({ text: typist.text(), underline: document.querySelectorAll('#selLayer .comp').length }));
check('Composition is shown in place, underlined', composing.text === 'Text にほん' && composing.underline === 1, JSON.stringify(composing));
await cdp.send('Input.insertText', { text: '日本' });
check('Committing replaces it with the chosen text', (await text()) === 'Text 日本');
const cell = await ev(() => { const c = document.querySelector('#lines .cell'); return c && c.getBoundingClientRect().width / parseFloat(getComputedStyle(document.querySelector('.typist')).getPropertyValue('--cw')); });
check('Wide characters take two columns', Math.abs(cell - 2) < .01, String(cell));
await combo(['Meta'], 'KeyZ');
check('Undo removes the composed text', (await text()) === 'Text ');

// ---- drawing: wrapping at 62 columns, only the current page in the page
{
  const para = 'Typewriters wrap at the margin bell, and so does this page of text. ';
  await fresh(Array.from({ length: 60 }, () => para.repeat(3)).join('\n'));
  const lines = await ev(() => [...document.querySelectorAll('#lines .line')].map((l) => l.textContent).filter((t) => t));
  check('Lines wrap within 62 columns', lines.length > 1 && lines.every((t) => t.trimEnd().length <= 62), String(Math.max(...lines.map((t) => t.trimEnd().length))));
  check('Only the current page is drawn', lines.length <= 40, `${lines.length} lines`);
  await combo(['Meta'], 'ArrowUp');
  check('Cmd+Up returns to page 1', (await ev(() => document.querySelector('#sheet').dataset.page)) === '1');
  await p.keyboard.press('PageDown');
  check('Page Down moves a page', (await ev(() => document.querySelector('#sheet').dataset.page)) === '2');
}

// ---- Markdown: typed form off the typing paragraph, as typed on it
{
  await fresh('# Title\n\nSee [[Chapter 2|the storm]] and **bold** text.\n\nLast line');
  const lineText = (needle) => ev((n) => [...document.querySelectorAll('#lines .line')].map((l) => l.textContent).find((t) => t.includes(n)) || '', needle);
  check('Links show their label off the typing paragraph', (await lineText('storm')) === 'See the storm and bold text.', JSON.stringify(await lineText('storm')));
  check('Heading marks move to the margin', await ev(() => [...document.querySelectorAll('#lines .line')].some((l) => l.dataset.margin === '#' && l.textContent === 'Title')));
  check('Styles are drawn', await ev(() => !!document.querySelector('#lines .md-link') && !!document.querySelector('#lines .md-strong') && !!document.querySelector('#lines .md-h1')));
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp');
  check('The typing paragraph shows its Markdown', (await lineText('storm')) === 'See [[Chapter 2|the storm]] and **bold** text.', JSON.stringify(await lineText('storm')));
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  check('Leaving it returns it to typed form', (await lineText('storm')) === 'See the storm and bold text.');
  const at = await ev(() => {
    const line = [...document.querySelectorAll('#lines .line')].find((l) => l.textContent.includes('storm'));
    const at = (sel) => { const r = line.querySelector(sel).getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height / 2 }; };
    return { link: at('.md-link'), bold: at('.md-strong') };
  });
  const head0 = await ev(() => typist.selection().head);
  await p.mouse.click(at.link.x, at.link.y); await wait(50);
  check('Clicking a link does not move the caret (outside Obsidian it says so)', (await ev(() => typist.selection().head)) === head0
    && (await ev(() => document.querySelector('#toast').textContent)) === 'Linked notes open inside Obsidian');
  await p.mouse.click(at.bold.x, at.bold.y); await wait(50);
  const off = await ev(() => typist.selection().head);
  check('Clicking a word in typed form puts the caret on that word', off === '# Title\n\nSee [[Chapter 2|the storm]] and **'.length, String(off));
  check('and shows the paragraph as typed', (await lineText('storm')).includes('[[Chapter 2|'));
}

// ---- typing speed on a 100-page note (the milestone's target: under 16 ms a key)
{
  const para = 'The quick brown fox jumps over the lazy dog while the typist keeps a steady rhythm on the keys. ';
  const note = Array.from({ length: 900 }, (_, i) => para.repeat(1 + (i % 3))).join('\n\n');
  await fresh(note, { sound: false });
  const pagesCount = await ev(() => { typist.togglePages(); const n = document.querySelectorAll('.sheet-card').length - 1; typist.togglePages(); return n; });
  // Work done for each typed key: keydown and input handlers plus style and layout, in the key's own task.
  await ev(() => {
    const root = document.querySelector('.typist'); window.times = [];
    let k = 0;
    root.addEventListener('keydown', () => { k = performance.now(); }, true);
    window.addEventListener('beforeinput', () => { if (!k) return; root.offsetHeight; window.times.push(performance.now() - k); k = 0; });
  });
  const type = async (s) => { for (const ch of s) { await p.keyboard.type(ch); await wait(30); } };
  await type('Typing at the end of a long manuscript.');
  await combo(['Meta'], 'ArrowUp');
  await type('And at the top of it. ');
  const t = (await ev(() => window.times)).sort((a, b) => a - b);
  const p95 = t[Math.floor(t.length * .95)];
  check('Typing on a 100-page note stays under 16 ms a key', pagesCount >= 100 && p95 < 16,
    `${pagesCount} pages, ${t.length} keys, median ${t[t.length >> 1].toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${t.at(-1).toFixed(1)} ms`);
}

console.log(results.join('\n'));
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
server.close();
process.exit(results.some((r) => r.startsWith('FAIL')) || errs.length ? 1 : 0);
