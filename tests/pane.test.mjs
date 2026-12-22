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
  window.hostLog = { saves: [], settings: 0, exits: 0, docKeys: [], links: [] };
  // Keys that reach the document are the ones Obsidian would see.
  document.addEventListener('keydown', (e) => window.hostLog.docKeys.push((e.metaKey ? 'Meta+' : '') + e.key));
  window.surface = TypistSurface.createSurface({
    mount: document.getElementById('pane'), shadow: true,
    host: {
      markdown: null, embedded: true, settings: {},
      save: (md) => window.hostLog.saves.push(md),
      saveSettings: () => { window.hostLog.settings++; },
      exit: () => { window.hostLog.exits++; },
      openLink: async (t) => (t === 'Missing'
        ? { kind: 'missing', title: t, target: t }
        : { kind: 'note', title: t.split('#')[0], target: t, subpath: t.includes('#') ? '#' + t.split('#')[1] : undefined,
            markdown: '# ' + t + '\n\nSee [[Other]].\n\n' + Array.from({ length: 50 }, (_, i) => 'Row ' + i).join('\n') + '\n## Late\nend' }),
      linkSuggester: () => { window.hostLog.lookups = (window.hostLog.lookups || 0) + 1; return (q) => {
        const notes = [{ label: 'Chapter 2', target: 'Chapter 2', detail: 'Drafts' }, { label: 'Chapter 3', target: 'Chapter 3' },
          { label: 'the sea', target: 'Ocean', alias: 'the sea', detail: 'Ocean' },
          ...Array.from({ length: 20 }, (_, i) => ({ label: 'Note ' + i, target: 'Note ' + i }))];
        if (q.includes('#')) return q.startsWith('Chapter 2#') ? [{ label: 'Late', target: 'Chapter 2#Late', detail: '##' }] : [];
        return notes.filter((n) => n.label.toLowerCase().includes(q.trim().toLowerCase()));
      }; },
      createNote: async (t) => { window.hostLog.links.push('create:' + t); return { kind: 'note', title: t, target: t, markdown: '' }; },
      typeOn: (t) => window.hostLog.links.push('typeOn:' + t),
      openInTab: (t) => window.hostLog.links.push('tab:' + t),
      openExternal: (u) => window.hostLog.links.push('web:' + u),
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
// Focus mode in a pane: the first Esc leaves it and stays in Typist, the next returns to the editor.
await ev(() => surface.focus());
await p.keyboard.down('Meta'); await p.keyboard.down('Shift'); await p.keyboard.press('Enter'); await p.keyboard.up('Shift'); await p.keyboard.up('Meta');
await wait(300);
check('Shift+Cmd+Return turns on focus mode in the pane', await ev(() => surface.focused() && !hostLog.docKeys.includes('Meta+Shift+Enter')));
await p.keyboard.press('Escape'); await wait(300);
check('Esc leaves focus mode first, staying in Typist', !(await ev(() => surface.focused())) && (await ev(() => hostLog.exits)) === 0);
await ev(() => surface.toggleFocus()); await wait(100);
check('The host\'s Esc leaves focus mode too', await ev(() => surface.escape() && !surface.focused()) && (await ev(() => hostLog.exits)) === 0);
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

// Links: the copy holder
{
  await ev((w) => { document.getElementById('pane').style.width = w + 'px'; }, PANE.width); await wait(200);
  await ev(() => { surface.load('Intro [[Chapter 2|the storm]], [[Missing]], [[Chapter 2#Late|late]] and [site](https://example.com).\n\nTyping here'); surface.focus(); });
  await wait(200);
  const linkPos = (label) => ev((label) => {
    const el = [...q('#lines').querySelectorAll('.md-link')].find((x) => x.textContent === label);
    const r = el.getBoundingClientRect(); return [r.left + 4, r.top + r.height / 2];
  }, label);
  const before = await ev(() => surface.selection().head);
  let [x, y] = await linkPos('the storm');
  await p.mouse.click(x, y); await wait(400);
  check('Clicking a link opens the note on the copy holder', await ev(() => q('#holder').classList.contains('open') && q('.htitle').textContent === 'Chapter 2'));
  check('The page and caret stay as they were', (await ev(() => surface.selection().head)) === before && (await ev(() => q('#input') === q('#input').getRootNode().activeElement)));
  check('The holder shows the page count', (await ev(() => q('.hpp').textContent)) === '1 / 2 pp');
  await ev(() => q('#holder').dispatchEvent(new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true })));
  check('Scrolling over the holder turns its pages', (await ev(() => q('.hpp').textContent)) === '2 / 2 pp');
  await p.keyboard.type('x'); await wait(50);
  check('Typing carries on while it is open', (await ev(() => surface.text())).endsWith('Typing herex') && await ev(() => q('#holder').classList.contains('open')));
  await p.keyboard.press('Backspace');
  await ev(() => [...q('#holder .hfoot').querySelectorAll('button')].find((b) => b.textContent === 'Type on this').click());
  check('"Type on this" asks the host to switch manuscripts', (await ev(() => hostLog.links)).includes('typeOn:Chapter 2'));
  [x, y] = await linkPos('late');
  await p.mouse.click(x, y); await wait(400);
  check('A heading link opens the holder at that heading', await ev(() => !!q('.hline.target') && q('.hline.target').textContent === 'Late'));
  await p.keyboard.press('Escape'); await wait(100);
  check('Esc puts the holder down without leaving Typist', !(await ev(() => q('#holder').classList.contains('open'))) && (await ev(() => hostLog.exits)) === 1);
  [x, y] = await linkPos('Missing');
  await p.mouse.click(x, y); await wait(400);
  check('A missing note shows a card, creating nothing', (await ev(() => q('.hbody').textContent)).includes('No note called') && !(await ev(() => hostLog.links.some((l) => l.startsWith('create')))));
  await ev(() => [...q('#holder .hfoot').querySelectorAll('button')].find((b) => b.textContent === 'Create note').click()); await wait(200);
  check('"Create note" creates it', (await ev(() => hostLog.links)).includes('create:Missing'));
  [x, y] = await linkPos('the storm');
  await p.keyboard.down('Alt'); await p.mouse.click(x, y); await p.keyboard.up('Alt'); await wait(100);
  check('Option-click opens an ordinary tab', (await ev(() => hostLog.links)).includes('tab:Chapter 2'));
  [x, y] = await linkPos('site');
  await p.mouse.click(x, y); await wait(100);
  check('A web link opens in the browser', (await ev(() => hostLog.links)).includes('web:https://example.com'));
  const plain = await ev(() => { const l = [...q('#lines').querySelectorAll('.line')].find((n) => n.textContent.startsWith('Intro')); const r = l.getBoundingClientRect(); return [r.left + 6, r.top + r.height / 2]; });
  await p.mouse.click(plain[0], plain[1]); await wait(100);
  check('Clicking text elsewhere puts the holder down and places the caret', !(await ev(() => q('#holder').classList.contains('open'))) && (await ev(() => surface.selection().head)) <= 1);
}

// A theme's inherited styles do not reach the page
{
  const geo = () => ev(() => JSON.stringify(['#lines .line', '#hint', '#hint span', '#page'].map((s) => { const n = q(s), r = n.getBoundingClientRect(), c = getComputedStyle(n); return [r.left, r.top, r.width, r.height, c.color, c.font, c.letterSpacing, c.direction]; })));
  await ev(() => { surface.load('Plain text here'); }); await wait(100);
  const before = await geo();
  await ev(() => { document.body.style.cssText += ';color:#eee;color-scheme:dark;direction:rtl;font:italic 700 23px/3 Georgia;letter-spacing:3px;word-spacing:9px;text-align:right;text-transform:uppercase;text-indent:20px;white-space:nowrap'; }); await wait(200);
  check('A theme\'s inherited styles do not reach the page', (await geo()) === before);
  await ev(() => { for (const k of ['color', 'color-scheme', 'direction', 'font', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'text-indent', 'white-space']) document.body.style.removeProperty(k); });
}

// Suggestions while a [[link]] is typed
{
  const open = () => ev(() => q('#suggest').classList.contains('open'));
  const rows = () => ev(() => [...q('#suggest').querySelectorAll('.item .name')].map((n) => n.textContent));
  const text = () => ev(() => surface.text());
  const fresh = async (t, at) => { await ev((t, at) => { surface.load(t); surface.select(at ?? t.length); surface.focus(); }, t, at); await wait(80); };
  const type = async (t) => { await p.keyboard.type(t); await wait(60); };
  await fresh('See ');
  await type('[');
  check('One bracket lists nothing', !(await open()));
  await type('[');
  check('[[ lists notes', await open() && (await rows()).length === 23);
  const geo = await ev(() => { const r = q('#suggest').getBoundingClientRect(), b = document.getElementById('pane').getBoundingClientRect(), l = [...q('#lines').querySelectorAll('.line')].find((n) => n.textContent.startsWith('See')).getBoundingClientRect();
    return { inside: r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom, clear: r.top >= l.bottom || r.bottom <= l.top }; });
  check('The list is inside the pane and clear of the typing line', geo.inside && geo.clear, JSON.stringify(geo));
  for (let i = 0; i < 12; i++) await p.keyboard.press('ArrowDown');
  check('The chosen note is announced', (await ev(() => q('#say').textContent.trim())) === 'Note 9. 13 of 23', await ev(() => q('#say').textContent));
  check('Moving down keeps the chosen note in sight', await ev(() => { const s = q('#suggest').getBoundingClientRect(), r = q('#suggest .item.sel').getBoundingClientRect(); return r.top >= s.top && r.bottom <= s.bottom && q('#suggest .item.sel .name').textContent === 'Note 9'; }));
  await type('chap');
  check('The list narrows as you type', (await rows()).join() === 'Chapter 2,Chapter 3');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await wait(60);
  check('Enter writes the chosen link', (await text()) === 'See [[Chapter 3]]' && !(await open()), await text());
  await type(' x');
  check('Typing continues after the link', (await text()) === 'See [[Chapter 3]] x' && !(await open()));
  await p.keyboard.down('Meta'); await p.keyboard.press('z'); await p.keyboard.press('z'); await p.keyboard.up('Meta'); await wait(60);
  check('Undo takes the link back to what was typed', (await text()) === 'See [[chap', await text());
  await fresh(''); await type('[[sea'); await p.keyboard.press('Tab'); await wait(60);
  check('An alias is written as the label', (await text()) === '[[Ocean|the sea]]', await text());
  await fresh(''); await p.keyboard.type('[[chapter 3'); await p.keyboard.press('Enter'); await wait(60);
  check('Enter straight after typing uses the latest letters', (await text()) === '[[Chapter 3]]', await text());
  await fresh(''); await type('[[Chapter 2#'); await p.keyboard.press('Enter'); await wait(60);
  check('# lists the headings of a note', (await text()) === '[[Chapter 2#Late]]', await text());
  await fresh(''); await type('[[Brand new');
  check('An unknown name is offered as a new note', (await ev(() => q('#suggest').textContent)) === 'Brand newnew note');
  await p.keyboard.press('Enter'); await wait(60);
  check('and is written as typed', (await text()) === '[[Brand new]]', await text());
  await fresh('[[Chapter 2|the storm]]', 9); await p.keyboard.press('Backspace'); await wait(60);
  check('Deleting does not open the list', !(await open()));
  await type('r');
  check('Typing in an existing link does', await open());
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await wait(60);
  check('and its label is kept', /^\[\[Chapter [23]\|the storm\]\]$/.test(await text()) && !(await open()), await text());
  await fresh(''); await type('[[cha');
  const exits = await ev(() => hostLog.exits);
  await p.keyboard.press('Escape'); await wait(60);
  check('Esc closes the list and nothing else', !(await open()) && (await ev(() => hostLog.exits)) === exits && (await text()) === '[[cha');
  await type('p');
  check('It stays closed for that link', !(await open()));
  await type(' [[cha');
  check('and opens for the next one', await open());
  check('Esc through the host closes it too', await ev(() => surface.escape() && !q('#suggest').classList.contains('open')));
  await fresh(''); await type('[[');
  const row = await ev(() => { const r = q('#suggest').querySelectorAll('.item')[1].getBoundingClientRect(); return [r.left + 40, r.top + 8]; });
  await p.mouse.click(row[0], row[1]); await wait(60);
  check('Clicking a note writes it and keeps the keyboard', (await text()) === '[[Chapter 3]]' && await ev(() => q('#input') === q('#input').getRootNode().activeElement), await text());
  await fresh('```\ncode '); await type('[[cha');
  check('Nothing is listed in a code block', !(await open()));
  await fresh('above\n'); await type('[[cha'); await p.keyboard.press('ArrowLeft'); await wait(60);
  check('Moving within the link keeps the list', await open());
  await p.keyboard.press('Home'); await wait(60);
  check('Leaving the link closes it', !(await open()));
}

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
