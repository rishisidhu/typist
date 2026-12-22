/*
 * The typing surface: paper, machine, lamp and sound, mounted into any element.
 *
 * The host supplies the note and settings and is told about changes:
 *   markdown         initial note, or null until load() is called
 *   settings         saved settings (merged over the defaults)
 *   embedded         true inside Obsidian: Esc returns to the editor
 *   save(markdown)   the note changed (debounced)
 *   saveSettings(s)  settings changed
 *   exit()           the writer asked to leave Typist
 */
import css from './surface.css';
import markup from './markup.html';
import { parseNote, serializeNote, EMPTY_META } from '../document.ts';
import { Doc, COLS, PAGE_LINES } from '../editor/layout.ts';
import { History, inverse } from '../editor/history.ts';
import { linkQuery } from '../editor/links.ts';

export const DEFAULTS = {
  strikeMs: 80, tapDepth: .9, glideMs: 140, rollMs: 130, typeLine: .56,
  backspace: 'fluid', fixMs: 300, fluidHoldMs: 750, inkMemory: false,
  lamp: true, lampHead: true, lampShape: 'spot', warmth: 1.1, shade: .5, spread: 140,
  sound: true, volume: .45,
  fontSize: 20, showCaret: false, pasteMs: 1000, machine: 'full',
  columns: 62,   // characters per line; 0 is as many as the window holds
};

/**
 * @param {{ mount: HTMLElement, shadow?: boolean, host?: object }} options
 * `shadow` isolates the surface's styles in a shadow root (used inside Obsidian).
 */
export function createSurface({ mount, shadow = false, host = {} }) {
  const doc = mount.ownerDocument, win = doc.defaultView;
  const rootNode = shadow ? mount.attachShadow({ mode: 'open' }) : mount;
  // Obsidian's styles.css does not reach into a shadow root, so the surface adopts its own sheet.
  const styled = shadow ? rootNode : doc, styles = new win.CSSStyleSheet();
  styles.replaceSync(css);
  styled.adoptedStyleSheets = [...styled.adoptedStyleSheets, styles];
  const el = doc.createElement('div'); el.className = 'typist';
  // Static markup bundled with the plugin; note text is only ever set as text.
  el.append(...new win.DOMParser().parseFromString(markup, 'text/html').body.childNodes);
  rootNode.append(el);
  const $ = (s) => el.querySelector(s);
  const activeEl = () => (shadow ? rootNode.activeElement : doc.activeElement);
  const W = () => el.clientWidth, H = () => el.clientHeight;
  // Listeners on the window or document are tracked so destroy() can remove them.
  const cleanups = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); };

  const EMBED = !!host.embedded;
  let hostLoaded = host.markdown != null;
  let noteMeta = EMPTY_META;
  // The page is drawn from the document model; `input` is a hidden text field that only receives
  // keys, IME composition and the clipboard, and holds the page's text for screen readers.
  const input = $('#input'), textLayer = $('#text'), textIn = $('#textIn'), linesEl = $('#lines');
  const selLayer = $('#selLayer'), caretEl = $('#caret');
  const page = $('#page'), content = $('#content'), memory = $('#memory');
  const sheetLayer = $('#sheetLayer'), sheet = $('#sheet'), below = $('#below'), dim = $('#dim'), fx = $('#fx'), memClip = $('#memClip');
  const paperClipLayers = [textLayer, fx, memClip];
  const focusInput = () => input.focus({ preventScroll: true });
  let ms = new Doc(), sel = { anchor: 0, head: 0 };
  const hist = new History();
  const selFrom = () => Math.min(sel.anchor, sel.head), selTo = () => Math.max(sel.anchor, sel.head);
  const panel = $('#panel'), lamp = $('#lamp'), bar = $('#typebar'), tguide = $('#tguide'), machine = $('#machine');
  const toastEl = $('#toast');

  /* ---------------- settings ---------------- */
  // Animations follow the system's "Reduce motion" setting; there is no setting of our own.
  const motionQuery = win.matchMedia('(prefers-reduced-motion: reduce)');
  let motion = !motionQuery.matches;
  on(motionQuery, 'change', () => { motion = !motionQuery.matches; });
  const defaults = DEFAULTS;
  /** The defaults with saved values over them. Settings that no longer exist are dropped. */
  function readSettings(saved) {
    const s = { ...defaults };
    for (const k of Object.keys(defaults)) if (saved?.[k] !== undefined) s[k] = saved[k];
    // The former Day and Night lights have no switch any more: back to the standard light.
    const light = [s.warmth, s.shade, s.spread].join();
    if (light === '0.8,0.12,170' || light === '1.4,0.82,110') for (const k of ['warmth', 'shade', 'spread']) s[k] = defaults[k];
    return s;
  }
  let S = readSettings(host.settings);
  const saveSettings = () => host.saveSettings?.({ ...S });
  /* Focus mode leaves only the paper. It is never saved and never changes a setting: these two
     read the settings through it, so leaving focus mode restores exactly what was there. */
  let focus = false;
  const machineNow = () => (focus ? 'focus' : S.machine);
  const eraserNow = () => (focus ? 'vanish' : S.backspace);

  const SCHEMA = [
    ['sec', 'Typebar & carriage'],
    ['strikeMs', 'Tap duration', 40, 220, 5, 'ms'],
    ['tapDepth', 'Tap travel', .3, 1.6, .05, '× line'],
    ['glideMs', 'Type guide glide', 0, 400, 10, 'ms'],
    ['rollMs', 'Paper advance (line feed)', 0, 400, 10, 'ms'],
    ['typeLine', 'Typing line height', .45, .8, .01, '× screen'],
    ['sec', 'Corrections'],
    ['backspace', 'Backspace', [['fluid', 'Correction fluid'], ['vanish', 'Vanishing ink']]],
    ['fixMs', 'Correction duration', 120, 800, 10, 'ms'],
    ['fluidHoldMs', 'White-out stays for', 0, 4000, 100, 'ms'],
    ['inkMemory', 'Ink memory (white-out stays faintly)'],
    ['sec', 'Lamp'],
    ['lamp', 'Lighting'],
    ['lampHead', 'Show lamp fixture'],
    ['lampShape', 'Lamp', [['spot', 'Focus (pool on the typing line)'], ['wide', 'Even (tube light)']]],
    ['warmth', 'Light intensity', 0, 1.6, .01, ''],
    ['shade', 'Room darkness', 0, .92, .01, ''],
    ['spread', 'Cone width', 60, 240, 1, 'vw'],
    ['sec', 'Sound'],
    ['sound', 'Key sounds'],
    ['volume', 'Volume', 0, 1, .01, ''],
    ['sec', 'Page'],
    ['fontSize', 'Type size', 14, 30, 1, 'px'],
    ['machine', 'Machine', [['full', 'Full'], ['roller', 'Roller only'], ['paper', 'Paper only']]],
    ['showCaret', 'Show text caret'],
    ['pasteMs', 'Paste types out over', 0, 3000, 50, 'ms'],
  ];

  /** A new element with properties and children. */
  function make(tag, props = {}, ...children) {
    const x = Object.assign(doc.createElement(tag), props);
    x.append(...children);
    return x;
  }
  function buildPanel() {
    panel.replaceChildren(make('h2', { textContent: 'Typist · fine-tuning' }),
      make('p', { className: 'sub', textContent: 'Left knob: pages · right knob: settings · lever: new page · lamp: light' }));
    for (const item of SCHEMA) {
      if (item[0] === 'sec') { panel.append(make('div', { className: 'sec', textContent: item[1] })); continue; }
      const [k, label, a, b, step, unit] = item;
      const row = make('label', { className: 'row' }, make('span', { textContent: label }));
      if (Array.isArray(a)) {
        const sel = make('select', {}, ...a.map(([value, textContent]) => make('option', { value, textContent })));
        row.append(sel); sel.value = S[k];
        sel.onchange = () => { S[k] = sel.value; commit(); };
      } else if (typeof defaults[k] === 'boolean') {
        const cb = make('input', { type: 'checkbox', checked: S[k] });
        row.append(cb);
        cb.onchange = () => { S[k] = cb.checked; commit(); };
      } else {
        const v = make('span', { className: 'val' }), r = make('input', { type: 'range', min: a, max: b, step });
        row.append(v, r);
        const show = () => v.textContent = (step < 1 ? (+S[k]).toFixed(2) : S[k]) + (unit ? ' ' + unit : '');
        r.value = S[k]; show();
        r.oninput = () => { S[k] = +r.value; show(); commit(); };
      }
      panel.appendChild(row);
    }
    const btns = doc.createElement('div'); btns.className = 'btns';
    const btn = (t, fn) => { const x = doc.createElement('button'); x.textContent = t; x.onclick = fn; btns.appendChild(x); };
    btn('Clear ink memory', () => { memory.replaceChildren(); focusInput(); });
    btn('Reset settings', () => { S = { ...defaults }; commit(); buildPanel(); });
    btn('New page', () => { panel.classList.remove('open'); focusInput(); newPage(); });
    panel.appendChild(btns);
  }
  function commit() { saveSettings(); apply(); }

  let toastTimer = 0;
  /** Tell a screen reader something the page cannot show it. The same message twice is said twice. */
  const sayEl = $('#say');
  function say(msg) { sayEl.textContent = sayEl.textContent === msg ? msg + '\u00a0' : msg; }
  function toast(msg) {
    say(msg);
    toastEl.textContent = msg; toastEl.classList.add('on');
    win.clearTimeout(toastTimer); toastTimer = win.setTimeout(() => toastEl.classList.remove('on'), 1400);
  }

  /* ---------------- geometry ----------------
     Positions on the paper are in pixels from the top left of the page box. Line n of the
     document sits at PAD + n * LH (the typing line is PAD below the top of the screen when the
     paper is rolled to the start) and column c at PADL + c * CW. */
  let LH = 32, CW = 12, PAD = 0, PADL = 0, TYPE_Y = 0, ROLLER_Y = 0, FS = 20;
  const CH_RATIO = .6;                          // monospace advance width / font size
  const COLS_WITH_MARGINS = COLS + 12;          // a standard page, as the copy holder shows it
  const FS_MIN = 14, FS_MAX = 30, FS_FLOOR = 8;
  const COLS_MIN = 30, BORDER = 6, BORDER_MIN = 4;   // columns: shortest line, blank border and the least it can be
  /* Letter size and line length are separate. The type is always the size chosen; in a window too
     small for the line, the line gets shorter. (Only a window that cannot hold even the shortest
     line shrinks the type.) */
  /** Width the paper may take, leaving room for the ends of the roller and its lever. The same for
      every machine setting, so switching between them never wraps the text differently. */
  const pageRoom = () => Math.min(W() * .94, W() - 130);
  const typeSize = () => Math.max(FS_FLOOR, Math.min(S.fontSize, Math.floor(pageRoom() / ((COLS_MIN + 2 * BORDER_MIN) * CH_RATIO))));
  const roomCols = () => Math.floor(pageRoom() / (typeSize() * CH_RATIO) + .01);
  /** The longest line the window holds: the borders at their narrowest. */
  const maxCols = () => Math.max(COLS_MIN, roomCols() - 2 * BORDER_MIN);
  /** Letters a line now: as many as asked for, or as the window holds. */
  const pageCols = () => Math.min(S.columns || Infinity, maxCols());
  /** The blank border each side: the standard one until the paper reaches the window's edge. */
  const border = () => Math.max(BORDER_MIN, Math.min(BORDER, (roomCols() - pageCols()) / 2));
  function apply() {
    const root = el.style;
    root.setProperty('--cone', Math.min(1, S.warmth));
    root.setProperty('--hot', Math.max(0, Math.min(1, (S.warmth - .4) / 1.2)));
    root.setProperty('--shade', S.shade);
    root.setProperty('--spread', S.spread);
    FS = typeSize();
    root.setProperty('--fs', FS + 'px');
    // The beam is sized for a page that fills about 60% of the window width. In a narrower
    // window (such as an Obsidian pane) it widens with the page so the edges stay lit.
    const cols = pageCols();
    if (cols !== ms.cols) { ms.cols = cols; memory.replaceChildren(); }   // the letters moved, so white-out marks no longer fit
    root.setProperty('--cols', cols);
    root.setProperty('--paper-cols', cols + 2 * border());
    const pageW = (cols + 2 * border()) * FS * CH_RATIO;
    root.setProperty('--bu', Math.max(W() / 100, pageW / 60).toFixed(2) + 'px');
    LH = Math.round(FS * 1.6);
    root.setProperty('--lh', LH + 'px');
    measureCW();
    // the typing line is fixed on screen; the roller sits right under it
    TYPE_Y = Math.round(H() * S.typeLine);   // at eye level, and the same for every machine setting
    PAD = TYPE_Y;
    ROLLER_Y = TYPE_Y + LH + 3;
    root.setProperty('--roller-top', ROLLER_Y + 'px');
    root.setProperty('--pool-y', Math.round(TYPE_Y + LH * .5) + 'px');
    const cl = el.classList;
    cl.toggle('show-caret', S.showCaret);
    cl.toggle('no-lamp', !S.lamp || focus);
    cl.toggle('no-lamp-head', !S.lampHead);
    cl.toggle('lamp-wide', S.lampShape === 'wide');
    cl.toggle('machine-roller', machineNow() === 'roller');
    cl.toggle('machine-paper', machineNow() === 'paper');
    cl.toggle('focus-mode', focus);
    // Paper only: the sheet spans the whole screen and the text block is centred on it.
    if (machineNow() === 'paper') {
      PADL = Math.max(0, (page.clientWidth - ms.cols * CW) / 2);
    } else PADL = CW * border();
    sheet.style.setProperty('--side', PADL + 'px');
    renderSizer();
    renderRuler();
    if (master) master.gain.value = S.volume;
    lineKeys.fill(null);   // geometry changed: draw every line again
    if (suggestOpen()) placeSuggest();
    if (held) { const pg = held.page; showHeld(held.info); if (held.doc) { held.page = Math.min(pg, held.pages.length - 1); drawHeld(); } }
    layoutSheet();
    updateCaret({ instant: true });
    syncInput();
  }
  function layoutSheet() { paginate(); applyPage(); }

  /** Advance width of one column, measured from the font actually in use. */
  const probe = doc.createElement('span');
  probe.className = 'probe'; probe.textContent = 'M'.repeat(100);
  textLayer.appendChild(probe);
  function measureCW() {
    const w = probe.getBoundingClientRect().width / 100;
    CW = w > 0 ? w : FS * CH_RATIO;
    el.style.setProperty('--cw', CW + 'px');
  }
  /** Pixel box of a laid out character. */
  const px = (b) => ({ ch: b.ch, left: PADL + b.col * CW, top: PAD + b.line * LH, width: b.width * CW, line: b.line });

  /* ---------------- sound (synthesised, no assets) ---------------- */
  // Each sound is built from short filtered noise bursts and sine partials,
  // sent through a small synthetic reverb. No low-frequency components.
  let ac = null, master = null, dry = null, noiseBuf = null;
  function audio() {
    if (!S.sound) return null;
    makeAudio();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  /** Building the audio graph takes tens of milliseconds, so it is done once, away from any keystroke. */
  function makeAudio() {
    if (!ac) {
      ac = new (win.AudioContext || win.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = S.volume; master.connect(ac.destination);
      const n = ac.sampleRate; noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      // Synthetic impulse response: exponentially decaying noise, 220 ms.
      const len = Math.floor(ac.sampleRate * .22), ir = ac.createBuffer(2, len, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
      const verb = ac.createConvolver(); verb.buffer = ir;
      const wet = ac.createGain(); wet.gain.value = .22;
      dry = ac.createGain(); dry.gain.value = 1;
      dry.connect(master); dry.connect(verb).connect(wet).connect(master);
    }
  }
  /** One filtered noise transient. type: 'bandpass' | 'highpass' */
  function hit(t, dur, freq, q, gain, type = 'bandpass') {
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .0015);
    g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    s.connect(f).connect(g).connect(dry); s.start(t, Math.random() * .8); s.stop(t + dur + .02);
  }
  /** A short ringing metal partial (type slug, vanishing ink). */
  function ring(t, freq, dur, gain) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    o.connect(g).connect(dry); o.start(t); o.stop(t + dur + .02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sfx = {
    key() { if (!audio()) return; const t = ac.currentTime;
      hit(t, .006, 6500, .7, .55, 'highpass');                 // the slug's sharp crack on the platen
      hit(t, .03, rnd(2100, 2800), 4, 1.0);                     // metallic clack
      hit(t + .002, .045, rnd(950, 1250), 2.5, .35);            // body of the typebar
      ring(t, rnd(3300, 3900), .03, .025);
      hit(t + rnd(.032, .042), .008, 4300, 6, .28); },          // escapement tick (carriage steps)
    space() { if (!audio()) return; const t = ac.currentTime;
      hit(t, .025, 1500, 1.8, .45);                             // spacebar: no strike, just the mechanism
      hit(t + .02, .008, 4300, 6, .3); },
    soft() { if (!audio()) return; const t = ac.currentTime;   // backspace: the carriage steps back
      hit(t, .012, 3600, 5, .35); hit(t + .018, .02, 1800, 3, .2); },
    ret() { if (!audio()) return; const t = ac.currentTime;     // carriage return: ratchet zip, then the stop
      for (let i = 0; i < 10; i++) hit(t + i * .016, .007, rnd(3800, 4600), 6, .22);
      hit(t + .18, .05, 1700, 3, .8); hit(t + .18, .008, 6000, .7, .4, 'highpass'); },
    ratchet() { if (!audio()) return; const t = ac.currentTime;
      hit(t, .007, 4200, 6, .25); hit(t + .028, .007, 3900, 6, .18); },
    lamp() { if (!audio()) return; const t = ac.currentTime;
      hit(t, .006, 6000, .7, .4, 'highpass'); hit(t, .02, 2400, 3, .5); },
    shimmer() { if (!audio()) return; const t = ac.currentTime;
      ring(t, rnd(1700, 2000), .28, .03); ring(t + .05, rnd(2500, 2800), .25, .02); },
    feed() { if (!audio()) return; const t = ac.currentTime;
      for (let i = 0; i < 26; i++) hit(t + i * .022, .007, rnd(3600, 4400), 6, .2); },
  };

  /* ---------------- paper roll: the caret line always sits on the roller ---------------- */
  let roll = null, mouseDown = false, scrollY = 0;
  /** Where the paper should be for a caret line at `lineTopPx`. */
  function scrollFor(lineTopPx) {
    return focus ? focusScroll(lineTopPx) : Math.max(0, lineTopPx - TYPE_Y);
  }
  /* In focus mode the sheet lies still and the caret moves across it. A page that fits is centred.
     A taller one shows from its top, and when the caret nears the bottom of the screen the sheet
     slides up by a third of the screen (down again when the caret goes above the top), never line
     by line. `focusY` is where it was last put. */
  let focusY = null;
  const FOCUS_SLIDE_MS = 320;
  function focusScroll(lineTopPx) {
    const full = (PAGE_LINES + 4.4) * LH, sheetTop = PAD + (pages[curPage][0] - 2.2) * LH;
    const gap = Math.max(16, Math.round(LH * .75));
    if (full + 2 * gap <= H()) return (focusY = sheetTop - Math.round((H() - full) / 2));
    const lo = sheetTop - gap, hi = sheetTop + full + gap - H(), step = Math.max(LH, Math.round(H() / 3)), zone = LH * 2;
    const clamp = (v) => Math.max(lo, Math.min(hi, v));
    let y = clamp(focusY ?? lo);
    while (lineTopPx + LH - y > H() - zone && y < hi) y = clamp(y + step);
    while (lineTopPx - y < zone && y > lo) y = clamp(y - step);
    return (focusY = y);
  }
  /** Where the caret line is on screen once the paper has moved there. */
  const caretScreenY = () => (focus ? caretPos.top - (focusY ?? scrollY) : Math.min(caretPos.top, TYPE_Y));
  function rollTo(lineTopPx, dur) {
    const target = scrollFor(lineTopPx);
    if (roll) win.cancelAnimationFrame(roll.raf);
    if (!motion || dur <= 0 || Math.abs(target - scrollY) < 1) { roll = null; setScroll(target); return; }
    const from = scrollY, t0 = win.performance.now();
    roll = { raf: 0 };
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur), e = 1 - (1 - t) ** 3;
      setScroll(from + (target - from) * e);
      if (t < 1) roll.raf = win.requestAnimationFrame(step); else roll = null;
    };
    roll.raf = win.requestAnimationFrame(step);
  }
  function setScroll(y) { scrollY = y; syncLayers(); }
  function syncLayers() {
    const y = scrollY, t = `translateY(${-y}px)`;
    content.style.transform = t; memory.style.transform = t; sheetLayer.style.transform = t; textIn.style.transform = t;
    // Only the current page is visible: clip text and effects to its lines.
    const [start, end] = pages[curPage] || [0, 1];
    const top = PAD + start * LH - y;   // the top margin stays blank
    const last = curPage === pages.length - 1;
    for (const layer of paperClipLayers) {
      const bottom = last ? -60 : layer.offsetHeight - (PAD + end * LH - y);
      layer.style.clipPath = `inset(${top}px -60px ${bottom}px -60px)`;
    }
    fitSheet();
  }
  /** Cut the sheet where it wraps behind the roller (paper-only mode has no roller). */
  function fitSheet() {
    const [start, end] = pages[curPage] || [0, 1];
    const sheetTop = PAD + (start - 2.2) * LH, full = (PAGE_LINES + 4.4) * LH;
    const behindRoller = ROLLER_Y + 10 + scrollY - sheetTop;
    // Nothing hides the area below a slim roller, so there the paper reaches down under the lines that
    // follow the typing line, with a margin that opens as they come out. Both lie in the shade.
    const after = machineNow() === 'roller' ? Math.max(0, PAD + end * LH - scrollY - (TYPE_Y + LH)) : 0;
    const hang = after ? after + Math.min(after, LH * 1.5) : 0;
    const height = Math.max(0, Math.min(full, Math.max(behindRoller, TYPE_Y + LH + hang + scrollY - sheetTop)));
    sheet.style.height = (machineNow() === 'paper' ? full + 4000 + H() : focus ? full : height) + 'px';
    below.style.height = (after ? Math.max(0, sheetTop + height - scrollY - ROLLER_Y) : 0) + 'px';
    dim.style.opacity = String(Math.min(1, after / (LH * 3)));
  }

  /* ---------------- type guide + caret ---------------- */
  let caretPos = { left: 0, top: 0, line: 0 }, saidPage = -1;
  // The desk in front of the paper (Paper only) lies in the same lamp light as the rest of the room.
  $('#slot').appendChild($('#lightIn').cloneNode(true));
  const pageLeft = () => page.getBoundingClientRect().left - el.getBoundingClientRect().left;
  function moveGuide(left, ms) {
    tguide.style.transitionDuration = ms + 'ms';
    tguide.style.transform = `translate(${pageLeft() + left + CW / 2 - tguide.offsetWidth / 2}px, ${ROLLER_Y - 4}px)`;
  }
  function caretAt(offset) {
    const p = ms.posOf(offset);
    return { left: PADL + p.col * CW, top: PAD + p.line * LH, line: p.line };
  }
  /** Slide the guide to the caret and roll its line onto the roller. */
  function updateCaret({ fast = false, instant = false, holdGuide = false, noRoll = false } = {}) {
    // The caret's paragraph is shown as typed. It switches when the caret settles in another one
    // (not during a drag, so the text does not reflow under the pointer).
    if (!mouseDown && !composing && ms.setLive(ms.paraAt(sel.head))) { paginate(); render(); }
    const caret = caretAt(sel.head);
    const lineChanged = caret.top !== caretPos.top;
    caretPos = caret;
    const p = pageOfLine(caret.line);
    if (p !== saidPage) { if (saidPage >= 0) say(`Page ${p + 1} of ${pages.length}`); saidPage = p; }
    // While a page turn is running nothing else moves the paper; the turn settles on the final caret.
    let startedTurn = turning;
    if (p !== curPage && !turning) {
      if (instant || !motion) { curPage = p; applyPage(); }
      else { turnPage(p > curPage ? 1 : -1); startedTurn = true; }
    }
    if (!holdGuide) moveGuide(caret.left, instant ? 0 : fast ? Math.min(55, S.glideMs) : S.glideMs);
    if (!noRoll && !startedTurn) {
      // the live line is always the one sitting on the roller
      if (instant) rollTo(caret.top, 0);
      else if (lineChanged || Math.abs(scrollY - scrollFor(caret.top)) > 1) rollTo(caret.top, focus ? FOCUS_SLIDE_MS : S.rollMs);
    }
    renderCaret();
    return caret;
  }
  /** The drawn caret (optional) and the hidden input, which sits at the caret so IME windows open there. */
  function renderCaret() {
    const c = caretPos;
    caretEl.style.transform = `translate(${c.left - 1}px, ${c.top}px)`;
    caretEl.classList.toggle('on', selFrom() === selTo() && !composition);
    caretEl.getAnimations().forEach((a) => { a.currentTime = 0; });   // blink restarts on every move
    input.style.transform = `translate(${c.left}px, ${caretScreenY()}px)`;
  }

  /* ---------------- turning the roller (trackpad / wheel) ----------------
     The page never scrolls on its own: scrolling moves the cursor line by line,
     and the paper rolls so the live line stays on the roller. */
  let wheelAcc = 0, goalCol = null;
  function moveLines(n) {
    const here = ms.posOf(sel.head);
    if (goalCol == null) goalCol = here.col;          // keep the column across several lines
    const line = Math.max(0, Math.min(ms.lineCount - 1, here.line + n));
    if (line === here.line) return;
    const target = ms.offsetAt(line, goalCol);
    setSel(target, target, { keepGoal: true });
    sfx.ratchet();
  }
  let wheelQuietUntil = 0;
  el.addEventListener('wheel', (e) => {
    if (panel.contains(e.target) || el.querySelector('.overlay.open')) return;
    e.preventDefault();
    // Ignore scrolling during a page turn and for a fixed moment after it (trackpad momentum).
    // The window is never extended by further events, so continued scrolling resumes on its own.
    if (turning || win.performance.now() < wheelQuietUntil) { wheelAcc = 0; return; }
    wheelAcc += e.deltaMode === 1 ? e.deltaY * LH : e.deltaY;
    const step = LH * 1.25;
    let n = 0;
    while (wheelAcc >= step) { wheelAcc -= step; n++; }
    while (wheelAcc <= -step) { wheelAcc += step; n--; }
    if (n) moveLines(n);
  }, { passive: false });
  let guideTimer = 0;
  function guideAfter(ms) {
    win.clearTimeout(guideTimer);
    guideTimer = win.setTimeout(() => moveGuide(caretPos.left, Math.min(70, S.glideMs)), ms);
  }

  /* ---------------- effects ---------------- */
  let lastKey = '';

  /* ---------------- the keyboard ---------------- */
  const KB_ROWS = [
    [['Digit1', '1'], ['Digit2', '2'], ['Digit3', '3'], ['Digit4', '4'], ['Digit5', '5'], ['Digit6', '6'],
     ['Digit7', '7'], ['Digit8', '8'], ['Digit9', '9'], ['Digit0', '0'], ['Minus', '-'], ['Backspace', '⌫', 'wide']],
    [['KeyQ', 'Q'], ['KeyW', 'W'], ['KeyE', 'E'], ['KeyR', 'R'], ['KeyT', 'T'], ['KeyY', 'Y'],
     ['KeyU', 'U'], ['KeyI', 'I'], ['KeyO', 'O'], ['KeyP', 'P'], ['Equal', '=']],
    [['KeyA', 'A'], ['KeyS', 'S'], ['KeyD', 'D'], ['KeyF', 'F'], ['KeyG', 'G'], ['KeyH', 'H'],
     ['KeyJ', 'J'], ['KeyK', 'K'], ['KeyL', 'L'], ['Semicolon', ';'], ['Quote', '’'], ['Enter', '↵', 'wide']],
    [['ShiftLeft', '⇧', 'wide'], ['KeyZ', 'Z'], ['KeyX', 'X'], ['KeyC', 'C'], ['KeyV', 'V'], ['KeyB', 'B'],
     ['KeyN', 'N'], ['KeyM', 'M'], ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['ShiftRight', '⇧', 'wide']],
    [['Space', '', 'space']],
  ];
  const keyEls = {};
  (function buildKeyboard() {
    const kb = $('#kb');
    for (const row of KB_ROWS) {
      const r = doc.createElement('div'); r.className = 'row';
      for (const [code, label, cls] of row) {
        const k = doc.createElement('div'); k.className = 'key' + (cls ? ' ' + cls : '');
        k.textContent = label; keyEls[code] = k; r.appendChild(k);
      }
      kb.appendChild(r);
    }
  })();
  // Character to physical key code (and shift state). Used to animate keys during paste.
  const CHAR_CODE = {};
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') { CHAR_CODE[ch] = ['Key' + ch.toUpperCase()]; CHAR_CODE[ch.toUpperCase()] = ['Key' + ch.toUpperCase(), 1]; }
  '1234567890'.split('').forEach((d, i) => { CHAR_CODE[d] = ['Digit' + d]; CHAR_CODE['!@#$%^&*()'[i]] = ['Digit' + d, 1]; });
  Object.assign(CHAR_CODE, { ' ': ['Space'], '\n': ['Enter'], '-': ['Minus'], '_': ['Minus', 1], '=': ['Equal'], '+': ['Equal', 1],
    ';': ['Semicolon'], ':': ['Semicolon', 1], "'": ['Quote'], '"': ['Quote', 1], ',': ['Comma'], '<': ['Comma', 1],
    '.': ['Period'], '>': ['Period', 1], '/': ['Slash'], '?': ['Slash', 1] });
  const pressedAt = {};
  function keyDown(code) {
    const k = keyEls[code]; if (!k) return;
    k.classList.add('down'); pressedAt[code] = win.performance.now();
  }
  function keyUp(code) {
    const k = keyEls[code]; if (!k) return;
    const held = win.performance.now() - (pressedAt[code] || 0);
    win.setTimeout(() => k.classList.remove('down'), Math.max(0, 70 - held));   // a tap is always visible
  }
  function tapKey(code) { keyDown(code); keyUp(code); }
  function tapChar(ch) {
    const m = CHAR_CODE[ch]; if (!m) return;
    tapKey(m[0]); if (m[1]) tapKey('ShiftLeft');
  }

  function ghost(text, left, top, cls = '', parent = content) {
    const g = doc.createElement('span');
    g.className = 'ghost ' + cls; g.textContent = text;
    Object.assign(g.style, { left: left + 'px', top: top + 'px', height: LH + 'px', lineHeight: LH + 'px', fontSize: FS + 'px' });
    parent.appendChild(g);
    return g;
  }

  /** A single straight tap: the type slug pops up from behind the roller onto char box c and drops back. */
  function flick(c, duration, white = false) {
    const r = page.getBoundingClientRect(), box = el.getBoundingClientRect();
    const cx = r.left - box.left + c.left + c.width / 2;
    const hitTop = r.top - box.top + c.top - scrollY + LH * .5 - 7;  // slug centred on the letter at impact
    const len = ROLLER_Y + (machineNow() === 'roller' ? 18 : 40) - hitTop;   // bar foot stays hidden in the machine
    const travel = Math.min(LH * S.tapDepth, ROLLER_Y - hitTop + 8);  // at rest the slug is just behind the roller
    bar.getAnimations().forEach((a) => a.cancel());   // a new key always wins: no backlog
    bar.classList.toggle('white', white);
    Object.assign(bar.style, { left: (cx - 1.5) + 'px', top: hitTop + 'px', height: len + 'px' });
    bar.animate([
      { transform: `translateY(${travel}px)`, opacity: 1, easing: 'cubic-bezier(.3,.9,.4,1)' },
      { transform: 'translateY(0)', opacity: 1, offset: .38 },
      { transform: 'translateY(0)', opacity: 1, offset: .5, easing: 'cubic-bezier(.5,0,.9,.5)' },
      { transform: `translateY(${travel}px)`, opacity: 1, offset: .999 },
      { transform: `translateY(${travel}px)`, opacity: 0 },
    ], { duration, easing: 'linear' });
  }

  function strike(c) {
    if (!motion || focus) return;   // in focus mode there is no typebar: letters simply appear
    moveGuide(c.left, Math.min(40, S.glideMs));          // guide is already here in normal typing
    flick(c, S.strikeMs);
    const g = ghost(c.ch, c.left, c.top, 'stamp');      // darker copy of the glyph, faded out after impact
    g.animate([
      { opacity: 0, transform: 'scale(1.12)' },
      { opacity: 1, transform: 'scale(1.04)', offset: .12 },
      { opacity: 0, transform: 'scale(1)' },
    ], { duration: 200, delay: S.strikeMs * .42, fill: 'both' }).onfinish = () => g.remove();
    guideAfter(S.strikeMs * .75);
  }

  /** Group removed chars into one segment per visual line. */
  function segments(chars) {
    const out = [];
    for (const c of chars) {
      if (c.ch === '\n') continue;
      let seg = out.find((s) => s.top === c.top);
      if (!seg) { seg = { top: c.top, left: c.left, right: c.left + c.width, chars: [] }; out.push(seg); }
      seg.left = Math.min(seg.left, c.left); seg.right = Math.max(seg.right, c.left + c.width);
      seg.chars.push(c);
    }
    for (const s of out) { s.chars.sort((x, y) => x.left - y.left); s.text = s.chars.map((c) => c.ch).join(''); }
    return out.filter((s) => s.text.trim() !== '');
  }

  /** `linger` is false when text follows on the same line: it will slide into the gap at once. */
  function correction(chars, linger) {
    if (!motion) return false;
    const segs = segments(chars);
    if (!segs.length) return false;
    if (eraserNow() === 'vanish') { vanish(segs); return false; }
    fluid(segs, linger); return true;
  }

  /** Remove dried white-out marks; used when an edit makes text reflow under them. */
  function clearWhiteOut() {
    for (const el of [...memory.children]) {
      el.getAnimations().forEach((x) => x.cancel());
      el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 160, fill: 'forwards' })
        .onfinish = () => el.remove();
    }
  }

  function fluid(segs, linger = true) {
    const T = S.fixMs;
    // the typebar comes up with a white applicator and dabs the last letter touched
    const last = segs[segs.length - 1], lc = last.chars[last.chars.length - 1];
    moveGuide(lc.left, Math.min(60, S.glideMs));
    flick(lc, T * .7, true);
    const cover = T * .7 * .38;                         // moment the applicator touches the paper

    for (const s of segs) {
      const left = s.chars[0].left;
      const ink = ghost(s.text, left, s.top);
      ink.animate([{ opacity: 1 }, { opacity: 1, offset: .98 }, { opacity: 0 }], { duration: cover + 90, fill: 'forwards' })
        .onfinish = () => ink.remove();
      // White-out in the shape of the letters: painted on above the text, then moved
      // below the text layer so new typing in the same spot appears on top of it.
      const wo = ghost(s.text, left, s.top, 'fluid');
      const keep = S.inkMemory ? .5 : 0;
      const hold = linger ? S.fluidHoldMs : 0, fade = linger ? 600 : 260;
      wo.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
        { duration: 110, delay: Math.max(0, cover - 20), easing: 'ease-out', fill: 'both' }).onfinish = () => {
        wo.getAnimations().forEach((x) => x.cancel());
        memory.appendChild(wo);
        const keepHere = linger ? keep : 0;
        wo.animate([{ opacity: 1 }, { opacity: 1, offset: hold / (hold + fade) }, { opacity: keepHere }],
          { duration: hold + fade, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => {
          if (!keepHere) return wo.remove();
          wo.getAnimations().forEach((x) => x.cancel()); wo.style.opacity = keepHere;
        };
      };
    }
    guideAfter(T * .7);
  }

  function vanish(segs) {
    const T = S.fixMs + 120;
    const chars = segs.flatMap((s) => s.chars).filter((c) => c.ch.trim() !== '');
    const perChar = chars.length <= 120;
    const items = perChar ? chars.map((c) => ({ text: c.ch, left: c.left, top: c.top, width: c.width }))
                          : segs.map((s) => ({ text: s.text, left: s.chars[0].left, top: s.top, width: s.right - s.left }));
    items.reverse();   // dissolve from the end backwards, like the backspace
    let sparks = 0;
    items.forEach((it, i) => {
      const delay = Math.min(i * 14, 260);
      const g = ghost(it.text, it.left, it.top);
      g.animate([
        { opacity: 1, filter: 'blur(0)', transform: 'none', color: 'var(--ink)' },
        { opacity: .7, filter: 'blur(.6px)', transform: 'translateY(-2px)', color: '#7a6232', offset: .35 },
        { opacity: 0, filter: 'blur(4px)', transform: 'translateY(-11px) scale(1.18)', color: '#c9a24a' },
      ], { duration: T, delay, easing: 'ease-out', fill: 'both' }).onfinish = () => g.remove();
      for (let k = 0; k < 2 && sparks < 40; k++, sparks++) {
        const d = doc.createElement('div'); d.className = 'spark';
        d.style.left = (it.left + Math.random() * it.width) + 'px';
        d.style.top = (it.top + LH * (.3 + Math.random() * .4)) + 'px';
        content.appendChild(d);
        d.animate([
          { opacity: 0, transform: 'translate(0,0) scale(.6)' },
          { opacity: 1, offset: .25 },
          { opacity: 0, transform: `translate(${(Math.random() - .5) * 22}px, ${-12 - Math.random() * 22}px) scale(1)` },
        ], { duration: 520 + Math.random() * 300, delay: delay + 40, easing: 'ease-out', fill: 'both' }).onfinish = () => d.remove();
      }
    });
    sfx.shimmer();
  }

  /* ---------------- document and pages ----------------
     The manuscript is a single markdown document. Pages are derived from the layout:
     each page holds PAGE_LINES lines of 62 columns (A4, 1.5 line spacing).
     Explicit page breaks are stored as the page-break div used by Obsidian's PDF export;
     inside the editor they are a form feed character (U+000C), which renders with no width. */
  const getMarkdown = () => (hostLoaded ? serializeNote(ms.text(), noteMeta) : null);
  function saveNow() {
    win.clearTimeout(saveTimer);
    if (!hostLoaded) return;   // never overwrite a note before it has been received
    host.save?.(getMarkdown());
  }

  let pages = [[0, 1]], curPage = 0, turning = false;
  const pageOfLine = (l) => { for (let i = pages.length - 1; i > 0; i--) if (l >= pages[i][0]) return i; return 0; };
  function paginate() {
    pages = ms.pages();
    curPage = Math.min(curPage, pages.length - 1);
    fitSheet();
  }
  /** Place the sheet under the current page, number it and draw its lines. */
  function applyPage() {
    const [start] = pages[curPage];
    // In paper-only mode the sheet also extends above the page, so no desk shows at the top.
    const extra = machineNow() === 'paper' ? 4000 : 0;
    sheet.style.top = (PAD + (start - 2.2) * LH - extra) + 'px';
    sheet.style.setProperty('--sheet-extra', extra + 'px');
    sheet.dataset.page = pages.length > 1 ? String(curPage + 1) : '';
    render();
    syncLayers();
  }

  /* ---------------- drawing the page ----------------
     Only the lines of the current page are in the DOM: one element per line, rewritten only when
     its text or position changes. Plain ASCII is set as text; any other character gets a box of
     exactly its columns, so a glyph from a fallback font cannot shift the rest of the line. */
  const lineEls = [], lineKeys = [];
  const PLAIN_RE = /^[\x20-\x7e]*$/;
  /** Classes for the Markdown marks covering offset `o` of a paragraph. */
  function marksAt(marks, o) {
    let cls = '';
    for (const m of marks) if (m.from <= o && o < m.to) cls += (cls ? ' ' : '') + 'md-' + m.mark;
    return cls;
  }
  /** Draw `line` of document `d` into `node`; `cw` is the column width (the copy holder's type is smaller). */
  function drawLine(node, line, d = ms, cw = CW) {
    const r = d.line(line), t = d.slice(r.start, r.end);
    const st = d.style(r.para), live = r.para === d.live;
    // Off the typing paragraph a heading's # marks sit in the left margin, and a rule is typed across the page.
    if (!live && st.level && r.index === 0) node.dataset.margin = '#'.repeat(st.level); else delete node.dataset.margin;
    if (!live && st.block === 'rule') { node.textContent = '-'.repeat(d.cols); return; }
    if (!st.marks.length && (live || !st.hidden.length) && PLAIN_RE.test(t)) { node.textContent = t; return; }
    node.textContent = '';
    const ps = d.paraStart(r.para);
    let box = node, boxCls = '', run = '';
    const flush = () => { if (run) { box.appendChild(doc.createTextNode(run)); run = ''; } };
    for (const b of d.boxes(r.start, r.end)) {
      if (!b.width) continue;   // hidden markers, page breaks and other zero-width characters
      const cls = st.marks.length ? marksAt(st.marks, b.offset - ps) : '';
      if (cls !== boxCls) {
        flush(); boxCls = cls;
        if (cls) { box = doc.createElement('span'); box.className = cls; node.appendChild(box); } else box = node;
      }
      if (b.ch.length === 1 && PLAIN_RE.test(b.ch)) { run += b.ch; continue; }
      flush();
      const span = doc.createElement('span');
      span.className = 'cell'; span.style.width = b.width * cw + 'px';
      if (b.ch !== '\t') span.textContent = b.ch;
      box.appendChild(span);
    }
    flush();
  }
  function renderLines() {
    const [a, b] = pages[curPage];
    for (let i = 0; i < PAGE_LINES; i++) {
      let node = lineEls[i];
      if (!node) { node = lineEls[i] = doc.createElement('div'); node.className = 'line'; linesEl.appendChild(node); }
      const line = a + i;
      if (line >= b) { if (lineKeys[i] !== '') { node.textContent = ''; delete node.dataset.margin; lineKeys[i] = ''; } continue; }
      // A paragraph gets a new layout id whenever it changes or switches between typed and shown form.
      const r = ms.line(line), key = line + ':' + ms.layoutId(r.para) + ':' + r.index;
      if (key === lineKeys[i]) continue;
      lineKeys[i] = key;
      node.style.top = PAD + line * LH + 'px';
      node.style.left = PADL + r.startCol * CW + 'px';
      drawLine(node, line);
    }
  }
  /** Selection highlight, and the underline under text being composed with an input method. */
  function renderSelection() {
    selLayer.textContent = '';
    const [pa, pb] = pages[curPage];
    const mark = (from, to, cls) => {
      if (to <= from) return;
      const l0 = Math.max(pa, ms.posOf(from).line), l1 = Math.min(pb - 1, ms.posOf(to).line);
      for (let line = l0; line <= l1; line++) {
        const r = ms.line(line);
        const a = Math.max(from, r.start), b = Math.min(to, r.end);
        if (b < a || (b === a && to <= r.end)) continue;
        const colA = a === r.start ? r.startCol : ms.posOf(a).col;
        let colB = b === r.end ? Math.min(r.endCol, ms.cols) : ms.posOf(b).col;
        if (to > r.end && r.last) colB += .6;   // the line break is selected too
        const d = doc.createElement('div'); d.className = cls;
        Object.assign(d.style, { left: PADL + colA * CW + 'px', top: PAD + line * LH + 'px', width: Math.max(2, (colB - colA) * CW) + 'px' });
        selLayer.appendChild(d);
      }
    };
    mark(selFrom(), selTo(), 'sel');
    if (composition) mark(composition.from, composition.from + composition.len, 'comp');
  }
  function render() { renderLines(); renderSelection(); }

  /** The finished page lifts away and the next one rises from the roller; going back reverses it.
      Only the paper and text layers move; the lamp light stays where it is. */
  const paperLayers = () => [sheetLayer, memClip, textLayer, fx, below];
  async function turnPage(dir) {
    turning = true;
    sfx.feed();
    const fade = machineNow() === 'roller';   // only the slim roller leaves the area below the paper uncovered
    const outFrames = dir > 0
      ? [{ translate: '0 0' }, { translate: '0 -100cqh' }]
      : [{ translate: '0 0', opacity: 1 }, { translate: '0 40cqh', opacity: fade ? 0 : 1 }];
    const outs = paperLayers().map((el) => el.animate(outFrames,
      { duration: 340, easing: 'cubic-bezier(.55,0,.75,.35)', fill: 'forwards' }));
    await Promise.all(outs.map((x) => x.finished));
    curPage = pageOfLine(caretPos.line);
    applyPage(); rollTo(caretPos.top, 0);
    const from = dir < 0 ? { translate: '0 -100cqh', opacity: 1 }
      : machineNow() === 'roller' ? { translate: '0 18px', opacity: 0 }   // nothing hides the area below a slim roller
      : { translate: '0 40cqh', opacity: 1 };
    const ins = paperLayers().map((el) => el.animate([from, { translate: '0 0', opacity: 1 }],
      { duration: 460, easing: 'cubic-bezier(.2,.7,.3,1)' }));
    outs.forEach((x) => x.cancel());
    await Promise.all(ins.map((x) => x.finished));
    turning = false;
    wheelQuietUntil = win.performance.now() + 300;
    updateCaret({ instant: true });
    if (!el.querySelector('.overlay.open')) focusInput();
  }
  /** Insert an explicit page break at the cursor. */
  function newPage() {
    if (turning) return;
    const i = selTo(), before = ms.slice(0, i);
    if (!before.slice(before.lastIndexOf('\f') + 1).trim()) { toast('Already a blank page'); return; }
    focusInput();
    setSel(i);
    hist.seal();
    edit(i, i, (before[i - 1] !== '\n' ? '\n' : '') + '\f\n');
  }

  /* the page stack: ⌘O (or the left knob) */
  const sheetsOv = $('#sheets'), sheetRow = $('#sheetRow');
  let pickItems = [], pick = 0;
  const isOpen = (ov) => ov.classList.contains('open');
  const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
  /** Text and start index of every page, from a single layout pass. */
  function pageTexts() {
    return pages.map(([a, b], i) => {
      const from = ms.line(a).start, to = i === pages.length - 1 ? ms.length : ms.line(b).start;
      return { at: from, text: ms.slice(from, to).replace(/\f/g, '') };
    });
  }
  function openPicker() {
    saveNow(); closeCard(); paginate();
    pickItems = [...pageTexts(), null];
    pick = curPage;
    renderPicker();
    sheetsOv.classList.add('open'); sheetsOv.focus(); sayPick();
  }
  function closePicker() { if (!isOpen(sheetsOv)) return; sheetsOv.classList.remove('open'); focusInput(); }
  function renderPicker() {
    sheetRow.replaceChildren();
    pickItems.forEach((pg, i) => {
      const c = doc.createElement('div');
      c.className = 'sheet-card' + (pg ? ' paperish' : ' new') + (i === pick ? ' sel' : '');
      if (!pg) c.textContent = 'New page';
      else {
        const pv = doc.createElement('div'); pv.className = 'pv'; pv.textContent = pg.text;
        const meta = doc.createElement('div'); meta.className = 'meta';
        meta.textContent = `Page ${i + 1} · ${words(pg.text)} words${i === curPage ? ' · here' : ''}`;
        c.append(pv, meta);
      }
      c.addEventListener('click', () => { pick = i; choosePick(); });
      sheetRow.appendChild(c);
    });
    sheetRow.children[pick]?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }
  function sayPick() {
    const pg = pickItems[pick];
    say(pg ? `Page ${pick + 1}, ${words(pg.text)} words${pick === curPage ? ', here' : ''}` : 'New page');
  }
  function choosePick() {
    const pg = pickItems[pick];
    closePicker();
    const end = ms.length;
    if (!pg) { setSel(end); newPage(); return; }
    if (pick === curPage) return;
    const at = pick === pages.length - 1 ? end : pg.at;   // last page: continue where the text ends
    setSel(at);
  }
  function pickerKey(e) {
    e.preventDefault();
    if (e.key === 'Escape' || (mod(e) && e.code === 'KeyO')) return closePicker();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { pick = Math.min(pickItems.length - 1, pick + 1); renderPicker(); sayPick(); sfx.ratchet(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { pick = Math.max(0, pick - 1); renderPicker(); sayPick(); sfx.ratchet(); }
    else if (e.key === 'Enter' || e.key === ' ') choosePick();
  }
  sheetsOv.addEventListener('click', (e) => { if (e.target === sheetsOv || e.target === sheetRow) closePicker(); });

  /* ---------------- settings: one typed index card (⌘. or the right knob) ---------------- */
  const cardOv = $('#cardOv'), card = $('#card');
  const OPTS = [
    { label: 'Eraser', get: () => S.backspace, choices: [['fluid', 'Correction fluid'], ['vanish', 'Vanishing ink']],
      set: (v) => { S.backspace = v; } },
    { label: 'Lamp', get: () => (S.lamp ? S.lampShape : 'off'), choices: [['spot', 'Focus'], ['wide', 'Even'], ['off', 'Off']],
      set: (v) => { S.lamp = v !== 'off'; if (S.lamp) S.lampShape = v; } },
    { label: 'Sound', get: () => (!S.sound ? 'off' : S.volume < .4 ? 'soft' : 'full'), choices: [['off', 'Off'], ['soft', 'Soft'], ['full', 'Full']],
      set: (v) => { S.sound = v !== 'off'; if (v === 'soft') S.volume = .28; if (v === 'full') S.volume = .6; } },
    { label: 'White-out', get: () => (S.inkMemory ? 'keep' : 'fade'), choices: [['fade', 'Fades'], ['keep', 'Stays faintly']],
      set: (v) => { S.inkMemory = v === 'keep'; } },
    { label: 'Machine', get: () => S.machine, choices: [['full', 'Full'], ['roller', 'Roller only'], ['paper', 'Paper only']],
      set: (v) => { S.machine = v; } },
  ];
  let cardRow = 0;
  function renderCard() {
    card.replaceChildren(make('h3', { textContent: 'Settings' }));
    OPTS.forEach((o, r) => {
      const row = doc.createElement('div'); row.className = 'opt' + (r === cardRow ? ' sel' : '');
      const lbl = doc.createElement('span'); lbl.className = 'lbl'; lbl.textContent = o.label;
      const ch = doc.createElement('span');
      for (const [v, t] of o.choices) {
        const c = doc.createElement('span'); c.className = 'choice' + (o.get() === v ? ' on' : ''); c.textContent = t;
        c.addEventListener('click', () => { cardRow = r; setOpt(o, v); });
        ch.appendChild(c);
      }
      row.append(lbl, ch); card.appendChild(row);
    });
    const f = doc.createElement('div'); f.className = 'foot'; f.textContent = '↑ ↓ choose  ·  ← → change  ·  esc close';
    card.appendChild(f);
  }
  function stepButton(sign, title) {
    const x = doc.createElement('button'); x.type = 'button'; x.textContent = sign; x.title = title; x.tabIndex = -1;
    x.setAttribute('aria-label', title);
    return x;
  }
  /** Run `step` on press, repeating while the button is held, and `done` on release. */
  function hold(button, step, done) {
    button.addEventListener('mousedown', (e) => e.preventDefault());   // focus stays where it is
    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      endHold();
      step();
      const again = () => { step(); holding.timer = win.setTimeout(again, 70); };
      holding = { done, timer: win.setTimeout(again, 400) };
    });
    button.addEventListener('click', (e) => { if (e.detail === 0) { step(); done(); } });   // pressed without a pointer
  }
  let holding = null;
  function endHold() { if (!holding) return; win.clearTimeout(holding.timer); const { done } = holding; holding = null; done(); }
  for (const type of ['pointerup', 'pointercancel', 'blur']) on(win, type, endHold);
  function setOpt(o, v) { if (o.get() === v) return; o.set(v); commit(); renderCard(); sayOpt(); sfx.key(); }
  function sayOpt() { const o = OPTS[cardRow]; say(`${o.label}: ${o.choices.find(([v]) => v === o.get())?.[1] ?? ''}`); }
  function openCard() { closePicker(); cardRow = 0; renderCard(); cardOv.classList.add('open'); cardOv.focus(); sayOpt(); }
  function closeCard() { if (!isOpen(cardOv)) return; cardOv.classList.remove('open'); focusInput(); }
  function cardKey(e) {
    e.preventDefault();
    if (e.key === 'Escape' || (mod(e) && e.code === 'Period')) return closeCard();
    if (e.key === 'ArrowDown') { cardRow = (cardRow + 1) % OPTS.length; renderCard(); sayOpt(); sfx.ratchet(); }
    else if (e.key === 'ArrowUp') { cardRow = (cardRow + OPTS.length - 1) % OPTS.length; renderCard(); sayOpt(); sfx.ratchet(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const o = OPTS[cardRow], dir = e.key === 'ArrowRight' ? 1 : -1;
      const i = o.choices.findIndex(([v]) => v === o.get());
      const n = Math.max(0, Math.min(o.choices.length - 1, i + dir));
      setOpt(o, o.choices[n][0]);
    }
  }
  cardOv.addEventListener('click', (e) => { if (e.target === cardOv) closeCard(); });

  /* ---------------- editing ----------------
     Every change goes through edit(): the model changes first and the page is redrawn at once;
     effects are drawn afterwards in overlay layers. */
  let composing = false, composition = null;

  /* The hidden input mirrors the caret's page, with the same selection. A screen reader reads and
     moves through it as through any text field, and the system's copy and cut find the selection.
     `mirror` is where the mirrored text starts in the document and the selection last set. */
  const mirror = { base: 0, a: 0, b: 0 };
  function syncInput() {
    if (composing) return;
    const a = selFrom(), b = selTo();
    const [l0, l1] = pages[pageOfLine(ms.posOf(sel.head).line)] ?? [0, ms.lineCount];
    let from = ms.line(l0).start, to = ms.line(l1 - 1).end;
    if (b - a <= 2e6) { from = Math.min(from, a); to = Math.max(to, b); } else { from = a; to = a; }
    const t = ms.slice(from, to);
    if (input.value !== t) input.value = t;
    mirror.base = from; mirror.a = a - from; mirror.b = Math.min(b, to) - from;
    if (activeEl() !== input) return;
    input.setSelectionRange(mirror.a, mirror.b, sel.head < sel.anchor ? 'backward' : 'forward');
    // The input is one pixel wide at the caret: scroll its own caret there, so that input method
    // windows open in the right place.
    const before = t.slice(0, sel.head - from), row = before.lastIndexOf('\n') + 1;
    input.scrollTop = (before.split('\n').length - 1) * LH;
    input.scrollLeft = (before.length - row) * CW;
  }
  /** Follow a selection made in the input itself, by a screen reader or the system. */
  function adoptSelection() {
    if (composing || mouseDown || activeEl() !== input) return;
    const { selectionStart: a, selectionEnd: b } = input;
    if (a === mirror.a && b === mirror.b) return;
    const back = input.selectionDirection === 'backward';
    setSel(mirror.base + (back ? b : a), mirror.base + (back ? a : b));
  }

  /** Move the selection. The caret's line rolls onto the roller unless the mouse is still down. */
  function setSel(anchor, head = anchor, { keepGoal = false } = {}) {
    const clamp = (o) => Math.max(0, Math.min(ms.length, o));
    sel = { anchor: clamp(anchor), head: clamp(head) };
    if (!keepGoal) goalCol = null;
    hist.seal();
    syncInput();
    updateCaret({ noRoll: mouseDown });
    renderSelection();
    updateSuggest();
  }

  /**
   * Replace [from, to) with `text`, record it for undo and strike it onto the page.
   * kind: 'type' | 'delete' | 'paste' | 'other' (how undo groups it).
   */
  function edit(from, to, text, kind = 'other', { whiteOut = true } = {}) {
    const before = { ...sel };
    const gone = whiteOut && to > from && motion ? ms.boxes(from, to).map(px) : null;   // where the removed letters were
    const removed = ms.replace(from, to, text);
    const end = from + text.length;
    sel = { anchor: end, head: end };
    goalCol = null;
    hist.record({ from, removed, inserted: text }, before, { ...sel }, kind, win.performance.now());
    afterEdit(from, removed.length, text, gone);
    updateSuggest(kind === 'type');
  }

  function afterEdit(from, removedLen, text, gone) {
    saveText();
    paginate();
    render();
    syncInput();
    const end = from + text.length;
    let busy = false;
    // An edit with text after it on the same paragraph reflows that text, so existing
    // white-out marks would end up on the wrong letters: clear them, and don't let new
    // white-out linger where the following text slides in.
    const midLine = ms.slice(end, ms.paraRange(end)[1]).replace(/\f/g, '').length > 0;
    if (midLine) clearWhiteOut();
    if (gone) busy = correction(gone, !midLine) && !text;
    if (text) {
      const c = ms.boxes(ms.prevBoundary(end), end).map(px)[0];
      if (c && c.ch.trim() !== '') {
        strike(c); busy = true;
      }
    }
    if (!ms.length) memory.replaceChildren();
    const before = caretPos.line;
    const caret = updateCaret({ fast: text.length <= 1 && removedLen <= 1, holdGuide: busy });
    if (caret.line > before && text && !text.includes('\n')) sfx.ratchet();  // soft wrap
  }

  /** Undo and redo are instant and never animated. */
  function applyHistory(entry, back) {
    if (!entry) return;
    flushPaste();
    const c = back ? inverse(entry.change) : entry.change;
    ms.replace(c.from, c.from + c.removed.length, c.inserted);
    const s2 = back ? entry.before : entry.after;
    sel = { anchor: Math.min(s2.anchor, ms.length), head: Math.min(s2.head, ms.length) };
    goalCol = null;
    saveText(); paginate(); render(); syncInput();
    updateCaret({ instant: true });
    if (!ms.length) memory.replaceChildren();
    updateSuggest();
  }
  const undo = () => applyHistory(hist.undo(), true);
  const redo = () => applyHistory(hist.redo(), false);

  /** Insert text at the selection, replacing it. */
  function insertText(t, kind = 'type') { edit(selFrom(), selTo(), t, kind); }

  /** Backspace and Delete: the selection, or one character, word or line before or after the caret. */
  function erase(dir, unit) {
    const a = selFrom(), b = selTo();
    if (a !== b) { edit(a, b, '', 'delete'); return; }
    const h = sel.head;
    let t;
    if (dir < 0) {
      t = unit === 'word' ? ms.wordLeft(h) : unit === 'line' ? ms.line(ms.posOf(h).line).start : ms.prevBoundary(h);
      if (t === h && unit === 'line') t = ms.prevBoundary(h);
      if (t < h) edit(t, h, '', 'delete');
    } else {
      t = unit === 'word' ? ms.wordRight(h) : unit === 'line' ? lineEnd(h) : ms.nextBoundary(h);
      if (t === h && unit === 'line') t = ms.nextBoundary(h);
      if (t > h) edit(h, t, '', 'delete');
    }
  }
  /** End of the caret's visual line; on a wrapped line, before its last character so the caret stays on it. */
  function lineEnd(o) {
    const r = ms.line(ms.posOf(o).line);
    return r.last ? r.end : ms.prevBoundary(r.end);
  }

  input.addEventListener('beforeinput', (e) => {
    const t = e.inputType || '';
    if (t === 'insertCompositionText') return;   // the input method works in the hidden input; see below
    e.preventDefault();
    if (pasting) flushPaste();
    adoptSelection();   // a replacement (an accent, dictation) first selects what it replaces
    const data = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
    if (t === 'insertText' || t === 'insertReplacementText') { if (data) insertText(data.replace(/\r\n?/g, '\n')); }
    else if (t === 'insertLineBreak' || t === 'insertParagraph') insertText('\n');
    else if (t === 'historyUndo') undo();
    else if (t === 'historyRedo') redo();
    else if (t === 'deleteContentBackward') erase(-1, 'char');
    else if (t === 'deleteContentForward') erase(1, 'char');
    else if (t === 'deleteWordBackward') erase(-1, 'word');
    else if (t === 'deleteWordForward') erase(1, 'word');
    else if (t.startsWith('deleteSoftLine') || t.startsWith('deleteHardLine')) erase(t.endsWith('Backward') ? -1 : 1, 'line');
    // insertFromPaste and deleteByCut arrive as paste and cut events, handled below.
  });

  /* Input methods (and dead keys) compose in the hidden input; the text being composed is shown in
     place on the page, underlined, and becomes one edit when the composition ends. */
  input.addEventListener('compositionstart', () => {
    if (pasting) flushPaste();
    const a = selFrom(), b = selTo();
    composition = { from: a, len: 0, removed: ms.slice(a, b), before: { ...sel } };
    composing = true;
    if (b > a) { ms.replace(a, b, ''); sel = { anchor: a, head: a }; paginate(); render(); }
  });
  input.addEventListener('compositionupdate', (e) => {
    if (!composition) return;
    const t = (e.data || '').replace(/\r\n?/g, '\n');
    ms.replace(composition.from, composition.from + composition.len, t);
    composition.len = t.length;
    const end = composition.from + t.length;
    sel = { anchor: end, head: end };
    paginate(); render();
    updateCaret({ fast: true });
  });
  input.addEventListener('compositionend', (e) => {
    if (!composition) return;
    const c = composition, t = (e.data || '').replace(/\r\n?/g, '\n');
    ms.replace(c.from, c.from + c.len, t);
    composition = null; composing = false;
    const end = c.from + t.length;
    sel = { anchor: end, head: end };
    if (t || c.removed) hist.record({ from: c.from, removed: c.removed, inserted: t }, c.before, { ...sel }, 'other', win.performance.now());
    saveText(); paginate(); render(); syncInput();
    updateCaret({ fast: true, holdGuide: true });
    const last = end > c.from ? ms.boxes(ms.prevBoundary(end), end).map(px)[0] : null;
    if (last && last.ch.trim()) strike(last); else guideAfter(0);
    sfx.key();
    updateSuggest(!!t);
  });
  input.addEventListener('input', () => { if (!composing) syncInput(); });
  for (const type of ['select', 'selectionchange']) input.addEventListener(type, adoptSelection);
  input.addEventListener('focus', () => { el.classList.add('focused'); syncInput(); });
  input.addEventListener('blur', () => { el.classList.remove('focused'); closeSuggest(); });

  /* ---------------- the mouse: click, drag, double-click a word, triple-click a paragraph ---------------- */
  let dragUnit = 'char', dragOrigin = [0, 0];
  /** The caret offset under the pointer, on the current page. */
  function offsetAtPointer(e) {
    const r = page.getBoundingClientRect();
    const [a, b] = pages[curPage];
    const line = Math.max(a, Math.min(b - 1, Math.floor((e.clientY - r.top + scrollY - PAD) / LH)));
    return ms.offsetAt(line, (e.clientX - r.left - PADL) / CW);
  }
  function dragTo(o) {
    if (dragUnit === 'char') return setSel(sel.anchor, o);
    const [a, b] = dragUnit === 'word' ? ms.wordAt(o) : ms.paraRange(o);
    if (o < dragOrigin[0]) setSel(dragOrigin[1], a); else setSel(dragOrigin[0], Math.max(b, dragOrigin[1]));
  }
  /** The link under the pointer, if it is shown in typed form (on the typing paragraph a click edits it). */
  function linkAtPointer(e) {
    const r = page.getBoundingClientRect();
    const [a, b] = pages[curPage];
    const line = Math.floor((e.clientY - r.top + scrollY - PAD) / LH);
    if (line < a || line >= b) return null;
    const o = ms.charAt(line, (e.clientX - r.left - PADL) / CW);
    if (o < 0 || ms.paraAt(o) === ms.live) return null;
    return ms.linkAt(o);
  }
  textLayer.addEventListener('mousedown', (e) => {
    if (e.button !== 0) { e.preventDefault(); focusInput(); return; }
    e.preventDefault();
    focusInput();
    if (pasting) flushPaste();
    const link = e.detail === 1 && !e.shiftKey ? linkAtPointer(e) : null;
    if (link) { followLink(link, e.altKey); return; }
    if (holderOpen()) closeHolder();
    mouseDown = true;
    const o = offsetAtPointer(e);
    if (e.detail === 2 || e.detail >= 3) {
      dragUnit = e.detail === 2 ? 'word' : 'para';
      dragOrigin = dragUnit === 'word' ? ms.wordAt(o) : ms.paraRange(o);
      setSel(dragOrigin[0], dragOrigin[1]);
    } else {
      dragUnit = 'char';
      if (e.shiftKey) setSel(sel.anchor, o); else setSel(o);
    }
  });
  on(win, 'mousemove', (e) => { if (mouseDown) dragTo(offsetAtPointer(e)); });
  textLayer.addEventListener('mousemove', (e) => {
    if (!mouseDown) textLayer.classList.toggle('over-link', !!linkAtPointer(e));
  });
  // the clicked line rolls onto the roller once the button is released
  on(win, 'mouseup', () => { if (mouseDown) { mouseDown = false; win.setTimeout(() => updateCaret({}), 0); } });

  /* ---------------- suggestions while a [[link]] is typed ----------------
     Typing inside "[[" lists matching notes on a slip under the typing line. The list is looked up
     just after the key has been drawn, so a large vault does not slow typing. */
  const slip = $('#suggest');
  const suggest = { find: null, start: -1, query: null, items: [], index: 0, timer: 0, dismissed: -1 };
  const suggestOpen = () => slip.classList.contains('open');

  /** The link being typed at the caret, with offsets into the document. */
  function linkAtCaret() {
    if (sel.anchor !== sel.head || composing || ms.inFence(sel.head)) return null;
    const p = ms.paraAt(sel.head), ps = ms.paraStart(p), q = linkQuery(ms.paraText(p), sel.head - ps);
    return q && { ...q, from: ps + q.from, to: ps + q.to };
  }
  /** Called after every edit and caret move. Only typing opens the list; anything else updates or closes it. */
  function updateSuggest(typed = false) {
    if (!host.linkSuggester || (!suggest.find && !typed)) return;
    const q = linkAtCaret();
    if (!q) { closeSuggest(); suggest.dismissed = -1; return; }
    if (q.from === suggest.dismissed) return;
    if (!suggest.find || suggest.start !== q.from) { suggest.find = host.linkSuggester(); suggest.start = q.from; suggest.query = null; }
    if (!suggest.timer) suggest.timer = win.setTimeout(refreshSuggest, 0);
  }
  function refreshSuggest() {
    win.clearTimeout(suggest.timer); suggest.timer = 0;
    const q = suggest.find && linkAtCaret();
    if (!q) { closeSuggest(); return; }
    if (q.query !== suggest.query) {
      suggest.query = q.query;
      suggest.items = suggest.find(q.query);
      suggest.index = 0;
      const name = q.query.trim();
      if (!suggest.items.length && name && !name.includes('#')) suggest.items = [{ label: name, detail: 'new note', target: name }];
      renderSuggest();
    }
    slip.classList.toggle('open', suggest.items.length > 0);
    if (suggest.items.length) placeSuggest();
  }
  function renderSuggest() {
    slip.textContent = '';
    suggest.items.forEach((it, i) => {
      const row = doc.createElement('div'); row.className = 'item'; row.id = 'suggest-' + i; row.setAttribute('role', 'option');
      const name = doc.createElement('span'); name.className = 'name'; name.textContent = it.label;
      row.appendChild(name);
      if (it.detail) { const d = doc.createElement('span'); d.className = 'detail'; d.textContent = it.detail; row.appendChild(d); }
      slip.appendChild(row);
    });
    slip.scrollTop = 0;
    markSuggest();
  }
  function markSuggest() {
    const it = suggest.items[suggest.index];
    if (it) say(`${it.label}${it.detail ? ', ' + it.detail : ''}. ${suggest.index + 1} of ${suggest.items.length}`);
    [...slip.children].forEach((row, i) => {
      row.classList.toggle('sel', i === suggest.index);
      row.setAttribute('aria-selected', String(i === suggest.index));
    });
    if (suggest.items.length) input.setAttribute('aria-activedescendant', 'suggest-' + suggest.index);
  }
  /** Under the typing line, starting at the link; above the line if there is no room below. */
  function placeSuggest() {
    const box = el.getBoundingClientRect(), r = page.getBoundingClientRect();
    const at = caretAt(suggest.start), left = at.line === caretPos.line ? at.left : PADL;
    const top = r.top - box.top + caretScreenY(), h = slip.offsetHeight, w = slip.offsetWidth;
    const y = top + LH + 8 + h <= H() - 8 ? top + LH + 8 : Math.max(8, top - h - 6);
    const x = Math.max(12, Math.min(r.left - box.left + left - 28, W() - w - 12));
    slip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  function closeSuggest() {
    win.clearTimeout(suggest.timer);
    suggest.timer = 0; suggest.find = null; suggest.start = -1; suggest.query = null; suggest.items = [];
    slip.classList.remove('open');
    input.removeAttribute('aria-activedescendant');
  }
  /** Close the list and keep it closed for this link. */
  function dismissSuggest() { suggest.dismissed = suggest.start; closeSuggest(); }
  /** Write the chosen link as one undoable step, keeping a |label that is already there. */
  function acceptSuggest(i) {
    const q = linkAtCaret(), it = suggest.items[i];
    if (!q || !it) { closeSuggest(); return; }
    closeSuggest();
    const label = q.next !== 'label' && it.alias ? '|' + it.alias : '';
    hist.seal();
    if (q.next === 'label') { suggest.dismissed = q.from; edit(q.from, q.to, it.target, 'other', { whiteOut: false }); }
    else edit(q.from, q.to + (q.next === 'close' ? 2 : 0), it.target + label + ']]', 'other', { whiteOut: false });   // the name is completed, not corrected
  }
  function suggestKey(e) {
    if (mod(e) || e.altKey || e.shiftKey) return false;
    if (e.key === 'Escape') { dismissSuggest(); return true; }
    if (!/^(Arrow(Up|Down)|Enter|Tab)$/.test(e.key)) return false;
    if (suggest.timer) refreshSuggest();   // the last letter may not have been looked up yet
    const n = suggest.items.length;
    if (!n) return false;
    if (e.key === 'Enter' || e.key === 'Tab') { keyDown(e.code); acceptSuggest(suggest.index); sfx.key(); return true; }
    suggest.index = (suggest.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    markSuggest();
    const row = slip.children[suggest.index], top = row.offsetTop, bottom = top + row.offsetHeight;
    if (top < slip.scrollTop + 6) slip.scrollTop = top - 6;
    else if (bottom > slip.scrollTop + slip.clientHeight - 6) slip.scrollTop = bottom - slip.clientHeight + 6;
    return true;
  }
  const rowAt = (e) => [...slip.children].indexOf(e.target.closest('.item'));
  slip.addEventListener('mousedown', (e) => e.preventDefault());   // focus stays on the page
  slip.addEventListener('mousemove', (e) => { const i = rowAt(e); if (i >= 0 && i !== suggest.index) { suggest.index = i; markSuggest(); } });
  slip.addEventListener('click', (e) => { const i = rowAt(e); if (i >= 0) { acceptSuggest(i); sfx.key(); } });
  slip.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

  /* ---------------- links and the copy holder ----------------
     Clicking a link never replaces the pages in the machine: the linked note is put on the copy
     holder, a stand beside the machine, and typing carries on. A note that does not exist yet
     gets a blank card offering to create it. "Type on this" switches manuscripts deliberately
     (the host keeps the way back), and Option-click opens the note in an ordinary tab. */
  const holder = $('#holder'), hSheet = holder.querySelector('.hsheet'), hTitle = holder.querySelector('.htitle');
  const hPp = holder.querySelector('.hpp'), hBody = holder.querySelector('.hbody'), hFoot = holder.querySelector('.hfoot');
  const WEB_RE = /^[a-z][a-z0-9+.-]*:/i;
  let held = null;   // { info, doc, page, pages, fs, cw, lh }
  const holderOpen = () => holder.classList.contains('open');

  async function followLink(target, inTab) {
    if (WEB_RE.test(target)) { (host.openExternal ?? ((u) => win.open(u, '_blank')))(target); return; }
    let t = target;
    if (/%[0-9a-f]{2}/i.test(t)) { try { t = decodeURIComponent(t); } catch { /* keep as written */ } }
    if (inTab) { host.openInTab?.(t); return; }
    if (!host.openLink) { toast('Linked notes open inside Obsidian'); return; }
    sfx.feed();
    showHeld(await host.openLink(t));
  }

  function closeHolder() {
    if (!holderOpen()) return;
    holder.classList.remove('open');
    held = null;
  }

  /** Geometry of the holder: beside the machine if there is room, otherwise a card over the right margin. */
  function placeHolder() {
    const pageR = page.getBoundingClientRect(), box = el.getBoundingClientRect();
    const pageW = machineNow() === 'paper' ? (ms.cols + 2 * BORDER) * CW : pageR.width;
    const free = (W() - pageW) / 2 - 36;
    // Beside the machine only if the type there can be at least 8px; otherwise a card over the page.
    // Focus mode has no machine to stand beside.
    const beside = machineNow() !== 'paper' && !focus && free >= 8 * COLS_WITH_MARGINS * CH_RATIO;
    holder.classList.toggle('beside', beside);
    const fsFor = (w) => w / (COLS_WITH_MARGINS * CH_RATIO);
    const fs = Math.max(7, Math.min(FS * .78, fsFor(beside ? free : Math.min(W() * .46, 520)), (H() * .78) / ((PAGE_LINES + 7) * 1.6)));
    holder.classList.remove('dim');
    holder.style.setProperty('--hfs', fs + 'px');
    holder.style.setProperty('--hlh', Math.round(fs * 1.6) + 'px');
    void box;
    return fs;
  }

  function showHeld(info) {
    const fs = placeHolder();
    const lh = Math.round(fs * 1.6);
    holder.classList.add('open');
    hTitle.textContent = info.title;
    hFoot.textContent = '';
    hBody.textContent = '';
    hBody.className = 'hbody';
    const button = (label, fn) => {
      const x = doc.createElement('button'); x.textContent = label;
      x.addEventListener('mousedown', (e) => e.preventDefault());   // focus stays on the page
      x.addEventListener('click', fn); hFoot.appendChild(x);
    };
    held = { info, doc: null, page: 0, pages: [[0, 1]], fs, cw: 0, lh };
    if (info.kind === 'note') {
      held.doc = new Doc(parseNote(info.markdown || '').text);
      held.pages = held.doc.pages();
      held.cw = fs * CH_RATIO;
      const line = info.subpath ? subpathLine(held.doc, info.subpath) : -1;
      held.page = line >= 0 ? pageIndex(held.pages, line) : 0;
      drawHeld(line);
      button('Type on this', () => { closeHolder(); host.typeOn?.(info.target); });
    } else if (info.kind === 'missing') {
      hBody.classList.add('empty');
      hBody.textContent = 'No note called “' + info.title + '” yet.';
      hPp.textContent = '';
      hSheet.style.setProperty('--edges', '');
      button('Create note', async () => {
        if (!host.createNote) return;
        sfx.feed();
        showHeld(await host.createNote(info.target));
      });
    } else if (info.kind === 'image') {
      hPp.textContent = '';
      hSheet.style.setProperty('--edges', '');
      const img = doc.createElement('img'); img.src = info.src; img.alt = info.title;
      hBody.classList.add('image'); hBody.appendChild(img);
    } else {
      hPp.textContent = '';
      hSheet.style.setProperty('--edges', '');
      hBody.classList.add('empty');
      hBody.textContent = 'This file cannot be shown here.';
    }
    say(info.kind === 'missing' ? hBody.textContent : `${info.title}, on the copy holder${held.pages.length > 1 ? `, page ${held.page + 1} of ${held.pages.length}` : ''}`);
    button('Open in a tab', () => { closeHolder(); host.openInTab?.(info.target); });
    focusInput();
  }

  const pageIndex = (pgs, line) => { for (let i = pgs.length - 1; i > 0; i--) if (line >= pgs[i][0]) return i; return 0; };
  /** The line a "#Heading" or "#^block" link points at, or -1. */
  function subpathLine(d, subpath) {
    const want = subpath.replace(/^#/, '');
    const block = want.startsWith('^') ? want : null;
    const norm = (x) => x.replace(/[#|^:%[\]]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const heading = norm(want.split('#').pop());
    for (let p = 0; p < d.paragraphCount; p++) {
      const t = d.paraText(p);
      const hit = block ? t.trimEnd().endsWith(' ' + block) || t.trim() === block
        : /^#{1,6}\s/.test(t) && norm(t.replace(/^#+\s*/, '')) === heading;
      if (hit) return d.posOf(d.paraStart(p)).line;
    }
    return -1;
  }

  function drawHeld(mark = -1) {
    const h = held; if (!h || !h.doc) return;
    const [a, b] = h.pages[h.page];
    hBody.textContent = '';
    for (let line = a; line < b; line++) {
      const node = doc.createElement('div'); node.className = 'hline';
      const r = h.doc.line(line);
      node.style.paddingLeft = (6 + r.startCol) * h.cw + 'px';
      drawLine(node, line, h.doc, h.cw);
      if (line === mark) node.classList.add('target');
      hBody.appendChild(node);
    }
    const n = h.pages.length;
    hPp.textContent = n > 1 ? `${h.page + 1} / ${n} pp` : '1 p';
    // The edges of the pages behind the front sheet, up to four.
    const edges = [];
    for (let i = 1; i <= Math.min(4, n - 1 - h.page); i++) edges.push(`${i * 3}px ${i * 3}px 0 -1px #e6dfd1`, `${i * 3}px ${i * 3}px 0 0 rgba(0,0,0,.14)`);
    hSheet.style.setProperty('--edges', edges.length ? edges.join(', ') + ',' : '');
  }
  function turnHeld(dir) {
    const h = held; if (!h || !h.doc) return;
    const next = Math.max(0, Math.min(h.pages.length - 1, h.page + dir));
    if (next === h.page) return;
    h.page = next; drawHeld(); sfx.ratchet();
  }

  /** A card over the page fades while typing, so the line being typed stays visible, and returns on a pause. */
  let dimTimer = 0;
  function dimHolder() {
    if (!holderOpen() || holder.classList.contains('beside')) return;
    holder.classList.add('dim');
    win.clearTimeout(dimTimer);
    dimTimer = win.setTimeout(() => holder.classList.remove('dim'), 1400);
  }

  let holderWheel = 0;
  holder.addEventListener('wheel', (e) => {
    e.preventDefault(); e.stopPropagation();
    holderWheel += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (Math.abs(holderWheel) > 120) { turnHeld(Math.sign(holderWheel)); holderWheel = 0; }
  }, { passive: false });
  holder.addEventListener('mousedown', (e) => {
    e.preventDefault();   // focus stays on the page
    if (e.target.closest('button')) return;
    // A link on the holder replaces its contents.
    const line = e.target.closest('.hline');
    if (!line || !held?.doc) return;
    const idx = [...hBody.children].indexOf(line), r = line.getBoundingClientRect();
    const o = held.doc.charAt(held.pages[held.page][0] + idx, (e.clientX - r.left) / held.cw - 6);
    const link = o >= 0 ? held.doc.linkAt(o) : null;
    if (link) followLink(link, e.altKey);
  });
  holder.addEventListener('mousemove', (e) => {
    const line = e.target.closest?.('.hline');
    let over = false;
    if (line && held?.doc) {
      const idx = [...hBody.children].indexOf(line), r = line.getBoundingClientRect();
      const o = held.doc.charAt(held.pages[held.page][0] + idx, (e.clientX - r.left) / held.cw - 6);
      over = o >= 0 && !!held.doc.linkAt(o);
    }
    holder.classList.toggle('over-link', over);
  });

  /* ---------------- the clipboard; paste types itself out, capped in total time ---------------- */
  input.addEventListener('copy', (e) => {
    if (selFrom() === selTo()) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', ms.slice(selFrom(), selTo()));
  });
  input.addEventListener('cut', (e) => {
    if (selFrom() === selTo()) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', ms.slice(selFrom(), selTo()));
    edit(selFrom(), selTo(), '', 'other');
  });
  let pasting = null;
  function flushPaste() {
    if (!pasting) return;
    win.cancelAnimationFrame(pasting.raf);
    const rest = pasting.text.slice(pasting.i); pasting = null;
    if (rest) insertText(rest, 'paste');
    hist.seal();
  }
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = (e.clipboardData && e.clipboardData.getData('text/plain') || '').replace(/\r\n?/g, '\n');
    if (!text) return;
    flushPaste();
    hist.seal();
    if (!motion || S.pasteMs === 0) { insertText(text, 'paste'); hist.seal(); return; }
    const per = Math.max(1, Math.ceil(text.length / Math.max(1, S.pasteMs / 16.7)));
    pasting = { text, i: 0, raf: 0, n: 0 };
    const step = () => {
      if (!pasting) return;
      const chunk = pasting.text.slice(pasting.i, pasting.i + per);
      pasting.i += per; lastKey = chunk[chunk.length - 1];
      insertText(chunk, 'paste');
      tapChar(lastKey);
      if (pasting && pasting.n++ % 3 === 0) sfx.key();
      if (pasting && pasting.i < pasting.text.length) pasting.raf = win.requestAnimationFrame(step);
      else { pasting = null; hist.seal(); }
    };
    step();
  });

  /* ---------------- keys ---------------- */
  const mod = (e) => e.metaKey || e.ctrlKey;
  function togglePanel() {
    if (!panel.classList.contains('open')) buildPanel();
    panel.classList.toggle('open');
    if (!panel.classList.contains('open')) focusInput();
  }
  function toggleEraser() {
    if (focus) { toast('Focus mode uses vanishing ink'); return; }
    S.backspace = S.backspace === 'fluid' ? 'vanish' : 'fluid'; commit(); buildPanel();
    toast(S.backspace === 'fluid' ? 'Eraser: correction fluid' : 'Eraser: vanishing ink');
  }
  function toggleFullscreen() { doc.fullscreenElement ? doc.exitFullscreen() : el.requestFullscreen(); }
  /* Focus mode and fullscreen are one state: turning focus mode on enters fullscreen, and leaving
     fullscreen (Esc, or the system's own controls) turns it off. Fullscreen that was on before
     focus mode stays on after it. A window that refuses fullscreen still gets focus mode. */
  let focusMadeFullscreen = false;
  function setFocus(want) {
    if (want === focus) return;
    focus = want; focusY = null;
    closeCard(); closePicker(); hideHint(); panel.classList.remove('open');
    if (want && !doc.fullscreenElement && el.requestFullscreen) {
      focusMadeFullscreen = true;
      el.requestFullscreen().catch(() => { focusMadeFullscreen = false; });
    } else if (!want && focusMadeFullscreen) {
      focusMadeFullscreen = false;
      if (doc.fullscreenElement) doc.exitFullscreen().catch(() => {});
    }
    apply();
    if (held) placeHolder();
    toast(want ? 'Focus mode · esc to leave' : 'Focus mode off');
    focusInput();
  }
  const toggleFocus = () => setFocus(!focus);
  on(doc, 'fullscreenchange', () => {
    if (!doc.fullscreenElement) { focusMadeFullscreen = false; if (focus) setFocus(false); }
  });
  function exit() { saveNow(); host.exit?.(); }
  // Keys are handled on the surface only. A key Typist uses is stopped here so the host does not
  // act on it as well; every other key continues to the host (Obsidian's command palette, etc.).
  // A key the host already handled (default prevented) is left alone.
  const handled = (e) => { e.preventDefault(); e.stopPropagation(); };
  el.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    // fine-tuning panel for development: ⌥⌘.
    if (mod(e) && e.altKey && e.code === 'Period') { handled(e); closeCard(); closePicker(); togglePanel(); return; }
    if (e.key === 'Escape' && panel.classList.contains('open')) { handled(e); panel.classList.remove('open'); focusInput(); return; }
    if (isOpen(sheetsOv)) { e.stopPropagation(); return pickerKey(e); }
    if (isOpen(cardOv)) { e.stopPropagation(); return cardKey(e); }
    if ((suggestOpen() || suggest.timer) && e.target === input && !e.isComposing && !composing && suggestKey(e)) { handled(e); return; }
    if (e.key === 'Escape' && holderOpen()) { handled(e); closeHolder(); return; }
    if (holderOpen() && holder.matches(':hover') && !mod(e) && !e.shiftKey && /^(Arrow(Up|Down|Left|Right)|Page(Up|Down))$/.test(e.key)) {
      handled(e); turnHeld(/Up|Left/.test(e.key) ? -1 : 1); return;
    }
    if (e.key === 'Escape' && focus) { handled(e); setFocus(false); return; }
    if (EMBED && e.key === 'Escape') { handled(e); exit(); return; }
    if (mod(e) && e.code === 'Period') { handled(e); openCard(); return; }
    if (mod(e) && e.code === 'KeyO') { handled(e); openPicker(); return; }
    if (mod(e) && e.altKey && e.code === 'KeyN') { handled(e); newPage(); return; }
    if (mod(e) && e.shiftKey && e.code === 'KeyE') { handled(e); toggleEraser(); return; }
    if (mod(e) && e.shiftKey && e.code === 'KeyF') { handled(e); toggleFullscreen(); return; }
    if (mod(e) && e.shiftKey && !e.altKey && e.key === 'Enter') { handled(e); toggleFocus(); return; }
    if (e.target !== input) return;
    hideHint();
    if (!mod(e)) dimHolder();
    if (!mod(e)) keyDown(e.code);                       // the matching key on the machine goes down
    if (pasting) flushPaste();
    if (e.isComposing || composing || e.keyCode === 229) return;   // the input method has the key
    if (editKey(e)) { handled(e); return; }
    // Printable keys arrive as text through beforeinput; here they only make their sound.
    if (mod(e)) return;
    if (e.key === ' ') { lastKey = ' '; sfx.space(); return; }
    if (e.key.length === 1) { lastKey = e.key; sfx.key(); }
  });

  /** Movement, deletion and the editing shortcuts. Returns true if the key was used. */
  const MAC = /Mac|iPhone|iPad/.test(win.navigator.platform || win.navigator.userAgent);
  function editKey(e) {
    const k = e.key, shift = e.shiftKey;
    const word = MAC ? e.altKey : e.ctrlKey;          // a word at a time
    const lineKey = MAC && e.metaKey;                  // to the start or end of the line
    const docKey = MAC ? e.metaKey : e.ctrlKey;        // to the start or end of the document
    const go = (t, opts) => (shift ? setSel(sel.anchor, t, opts) : setSel(t, t, opts));
    const a = selFrom(), b = selTo(), h = sel.head;
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const back = k === 'ArrowLeft';
      if (lineKey) go(back ? ms.line(ms.posOf(h).line).start : lineEnd(h));
      else if (word) go(back ? ms.wordLeft(h) : ms.wordRight(h));
      else if (!shift && a !== b) go(back ? a : b);
      else go(back ? ms.prevBoundary(h) : ms.nextBoundary(h));
      return true;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      const up = k === 'ArrowUp';
      if (docKey) go(up ? 0 : ms.length);
      else if (MAC && e.altKey) {                      // paragraph start or end
        const [ps, pe] = ms.paraRange(h);
        go(up ? (h > ps ? ps : ms.paraRange(Math.max(0, ps - 1))[0]) : (h < pe ? pe : ms.paraRange(Math.min(ms.length, pe + 1))[1]));
      } else {
        const here = ms.posOf(h);
        if (goalCol == null) goalCol = here.col;
        const line = here.line + (up ? -1 : 1);
        go(line < 0 ? 0 : line >= ms.lineCount ? ms.length : ms.offsetAt(line, goalCol), { keepGoal: true });
      }
      return true;
    }
    if (k === 'PageUp' || k === 'PageDown') {
      const here = ms.posOf(h);
      if (goalCol == null) goalCol = here.col;
      const line = Math.max(0, Math.min(ms.lineCount - 1, here.line + (k === 'PageUp' ? -PAGE_LINES : PAGE_LINES)));
      go(ms.offsetAt(line, goalCol), { keepGoal: true });
      return true;
    }
    if (k === 'Home' || k === 'End') {
      const start = k === 'Home';
      if (e.ctrlKey || e.metaKey) go(start ? 0 : ms.length);
      else go(start ? ms.line(ms.posOf(h).line).start : lineEnd(h));
      return true;
    }
    if (k === 'Backspace' || k === 'Delete') {
      if (eraserNow() === 'fluid') sfx.soft();
      erase(k === 'Backspace' ? -1 : 1, lineKey ? 'line' : (word || (!MAC && e.ctrlKey)) ? 'word' : 'char');
      return true;
    }
    if (k === 'Enter' && !mod(e)) { sfx.ret(); insertText('\n'); return true; }
    if (k === 'Tab' && !mod(e) && !e.altKey) { lastKey = ' '; insertText('    '); sfx.space(); return true; }
    if ((MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey) && !e.altKey) {   // Cmd on a Mac, Ctrl elsewhere
      const c = k.toLowerCase();
      if (c === 'a') { setSel(0, ms.length); return true; }
      if (c === 'z') { shift ? redo() : undo(); return true; }
      if (c === 'y' && !MAC) { redo(); return true; }
    }
    if (MAC && e.ctrlKey && !e.metaKey && !e.altKey) {   // the Emacs keys every Mac text field has
      const c = k.toLowerCase();
      if (c === 'a') { go(ms.line(ms.posOf(h).line).start); return true; }
      if (c === 'e') { go(lineEnd(h)); return true; }
      if (c === 'b') { go(ms.prevBoundary(h)); return true; }
      if (c === 'f') { go(ms.nextBoundary(h)); return true; }
      if (c === 'p' || c === 'n') { moveLines(c === 'p' ? -1 : 1); return true; }
      if (c === 'h') { erase(-1, 'char'); return true; }
      if (c === 'd') { erase(1, 'char'); return true; }
      if (c === 'k') { erase(1, 'line'); return true; }
    }
    return false;
  }

  el.addEventListener('keyup', (e) => keyUp(e.code));
  on(win, 'blur', () => Object.keys(keyEls).forEach(keyUp));

  lamp.addEventListener('mousedown', (e) => e.preventDefault());   // keep focus on the page
  lamp.addEventListener('click', () => { el.classList.toggle('lamp-unlit'); sfx.lamp(); });
  const cord = $('#cord');
  cord.addEventListener('mousedown', (e) => e.preventDefault());
  cord.addEventListener('click', () => {
    S.lampShape = S.lampShape === 'wide' ? 'spot' : 'wide';
    commit(); sfx.lamp();
    if (motion) cord.animate([{ translate: '0 0' }, { translate: '0 7px' }, { translate: '0 0' }],
      { duration: 280, easing: 'cubic-bezier(.3,.7,.4,1)' });
  });
  machine.addEventListener('mousedown', (e) => { e.preventDefault(); focusInput(); });  // keep focus in the editor
  machine.querySelector('.knob.l').addEventListener('click', openPicker);   // left knob: pages
  machine.querySelector('.knob.r').addEventListener('click', openCard);     // right knob: settings
  const lever = machine.querySelector('.lever');
  lever.addEventListener('click', () => {                                     // lever: new page
    if (turning) return;
    sfx.ratchet();
    if (motion) lever.animate([{ rotate: '24deg' }, { rotate: '52deg', offset: .45 }, { rotate: '24deg' }],
      { duration: 460, easing: 'cubic-bezier(.3,.7,.4,1)' });
    win.setTimeout(newPage, motion ? 220 : 0);
  });

  /* The shortcut row appears when the mouse moves and fades when typing resumes. */
  const hint = $('#hint');
  let hintTimer = 0, lastMouse = null;
  const sizer = $('#sizer'), ruler = $('#ruler');
  let stopDrag = null;
  function showHint(ms = 2500) {
    for (const x of [hint, sizer, ruler]) x.classList.add('show');
    win.clearTimeout(hintTimer);
    hintTimer = win.setTimeout(hideHint, ms);
  }
  function hideHint() { win.clearTimeout(hintTimer); if (!stopDrag) for (const x of [hint, sizer, ruler]) x.classList.remove('show'); }
  el.addEventListener('mousemove', (e) => {
    const moved = lastMouse && Math.hypot(e.clientX - lastMouse[0], e.clientY - lastMouse[1]) > 4;
    lastMouse = [e.clientX, e.clientY];
    if (moved && !el.querySelector('.overlay.open') && !hint.matches(':hover') && !sizer.matches(':hover') && !ruler.matches(':hover')) showHint();
  });

  /* The ruler under the typing line: a typewriter's scale with its two margin stops. The text is
     centred, so the stops move together; dragging one sets the letters on a line. Pulled all the
     way out, the page follows the window. A double click returns to the standard page. */
  function setCols(n) {
    const max = maxCols(), v = Math.max(COLS_MIN, Math.min(max, n));
    if (v === pageCols() && !(v === max && S.columns > max)) return;
    S.columns = v < max ? v : max > COLS ? 0 : COLS;
    apply();
  }
  // Declared as a function so apply() can call it before this section has run.
  function renderRuler() {
    const n = ms.cols, r = $('#ruler'), scale = r.querySelector('.scale'), mid = W() / 2;
    r.style.setProperty('--reach', maxCols() * CW + 'px');
    scale.style.width = n * CW + 'px';
    if (scale.childElementCount !== Math.floor((n - 1) / 10)) {
      scale.textContent = '';
      for (let c = 10; c < n; c += 10) {
        const num = doc.createElement('span'); num.textContent = c; scale.appendChild(num);
      }
    }
    [...scale.children].forEach((num, i) => { num.style.left = (i + 1) * 10 * CW + 'px'; });
    r.querySelector('.stop.l').style.left = mid - (n * CW) / 2 + 'px';
    r.querySelector('.stop.r').style.left = mid + (n * CW) / 2 + 'px';
    r.querySelector('.count').textContent = `${n} letters a line`;
  }
  for (const stop of ruler.querySelectorAll('.stop')) {
    stop.addEventListener('mousedown', (e) => e.preventDefault());   // focus stays on the page
    stop.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const side = stop.classList.contains('l') ? -1 : 1, box = el.getBoundingClientRect();
      // Keep the pointer where it took hold of the stop.
      stopDrag = { side, off: e.clientX - box.left - W() / 2 - (side * ms.cols * CW) / 2 };
      ruler.classList.add('drag');
    });
    stop.addEventListener('dblclick', () => { setCols(COLS); saveSettings(); });
  }
  on(win, 'pointermove', (e) => {
    if (!stopDrag) return;
    const x = e.clientX - el.getBoundingClientRect().left - W() / 2 - stopDrag.off;
    const before = ms.cols;
    setCols(Math.round((2 * x * stopDrag.side) / CW));
    if (ms.cols !== before) sfx.ratchet();
  });
  const endStop = () => {
    if (!stopDrag) return;
    stopDrag = null; ruler.classList.remove('drag');
    saveSettings(); showHint(1800); focusInput();
  };
  for (const type of ['pointerup', 'pointercancel', 'blur']) on(win, type, endStop);

  /* Type size: + and − at the left edge. The size is saved on release. */
  const bigger = stepButton('+', 'Larger type'), smaller = stepButton('\u2212', 'Smaller type');
  const sizeVal = doc.createElement('span'); sizeVal.className = 'val';
  sizer.append(bigger, sizeVal, smaller);
  for (const [x, dir] of [[bigger, 1], [smaller, -1]]) hold(x, () => {
    const v = Math.max(FS_MIN, Math.min(FS_MAX, S.fontSize + dir));
    win.clearTimeout(hintTimer);
    if (v !== S.fontSize) { S.fontSize = v; apply(); sfx.ratchet(); say(`Type size ${v}`); }
  }, () => { saveSettings(); showHint(1800); focusInput(); });
  // Declared as a function so apply() can call it before this section has run.
  function renderSizer() {
    const [up, val, down] = $('#sizer').children;
    if (!val) return;
    val.textContent = FS;
    up.disabled = S.fontSize >= FS_MAX; down.disabled = S.fontSize <= FS_MIN;
  }
  sizer.addEventListener('mousedown', (e) => e.preventDefault());
  sizer.addEventListener('mouseenter', () => win.clearTimeout(hintTimer));
  ruler.addEventListener('mouseenter', () => win.clearTimeout(hintTimer));
  ruler.addEventListener('mouseleave', () => showHint(1200));
  sizer.addEventListener('mouseleave', () => { showHint(1200); });
  hint.addEventListener('mouseenter', () => win.clearTimeout(hintTimer));
  hint.addEventListener('mouseleave', () => showHint(1200));
  hint.addEventListener('mousedown', (e) => e.preventDefault());
  hint.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    hideHint();
    if (act === 'sheets') openPicker();
    else if (act === 'new') { focusInput(); newPage(); }
    else if (act === 'settings') openCard();
    else if (act === 'focus') setFocus(true);
    else if (act === 'exit') exit();
  });

  /* ---------------- persistence & boot ---------------- */
  let saveTimer = 0;
  function saveText() { win.clearTimeout(saveTimer); saveTimer = win.setTimeout(saveNow, 300); }
  if (hostLoaded) { const n = parseNote(host.markdown); ms = new Doc(n.text, ms.cols); noteMeta = n.meta; }

  // Re-measure when the container changes size (window resize, Obsidian pane resize).
  let lastSize = '';
  const resizeObs = new win.ResizeObserver(() => {
    const size = W() + 'x' + H();
    if (size !== lastSize && W() > 0) { lastSize = size; apply(); if (isOpen(cardOv)) renderCard(); }
  });
  resizeObs.observe(el);
  el.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('.overlay, #hint, #sizer, #ruler, #holder, #suggest')) return;
    if (holderOpen() && !textLayer.contains(e.target)) closeHolder();
    if (!panel.contains(e.target) && e.target !== lamp && e.target !== cord && e.target !== input) win.setTimeout(focusInput);
  });

  buildPanel();
  focusInput();
  sel = { anchor: ms.length, head: ms.length };
  apply();
  let destroyed = false;
  (doc.fonts ? doc.fonts.ready : Promise.resolve()).then(() => { if (!destroyed) apply(); });
  showHint(6000);
  if (EMBED) el.classList.add('embed');
  // The context starts suspended until the first key (a user gesture) resumes it.
  const audioTimer = win.setTimeout(() => { if (!destroyed && S.sound) makeAudio(); }, 400);

  return {
    /** Show a note. Settings, when given, replace the current ones. */
    load(markdown, settings) {
      if (settings) S = readSettings(settings);
      const n = parseNote(markdown || '');
      noteMeta = n.meta;
      const first = !hostLoaded;
      hostLoaded = true;
      if (ms.length !== n.text.length || ms.text() !== n.text) {
        flushPaste();
        closeSuggest(); saidPage = -1;
        ms = new Doc(n.text, ms.cols); hist.clear(); memory.replaceChildren();
        sel = { anchor: n.text.length, head: n.text.length };
      } else if (first) sel = { anchor: n.text.length, head: n.text.length };
      syncInput();
      apply(); buildPanel();
    },
    /** The note as Markdown, or null if no note has been loaded yet. */
    getMarkdown,
    /** Report any pending change to the host now. */
    flush: saveNow,
    focus: focusInput,
    /** The text on the paper (page breaks as form feeds). */
    text: () => ms.text(),
    /** The selection as offsets into text(). */
    selection: () => ({ ...sel }),
    select: (anchor, head = anchor) => setSel(anchor, head),
    /** Type text at the selection, as one undoable step. */
    insert: (t) => { flushPaste(); hist.seal(); insertText(String(t).replace(/\r\n?/g, '\n'), 'other'); },
    undo,
    redo,
    settings: () => ({ ...S }),
    /** Take over settings changed elsewhere (another tab), without saving them again. */
    setSettings(settings) {
      S = readSettings(settings);
      apply(); buildPanel();
      if (isOpen(cardOv)) renderCard();
    },
    togglePages: () => (isOpen(sheetsOv) ? closePicker() : openPicker()),
    toggleSettings: () => (isOpen(cardOv) ? closeCard() : openCard()),
    /** Close whatever is open over the page. Returns false if nothing was open. */
    escape() {
      if (panel.classList.contains('open')) { panel.classList.remove('open'); focusInput(); return true; }
      if (isOpen(sheetsOv)) { closePicker(); return true; }
      if (isOpen(cardOv)) { closeCard(); return true; }
      if (suggestOpen()) { dismissSuggest(); return true; }
      if (holderOpen()) { closeHolder(); return true; }
      if (focus) { setFocus(false); return true; }
      return false;
    },
    newPage: () => { focusInput(); newPage(); },
    toggleEraser,
    /** Move the margins: 1 for longer lines, -1 for shorter. */
    moveMargins(dir) { setCols(pageCols() + dir * 2); say(`${pageCols()} letters a line`); saveSettings(); showHint(1800); },
    toggleFullscreen,
    toggleFocus,
    /** Whether focus mode is on. */
    focused: () => focus,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      saveNow();
      resizeObs.disconnect();
      cleanups.forEach((f) => f());
      win.clearTimeout(saveTimer); win.clearTimeout(hintTimer); win.clearTimeout(toastTimer); win.clearTimeout(guideTimer); win.clearTimeout(audioTimer); win.clearTimeout(dimTimer); win.clearTimeout(suggest.timer); win.clearTimeout(holding?.timer);
      if (roll) win.cancelAnimationFrame(roll.raf);
      if (pasting) win.cancelAnimationFrame(pasting.raf);
      if (ac) ac.close();
      styled.adoptedStyleSheets = styled.adoptedStyleSheets.filter((x) => x !== styles);
      el.remove();
    },
  };
}
