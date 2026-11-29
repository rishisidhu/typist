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

export const DEFAULTS = {
  strikeMs: 80, tapDepth: .9, glideMs: 140, rollMs: 130, typeLine: .56,
  backspace: 'fluid', fixMs: 300, fluidHoldMs: 750, inkMemory: false,
  lamp: true, lampHead: true, lampShape: 'spot', warmth: 1.1, shade: .5, spread: 140,
  sound: true, volume: .45,
  fontSize: 20, showCaret: false, motion: true, pasteMs: 1000, machine: 'full',
};

/**
 * @param {{ mount: HTMLElement, shadow?: boolean, host?: object }} options
 * `shadow` isolates the surface's styles in a shadow root (used inside Obsidian).
 */
export function createSurface({ mount, shadow = false, host = {} }) {
  const doc = mount.ownerDocument, win = doc.defaultView;
  const rootNode = shadow ? mount.attachShadow({ mode: 'open' }) : mount;
  const styleEl = doc.createElement('style'); styleEl.textContent = css;
  const el = doc.createElement('div'); el.className = 'typist';
  el.innerHTML = markup;   // static markup bundled with the plugin; note text is only ever set as text
  rootNode.append(styleEl, el);
  const $ = (s) => el.querySelector(s);
  const activeEl = () => (shadow ? rootNode.activeElement : doc.activeElement);
  const W = () => el.clientWidth, H = () => el.clientHeight;
  // Listeners on the window or document are tracked so destroy() can remove them.
  const cleanups = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); };

  const EMBED = !!host.embedded;
  let hostLoaded = host.markdown != null;
  let noteMeta = EMPTY_META;
  const ta = $('#ta'), page = $('#page'), content = $('#content'), memory = $('#memory');
  const sheetLayer = $('#sheetLayer'), sheet = $('#sheet'), fx = $('#fx'), memClip = $('#memClip');
  const paperClipLayers = [ta, fx, memClip];
  const panel = $('#panel'), lamp = $('#lamp'), bar = $('#typebar'), tguide = $('#tguide'), machine = $('#machine');
  const toastEl = $('#toast');

  /* ---------------- settings ---------------- */
  const reduceMotion = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaults = { ...DEFAULTS, motion: !reduceMotion };
  const PRESETS = {
    day:   { warmth: .8,  shade: .12, spread: 170 },
    dusk:  { warmth: 1.1, shade: .5,  spread: 140 },
    night: { warmth: 1.4, shade: .82, spread: 110 },
  };
  let S = { ...defaults, ...(host.settings || {}) };
  const saveSettings = () => host.saveSettings?.({ ...S });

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
    ['motion', 'Animations'],
    ['pasteMs', 'Paste types out over', 0, 3000, 50, 'ms'],
  ];

  function buildPanel() {
    panel.innerHTML = `<h2>Typist · fine-tuning</h2>
      <p class="sub"><kbd>⌥ ⌘ .</kbd> this panel · <kbd>⌘ .</kbd> settings · <kbd>⌘ O</kbd> pages<br>
      <kbd>⌥ ⌘ N</kbd> new page · <kbd>⌘ ⇧ E</kbd> eraser · <kbd>⌘ ⇧ F</kbd> fullscreen<br>
      Left knob: pages · right knob: settings · lever: new page · lamp: light</p>`;
    for (const item of SCHEMA) {
      if (item[0] === 'sec') { panel.insertAdjacentHTML('beforeend', `<div class="sec">${item[1]}</div>`); continue; }
      const [k, label, a, b, step, unit] = item;
      const row = doc.createElement('label'); row.className = 'row';
      if (Array.isArray(a)) {
        row.innerHTML = `<span>${label}</span><select>${a.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`;
        const sel = row.querySelector('select'); sel.value = S[k];
        sel.onchange = () => { S[k] = sel.value; commit(); };
      } else if (typeof defaults[k] === 'boolean') {
        row.innerHTML = `<span>${label}</span><input type="checkbox">`;
        const cb = row.querySelector('input'); cb.checked = S[k];
        cb.onchange = () => { S[k] = cb.checked; commit(); };
      } else {
        row.innerHTML = `<span>${label}</span><span class="val"></span><input type="range" min="${a}" max="${b}" step="${step}">`;
        const r = row.querySelector('input'), v = row.querySelector('.val');
        const show = () => v.textContent = (step < 1 ? (+S[k]).toFixed(2) : S[k]) + (unit ? ' ' + unit : '');
        r.value = S[k]; show();
        r.oninput = () => { S[k] = +r.value; show(); commit(); };
      }
      panel.appendChild(row);
    }
    const btns = doc.createElement('div'); btns.className = 'btns';
    const btn = (t, fn) => { const x = doc.createElement('button'); x.textContent = t; x.onclick = fn; btns.appendChild(x); };
    btn('Day', () => preset('day')); btn('Dusk', () => preset('dusk')); btn('Night', () => preset('night'));
    btn('Clear ink memory', () => { memory.innerHTML = ''; ta.focus(); });
    btn('Reset settings', () => { S = { ...defaults }; commit(); buildPanel(); });
    btn('New page', () => { panel.classList.remove('open'); ta.focus(); newPage(); });
    panel.appendChild(btns);
  }
  function preset(name) { Object.assign(S, PRESETS[name]); commit(); buildPanel(); }
  function commit() { saveSettings(); apply(); }

  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), 1400);
  }

  /* ---------------- geometry ---------------- */
  let LH = 32, CW = 12, PAD = 0, TYPE_Y = 0, ROLLER_Y = 0, FS = 20;
  const COLS_WITH_MARGINS = 74, CH_RATIO = .6;   // monospace advance width / font size
  const FS_MIN = 14, FS_MAX = 30, FS_FLOOR = 8;
  /** Largest type size at which the page still fits the window. */
  const maxFs = () => Math.min(FS_MAX,
    Math.floor((W() * (S.machine === 'paper' ? .97 : .94)) / (COLS_WITH_MARGINS * CH_RATIO)));
  function apply() {
    const root = el.style;
    root.setProperty('--cone', Math.min(1, S.warmth));
    root.setProperty('--hot', Math.max(0, Math.min(1, (S.warmth - .4) / 1.2)));
    root.setProperty('--shade', S.shade);
    root.setProperty('--spread', S.spread);
    // The page is always 62 columns wide; the type size shrinks if the window is too narrow,
    // below the smallest size the size bar offers if need be (a narrow split pane).
    FS = Math.max(FS_FLOOR, Math.min(S.fontSize, maxFs()));
    root.setProperty('--fs', FS + 'px');
    // The beam is sized for a page that fills about 60% of the window width. In a narrower
    // window (such as an Obsidian pane) it widens with the page so the edges stay lit.
    const pageW = COLS_WITH_MARGINS * FS * CH_RATIO;
    root.setProperty('--bu', S.machine === 'paper' ? '1cqw' : Math.max(W() / 100, pageW / 60).toFixed(2) + 'px');
    LH = Math.round(FS * 1.6);
    ta.style.lineHeight = LH + 'px';
    // the typing line is fixed on screen; the roller sits right under it
    TYPE_Y = S.machine === 'full' ? Math.round(H() * S.typeLine)
      : S.machine === 'roller' ? H() - 20 - 3 - LH   // the 20px roller touches the bottom edge
      : H() - Math.round(LH * 1.9);   // paper only: the live line sits at the bottom of the screen
    ROLLER_Y = TYPE_Y + LH + 3;
    root.setProperty('--roller-top', ROLLER_Y + 'px');
    root.setProperty('--pool-y', Math.round(TYPE_Y + LH * .5) + 'px');
    ta.style.paddingTop = TYPE_Y + 'px';
    // Paper only: the sheet spans the whole screen and the 62-column text block is centred on it.
    if (S.machine === 'paper') {
      const side = Math.max(FS * CH_RATIO * 6, (W() - 62 * FS * CH_RATIO) / 2);
      ta.style.paddingLeft = ta.style.paddingRight = side + 'px';
      sheet.style.setProperty('--side', side + 'px');
    } else {
      ta.style.paddingLeft = ta.style.paddingRight = '';
      sheet.style.removeProperty('--side');
    }
    ta.style.paddingBottom = H() + 'px';
    const cl = el.classList;
    cl.toggle('show-caret', S.showCaret);
    cl.toggle('no-lamp', !S.lamp);
    cl.toggle('no-lamp-head', !S.lampHead);
    cl.toggle('lamp-wide', S.lampShape === 'wide');
    cl.toggle('machine-roller', S.machine === 'roller');
    cl.toggle('machine-paper', S.machine === 'paper');
    renderSizer();
    if (master) master.gain.value = S.volume;
    syncMirror();
    layoutSheet();
    updateCaret({ instant: true });
  }
  function layoutSheet() { paginate(); applyPage(); }

  /* ---------------- text measurement (mirror div) ---------------- */
  const mirror = doc.createElement('div');
  el.appendChild(mirror);
  const COPY = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize',
    'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'tabSize', 'textIndent', 'textTransform'];
  let PADX = 0;
  function syncMirror() {
    const cs = getComputedStyle(ta);
    for (const p of COPY) mirror.style[p] = cs[p];
    Object.assign(mirror.style, {
      position: 'absolute', visibility: 'hidden', top: '0', left: '-99999px', height: 'auto',
      whiteSpace: 'pre-wrap', overflowWrap: 'break-word', overflow: 'hidden', borderStyle: 'solid',
      boxSizing: 'border-box', width: ta.clientWidth + 'px',
    });
    mirror.textContent = '';
    const s = doc.createElement('span'); s.textContent = 'MMMMMMMMMM'; mirror.appendChild(s);
    CW = s.offsetWidth / 10;
    PAD = parseFloat(cs.paddingTop) || 0;
    PADX = parseFloat(cs.paddingRight) || 0;
  }
  // inline spans report the top of the glyph box, not the line; snap to the line grid
  const lineTop = (y) => PAD + Math.floor((y - PAD + 2) / LH) * LH;
  /** Lay out `text` exactly like the textarea and return boxes for chars [a, b) plus the caret at b. */
  function measure(text, a, b) {
    mirror.textContent = '';
    mirror.appendChild(doc.createTextNode(text.slice(0, a)));
    const spans = [];
    for (let i = a; i < b; i++) {
      const s = doc.createElement('span'); s.textContent = text[i]; mirror.appendChild(s); spans.push(s);
    }
    const mk = doc.createElement('span'); mk.textContent = '​'; mirror.appendChild(mk);
    mirror.appendChild(doc.createTextNode(text.slice(b)));
    return {
      chars: spans.map((s, k) => ({ ch: text[a + k], left: s.offsetLeft, top: lineTop(s.offsetTop), width: s.offsetWidth || CW })),
      caret: { left: mk.offsetLeft, top: lineTop(mk.offsetTop) },
    };
  }

  /* ---------------- sound (synthesised, no assets) ---------------- */
  // Each sound is built from short filtered noise bursts and sine partials,
  // sent through a small synthetic reverb. No low-frequency components.
  let ac = null, master = null, dry = null, noiseBuf = null;
  function audio() {
    if (!S.sound) return null;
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
    if (ac.state === 'suspended') ac.resume();
    return ac;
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
  /** A short ringing metal partial (type slug / bell). */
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
    bell() { if (!audio()) return; const t = ac.currentTime;
      ring(t, 2093, 1.3, .14); ring(t, 5240, .5, .03); ring(t, 3140, .7, .05); },
    lamp() { if (!audio()) return; const t = ac.currentTime;
      hit(t, .006, 6000, .7, .4, 'highpass'); hit(t, .02, 2400, 3, .5); },
    shimmer() { if (!audio()) return; const t = ac.currentTime;
      ring(t, rnd(1700, 2000), .28, .03); ring(t + .05, rnd(2500, 2800), .25, .02); },
    feed() { if (!audio()) return; const t = ac.currentTime;
      for (let i = 0; i < 26; i++) hit(t + i * .022, .007, rnd(3600, 4400), 6, .2); },
  };

  /* ---------------- paper roll: the caret line always sits on the roller ---------------- */
  let roll = null, userScrolled = false, mouseDown = false;
  function rollTo(lineTopPx, ms) {
    const target = Math.max(0, lineTopPx - TYPE_Y);
    if (roll) cancelAnimationFrame(roll.raf);
    if (!S.motion || ms <= 0 || Math.abs(target - ta.scrollTop) < 1) { roll = null; setScroll(target); return; }
    const from = ta.scrollTop, t0 = performance.now();
    roll = { raf: 0 };
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3;
      setScroll(from + (target - from) * e);
      if (t < 1) roll.raf = requestAnimationFrame(step); else roll = null;
    };
    roll.raf = requestAnimationFrame(step);
  }
  let settingScroll = false;
  function setScroll(y) { settingScroll = true; ta.scrollTop = y; settingScroll = false; syncLayers(); }
  function syncLayers() {
    const y = ta.scrollTop, t = `translateY(${-y}px)`;
    content.style.transform = t; memory.style.transform = t; sheetLayer.style.transform = t;
    // Only the current page is visible: clip text and effects to its lines.
    const [start, end] = pages[curPage] || [0, 1];
    const top = PAD + start * LH - y;   // the top margin stays blank
    const last = curPage === pages.length - 1;
    // Insets are measured from each layer's own box; the textarea is taller than the screen
    // because of its scroll padding, so the bottom inset differs per layer.
    for (const el of paperClipLayers) {
      const bottom = last ? -60 : el.offsetHeight - (PAD + end * LH - y);
      el.style.clipPath = `inset(${top}px -60px ${bottom}px -60px)`;
    }
    // The sheet ends where it wraps behind the roller (paper-only mode has no roller).
    const sheetTop = PAD + (start - 2.2) * LH, full = (PAGE_LINES + 4.4) * LH;
    const behindRoller = ROLLER_Y + 10 + y - sheetTop;
    sheet.style.height = (S.machine === 'paper' ? full + 4000 + H() : Math.max(0, Math.min(full, behindRoller))) + 'px';
  }
  ta.addEventListener('scroll', () => syncLayers());

  /* ---------------- type guide + caret ---------------- */
  let caretIdx = -1, caretPos = { left: 0, top: 0 };
  const caretIndex = () => (ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd);
  const pageLeft = () => page.getBoundingClientRect().left - el.getBoundingClientRect().left;
  function moveGuide(left, ms) {
    tguide.style.transitionDuration = ms + 'ms';
    tguide.style.transform = `translate(${pageLeft() + left + CW / 2 - tguide.offsetWidth / 2}px, ${ROLLER_Y - 4}px)`;
  }
  /** Measure the caret, slide the guide to it and roll its line onto the roller. */
  function updateCaret({ fast = false, instant = false, holdGuide = false, noRoll = false } = {}) {
    const idx = caretIndex();
    const { caret } = measure(ta.value, idx, idx);
    const lineChanged = caret.top !== caretPos.top;
    caretPos = caret; caretIdx = idx;
    const p = pageOfLine(lineOfTop(caret.top));
    // While a page turn is running nothing else moves the paper; the turn settles on the final caret.
    let startedTurn = turning;
    if (p !== curPage && !turning) {
      if (instant || !S.motion) { curPage = p; applyPage(); }
      else { turnPage(p > curPage ? 1 : -1); startedTurn = true; }
    }
    if (!holdGuide) moveGuide(caret.left, instant ? 0 : fast ? Math.min(55, S.glideMs) : S.glideMs);
    if (!noRoll && !startedTurn) {
      // the live line is always the one sitting on the roller
      if (instant) rollTo(caret.top, 0);
      else if (lineChanged || Math.abs(ta.scrollTop - (caret.top - TYPE_Y)) > 1) rollTo(caret.top, S.rollMs);
    }
    return caret;
  }

  /* ---------------- turning the roller (trackpad / wheel) ----------------
     The page never scrolls on its own: scrolling moves the cursor line by line,
     and the paper rolls so the live line stays on the roller. */
  let wheelAcc = 0, goalLeft = null;
  function lineAt(text, idx, wantTop, goal) {
    const a = Math.max(0, idx - 400), b = Math.min(text.length, idx + 400);
    const m = measure(text, a, b);
    const cands = m.chars.map((c, i) => ({ idx: a + i, left: c.left, top: c.top })).filter((c) => c.top === wantTop);
    if (b === text.length && m.caret.top === wantTop) cands.push({ idx: b, left: m.caret.left, top: wantTop });
    if (!cands.length) return null;
    return cands.reduce((best, c) => (Math.abs(c.left - goal) < Math.abs(best.left - goal) ? c : best));
  }
  function moveLines(n) {
    const text = ta.value, idx = caretIndex();
    const here = measure(text, idx, idx).caret;
    if (goalLeft == null) goalLeft = here.left;          // keep the column across several lines
    let target = idx, top = here.top;
    for (let k = 0; k < Math.abs(n); k++) {
      const next = lineAt(text, target, top + Math.sign(n) * LH, goalLeft);
      if (!next) break;
      target = next.idx; top = next.top;
    }
    if (target === idx) return;
    ta.setSelectionRange(target, target);
    sfx.ratchet();
    updateCaret({});
  }
  let wheelQuietUntil = 0;
  el.addEventListener('wheel', (e) => {
    if (panel.contains(e.target) || el.querySelector('.overlay.open')) return;
    e.preventDefault();
    // Ignore scrolling during a page turn and for a fixed moment after it (trackpad momentum).
    // The window is never extended by further events, so continued scrolling resumes on its own.
    if (turning || performance.now() < wheelQuietUntil) { wheelAcc = 0; return; }
    wheelAcc += e.deltaMode === 1 ? e.deltaY * LH : e.deltaY;
    const step = LH * 1.25;
    let n = 0;
    while (wheelAcc >= step) { wheelAcc -= step; n++; }
    while (wheelAcc <= -step) { wheelAcc += step; n--; }
    if (n) moveLines(n);
  }, { passive: false });
  let guideTimer = 0;
  function guideAfter(ms) {
    clearTimeout(guideTimer);
    guideTimer = setTimeout(() => moveGuide(caretPos.left, Math.min(70, S.glideMs)), ms);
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
    k.classList.add('down'); pressedAt[code] = performance.now();
  }
  function keyUp(code) {
    const k = keyEls[code]; if (!k) return;
    const held = performance.now() - (pressedAt[code] || 0);
    setTimeout(() => k.classList.remove('down'), Math.max(0, 70 - held));   // a tap is always visible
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
    const hitTop = r.top - box.top + c.top - ta.scrollTop + LH * .5 - 7;  // slug centred on the letter at impact
    const len = ROLLER_Y + 40 - hitTop;                          // bar foot stays hidden in the machine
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
    if (!S.motion) return;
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
  function correction(oldText, a, b, linger) {
    if (!S.motion) return false;
    const segs = segments(measure(oldText, a, b).chars);
    if (!segs.length) return false;
    if (S.backspace === 'vanish') { vanish(segs); return false; }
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
  const PAGE_LINES = 40;
  const getMarkdown = () => (hostLoaded ? serializeNote(ta.value, noteMeta) : null);
  function saveNow() {
    clearTimeout(saveTimer);
    if (!hostLoaded) return;   // never overwrite a note before it has been received
    host.save?.(getMarkdown());
  }

  let pages = [[0, 1]], curPage = 0, turning = false;
  const lineOfTop = (top) => Math.round((top - PAD) / LH);
  const pageOfLine = (l) => { for (let i = pages.length - 1; i > 0; i--) if (l >= pages[i][0]) return i; return 0; };
  /** Split the laid-out text into pages of [startLine, endLine). */
  function paginate() {
    const text = ta.value;
    const total = lineOfTop(measure(text, text.length, text.length).caret.top) + 1;
    const hard = [];
    for (let i = text.indexOf('\f'); i !== -1; i = text.indexOf('\f', i + 1)) hard.push(lineOfTop(measure(text, i, i).caret.top) + 1);
    pages = [];
    let start = 0;
    for (const stop of [...hard, Infinity]) {
      const segEnd = Math.min(stop, total);
      while (segEnd - start > PAGE_LINES) { pages.push([start, start + PAGE_LINES]); start += PAGE_LINES; }
      if (stop === Infinity) { pages.push([start, Math.max(segEnd, start + 1)]); break; }
      pages.push([start, stop]); start = stop;
    }
    curPage = Math.min(curPage, pages.length - 1);
  }
  /** Place the sheet under the current page and number it. */
  function applyPage() {
    const [start] = pages[curPage];
    // In paper-only mode the sheet also extends above the page, so no desk shows at the top.
    const extra = S.machine === 'paper' ? 4000 : 0;
    sheet.style.top = (PAD + (start - 2.2) * LH - extra) + 'px';
    sheet.style.setProperty('--sheet-extra', extra + 'px');
    sheet.dataset.page = pages.length > 1 ? String(curPage + 1) : '';
    syncLayers();
  }
  /** The finished page lifts away and the next one rises from the roller; going back reverses it.
      Only the paper and text layers move; the lamp light stays where it is. */
  const paperLayers = () => [sheetLayer, memClip, ta, fx];
  async function turnPage(dir) {
    turning = true;
    sfx.feed();
    const fade = S.machine === 'roller';   // only the slim roller leaves the area below the paper uncovered
    const outFrames = dir > 0
      ? [{ translate: '0 0' }, { translate: '0 -100cqh' }]
      : [{ translate: '0 0', opacity: 1 }, { translate: '0 40cqh', opacity: fade ? 0 : 1 }];
    const outs = paperLayers().map((el) => el.animate(outFrames,
      { duration: 340, easing: 'cubic-bezier(.55,0,.75,.35)', fill: 'forwards' }));
    await Promise.all(outs.map((x) => x.finished));
    curPage = pageOfLine(lineOfTop(caretPos.top));
    applyPage(); rollTo(caretPos.top, 0);
    const from = dir < 0 ? { translate: '0 -100cqh', opacity: 1 }
      : S.machine === 'roller' ? { translate: '0 18px', opacity: 0 }   // nothing hides the area below a slim roller
      : { translate: '0 40cqh', opacity: 1 };
    const ins = paperLayers().map((el) => el.animate([from, { translate: '0 0', opacity: 1 }],
      { duration: 460, easing: 'cubic-bezier(.2,.7,.3,1)' }));
    outs.forEach((x) => x.cancel());
    await Promise.all(ins.map((x) => x.finished));
    turning = false;
    wheelQuietUntil = performance.now() + 300;
    updateCaret({ instant: true });
    if (!el.querySelector('.overlay.open')) ta.focus({ preventScroll: true });
  }
  /** Insert an explicit page break at the cursor. */
  function newPage() {
    if (turning) return;
    const v = ta.value, i = ta.selectionEnd;
    if (!v.slice(v.lastIndexOf('\f', i - 1) + 1, i).trim()) { toast('Already a blank page'); return; }
    ta.focus();
    ta.setSelectionRange(i, i);
    insertText((v[i - 1] !== '\n' ? '\n' : '') + '\f\n');
  }

  /* the page stack: ⌘O (or the left knob) */
  const sheetsOv = $('#sheets'), sheetRow = $('#sheetRow');
  let pickItems = [], pick = 0;
  const isOpen = (ov) => ov.classList.contains('open');
  const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
  /** Text and start index of every page, from a single layout pass. */
  function pageTexts() {
    const text = ta.value, firstIdx = [];
    measure(text, 0, text.length).chars.forEach((c, i) => {
      const l = lineOfTop(c.top);
      if (firstIdx[l] === undefined) firstIdx[l] = i;
    });
    const idxOfLine = (l) => { for (let k = l; k < firstIdx.length; k++) if (firstIdx[k] !== undefined) return firstIdx[k]; return text.length; };
    return pages.map(([a, b], i) => {
      const from = idxOfLine(a), to = i === pages.length - 1 ? text.length : idxOfLine(b);
      return { at: from, text: text.slice(from, to).replace(/\f/g, '') };
    });
  }
  function openPicker() {
    saveNow(); closeCard(); paginate();
    pickItems = [...pageTexts(), null];
    pick = curPage;
    renderPicker();
    sheetsOv.classList.add('open'); sheetsOv.focus();
  }
  function closePicker() { if (!isOpen(sheetsOv)) return; sheetsOv.classList.remove('open'); ta.focus(); }
  function renderPicker() {
    sheetRow.innerHTML = '';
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
  function choosePick() {
    const pg = pickItems[pick];
    closePicker();
    const end = ta.value.length;
    if (!pg) { ta.setSelectionRange(end, end); newPage(); return; }
    if (pick === curPage) return;
    const at = pick === pages.length - 1 ? end : pg.at;   // last page: continue where the text ends
    ta.setSelectionRange(at, at);
    updateCaret({});
  }
  function pickerKey(e) {
    e.preventDefault();
    if (e.key === 'Escape' || (mod(e) && e.code === 'KeyO')) return closePicker();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { pick = Math.min(pickItems.length - 1, pick + 1); renderPicker(); sfx.ratchet(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { pick = Math.max(0, pick - 1); renderPicker(); sfx.ratchet(); }
    else if (e.key === 'Enter' || e.key === ' ') choosePick();
  }
  sheetsOv.addEventListener('click', (e) => { if (e.target === sheetsOv || e.target === sheetRow) closePicker(); });

  /* ---------------- settings: one typed index card (⌘. or the right knob) ---------------- */
  const cardOv = $('#cardOv'), card = $('#card');
  const nearestPreset = () => Object.entries(PRESETS).reduce((best, [k, p]) => {
    const d = Math.abs(p.warmth - S.warmth) + Math.abs(p.shade - S.shade);
    return d < best[1] ? [k, d] : best;
  }, ['dusk', Infinity])[0];
  const OPTS = [
    { label: 'Eraser', get: () => S.backspace, choices: [['fluid', 'Correction fluid'], ['vanish', 'Vanishing ink']],
      set: (v) => { S.backspace = v; } },
    { label: 'Lamp', get: () => S.lampShape, choices: [['spot', 'Focus'], ['wide', 'Even']],
      set: (v) => { S.lampShape = v; } },
    { label: 'Light', get: () => (S.lamp ? nearestPreset() : 'off'), choices: [['off', 'Off'], ['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']],
      set: (v) => { if (v === 'off') S.lamp = false; else { S.lamp = true; Object.assign(S, PRESETS[v]); } } },
    { label: 'Sound', get: () => (!S.sound ? 'off' : S.volume < .4 ? 'soft' : 'full'), choices: [['off', 'Off'], ['soft', 'Soft'], ['full', 'Full']],
      set: (v) => { S.sound = v !== 'off'; if (v === 'soft') S.volume = .28; if (v === 'full') S.volume = .6; } },
    { label: 'White-out', get: () => (S.inkMemory ? 'keep' : 'fade'), choices: [['fade', 'Fades'], ['keep', 'Stays faintly']],
      set: (v) => { S.inkMemory = v === 'keep'; } },
    { label: 'Machine', get: () => S.machine, choices: [['full', 'Full'], ['roller', 'Roller only'], ['paper', 'Paper only']],
      set: (v) => { S.machine = v; } },
    { label: 'Motion', get: () => (S.motion ? 'on' : 'off'), choices: [['on', 'Full'], ['off', 'Still']],
      set: (v) => { S.motion = v === 'on'; } },
  ];
  let cardRow = 0;
  function renderCard() {
    card.innerHTML = '<h3>Settings</h3>';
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
  function setOpt(o, v) { if (o.get() === v) return; o.set(v); commit(); renderCard(); sfx.key(); }
  function openCard() { closePicker(); cardRow = 0; renderCard(); cardOv.classList.add('open'); cardOv.focus(); }
  function closeCard() { if (!isOpen(cardOv)) return; cardOv.classList.remove('open'); ta.focus(); }
  function cardKey(e) {
    e.preventDefault();
    if (e.key === 'Escape' || (mod(e) && e.code === 'Period')) return closeCard();
    if (e.key === 'ArrowDown') { cardRow = (cardRow + 1) % OPTS.length; renderCard(); sfx.ratchet(); }
    else if (e.key === 'ArrowUp') { cardRow = (cardRow + OPTS.length - 1) % OPTS.length; renderCard(); sfx.ratchet(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const o = OPTS[cardRow], i = o.choices.findIndex(([v]) => v === o.get());
      const n = Math.max(0, Math.min(o.choices.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
      setOpt(o, o.choices[n][0]);
    }
  }
  cardOv.addEventListener('click', (e) => { if (e.target === cardOv) closeCard(); });

  /* ---------------- input pipeline ---------------- */
  // The textarea updates immediately; effects are drawn afterwards in overlay layers.
  let snap = null, bellTop = -1, composing = false;

  /** Common prefix/suffix diff, anchored by the known selection so repeated letters land in the right spot. */
  function diff(o, n, preStart, postCaret) {
    const ml = Math.min(o.length, n.length);
    let s = 0; while (s < ml && o[s] === n[s]) s++;
    s = Math.min(s, preStart, postCaret);
    let e = 0; const lim = Math.min(o.length, n.length) - s;
    while (e < lim && o[o.length - 1 - e] === n[n.length - 1 - e]) e++;
    return { start: s, removedEnd: o.length - e, insertedEnd: n.length - e };
  }

  ta.addEventListener('beforeinput', () => {
    if (!snap) snap = { value: ta.value, s: ta.selectionStart };
  });

  ta.addEventListener('input', (e) => {
    const pre = snap; snap = null;
    const type = e.inputType || '';
    saveText();
    layoutSheet();
    if (composing || e.isComposing || type === 'insertCompositionText') { updateCaret({ fast: true }); return; }
    if (!pre || type.startsWith('history')) {          // undo / redo: instant, never animated
      updateCaret({ instant: true });
      if (!ta.value) memory.innerHTML = '';
      return;
    }
    const now = ta.value;
    const d = diff(pre.value, now, pre.s, ta.selectionStart);
    const removed = d.removedEnd > d.start, inserted = d.insertedEnd > d.start;
    let busy = false;
    // An edit with text after it on the same paragraph reflows that text, so existing
    // white-out marks would end up on the wrong letters: clear them, and don't let new
    // white-out linger where the following text slides in.
    const paraEnd = now.indexOf('\n', d.insertedEnd);
    const midLine = now.slice(d.insertedEnd, paraEnd < 0 ? now.length : paraEnd).replace(/\f/g, '').length > 0;
    if (midLine) clearWhiteOut();
    if (removed) busy = correction(pre.value, d.start, d.removedEnd, !midLine) && !inserted;
    if (inserted) {
      const c = measure(now, d.insertedEnd - 1, d.insertedEnd).chars[0];
      if (c && c.ch.trim() !== '') {
        strike(c); busy = true;
        if (c.left + c.width > ta.clientWidth - PADX - 6 * CW && c.top !== bellTop) { bellTop = c.top; sfx.bell(); }
      }
    }
    if (!now) memory.innerHTML = '';
    const before = caretPos.top;
    const caret = updateCaret({ fast: d.insertedEnd - d.start <= 1 && d.removedEnd - d.start <= 1, holdGuide: busy });
    if (caret.top > before && inserted && !now.slice(d.start, d.insertedEnd).includes('\n')) sfx.ratchet();  // soft wrap
  });

  ta.addEventListener('compositionstart', () => { composing = true; });
  ta.addEventListener('compositionend', () => {
    composing = false; snap = null;
    const i = ta.selectionStart;
    updateCaret({ fast: true, holdGuide: true });
    if (i > 0) { const c = measure(ta.value, i - 1, i).chars[0]; if (c.ch.trim()) strike(c); else guideAfter(0); }
    sfx.key();
  });

  /* clicking or arrowing elsewhere rolls that line onto the roller (after a drag ends) */
  let selRaf = 0;
  on(doc, 'selectionchange', () => {
    if (activeEl() !== ta || selRaf) return;
    selRaf = requestAnimationFrame(() => {
      selRaf = 0;
      if (caretIndex() !== caretIdx) updateCaret({ noRoll: mouseDown });
    });
  });
  ta.addEventListener('mousedown', () => { mouseDown = true; goalLeft = null; });
  on(win, 'mouseup', () => { if (mouseDown) { mouseDown = false; setTimeout(() => updateCaret({}), 0); } });

  /* paste types itself out, capped in total time */
  let pasting = null;
  function insertText(t) {
    snap = { value: ta.value, s: ta.selectionStart };
    if (!doc.execCommand('insertText', false, t)) {     // keeps native undo where supported
      ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: t }));
    }
  }
  function flushPaste() {
    if (!pasting) return;
    cancelAnimationFrame(pasting.raf);
    const rest = pasting.text.slice(pasting.i); pasting = null;
    if (rest) insertText(rest);
  }
  ta.addEventListener('paste', (e) => {
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text || !S.motion || S.pasteMs === 0) return;   // fall back to a normal paste
    e.preventDefault(); flushPaste();
    const per = Math.max(1, Math.ceil(text.length / Math.max(1, S.pasteMs / 16.7)));
    pasting = { text, i: 0, raf: 0, n: 0 };
    const step = () => {
      if (!pasting) return;
      const chunk = pasting.text.slice(pasting.i, pasting.i + per);
      pasting.i += per; lastKey = chunk[chunk.length - 1];
      insertText(chunk);
      tapChar(lastKey);
      if (pasting && pasting.n++ % 3 === 0) sfx.key();
      if (pasting && pasting.i < pasting.text.length) pasting.raf = requestAnimationFrame(step); else pasting = null;
    };
    step();
  });

  /* ---------------- keys ---------------- */
  const mod = (e) => e.metaKey || e.ctrlKey;
  function togglePanel() {
    if (!panel.classList.contains('open')) buildPanel();
    panel.classList.toggle('open');
    if (!panel.classList.contains('open')) ta.focus();
  }
  function toggleEraser() {
    S.backspace = S.backspace === 'fluid' ? 'vanish' : 'fluid'; commit(); buildPanel();
    toast(S.backspace === 'fluid' ? 'Eraser: correction fluid' : 'Eraser: vanishing ink');
  }
  function toggleFullscreen() { doc.fullscreenElement ? doc.exitFullscreen() : el.requestFullscreen(); }
  function exit() { saveNow(); host.exit?.(); }
  // Keys are handled on the surface only. A key Typist uses is stopped here so the host does not
  // act on it as well; every other key continues to the host (Obsidian's command palette, etc.).
  // A key the host already handled (default prevented) is left alone.
  const handled = (e) => { e.preventDefault(); e.stopPropagation(); };
  el.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    // fine-tuning panel for development: ⌥⌘.
    if (mod(e) && e.altKey && e.code === 'Period') { handled(e); closeCard(); closePicker(); togglePanel(); return; }
    if (e.key === 'Escape' && panel.classList.contains('open')) { handled(e); panel.classList.remove('open'); ta.focus(); return; }
    if (isOpen(sheetsOv)) { e.stopPropagation(); return pickerKey(e); }
    if (isOpen(cardOv)) { e.stopPropagation(); return cardKey(e); }
    if (EMBED && e.key === 'Escape') { handled(e); exit(); return; }
    if (mod(e) && e.code === 'Period') { handled(e); openCard(); return; }
    if (mod(e) && e.code === 'KeyO') { handled(e); openPicker(); return; }
    if (mod(e) && e.altKey && e.code === 'KeyN') { handled(e); newPage(); return; }
    if (mod(e) && e.shiftKey && e.code === 'KeyE') { handled(e); toggleEraser(); return; }
    if (mod(e) && e.shiftKey && e.code === 'KeyF') { handled(e); toggleFullscreen(); return; }
    if (e.target !== ta) return;
    hideHint();
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') goalLeft = null;
    if (!mod(e)) keyDown(e.code);                       // the matching key on the machine goes down
    if (pasting) flushPaste();
    if (e.isComposing) return;
    if (e.key === 'Tab') { e.preventDefault(); lastKey = ' '; insertText('    '); sfx.space(); return; }
    if (mod(e) || e.altKey && e.key.length !== 1) return;
    if (e.key === 'Enter') { sfx.ret(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') { if (S.backspace === 'fluid') sfx.soft(); return; }
    if (e.key === ' ') { lastKey = ' '; sfx.space(); return; }
    if (e.key.length === 1) { lastKey = e.key; sfx.key(); }
  });

  el.addEventListener('keyup', (e) => keyUp(e.code));
  on(win, 'blur', () => Object.keys(keyEls).forEach(keyUp));

  lamp.addEventListener('mousedown', (e) => e.preventDefault());   // keep focus on the page
  lamp.addEventListener('click', () => { el.classList.toggle('lamp-unlit'); sfx.lamp(); });
  const cord = $('#cord');
  cord.addEventListener('mousedown', (e) => e.preventDefault());
  cord.addEventListener('click', () => {
    S.lampShape = S.lampShape === 'wide' ? 'spot' : 'wide';
    commit(); sfx.lamp();
    if (S.motion) cord.animate([{ translate: '0 0' }, { translate: '0 7px' }, { translate: '0 0' }],
      { duration: 280, easing: 'cubic-bezier(.3,.7,.4,1)' });
  });
  machine.addEventListener('mousedown', (e) => { e.preventDefault(); ta.focus(); });  // keep focus in the editor
  machine.querySelector('.knob.l').addEventListener('click', openPicker);   // left knob: pages
  machine.querySelector('.knob.r').addEventListener('click', openCard);     // right knob: settings
  const lever = machine.querySelector('.lever');
  lever.addEventListener('click', () => {                                     // lever: new page
    if (turning) return;
    sfx.ratchet();
    if (S.motion) lever.animate([{ rotate: '24deg' }, { rotate: '52deg', offset: .45 }, { rotate: '24deg' }],
      { duration: 460, easing: 'cubic-bezier(.3,.7,.4,1)' });
    setTimeout(newPage, S.motion ? 220 : 0);
  });

  /* The shortcut row appears when the mouse moves and fades when typing resumes. */
  const hint = $('#hint');
  let hintTimer = 0, lastMouse = null;
  const sizer = $('#sizer');
  function showHint(ms = 2500) {
    hint.classList.add('show'); sizer.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.classList.remove('show'); sizer.classList.remove('show'); }, ms);
  }
  function hideHint() { clearTimeout(hintTimer); hint.classList.remove('show'); sizer.classList.remove('show'); }
  el.addEventListener('mousemove', (e) => {
    const moved = lastMouse && Math.hypot(e.clientX - lastMouse[0], e.clientY - lastMouse[1]) > 4;
    lastMouse = [e.clientX, e.clientY];
    if (moved && !el.querySelector('.overlay.open') && !hint.matches(':hover') && !sizer.matches(':hover')) showHint();
  });

  /* Type size bar: top is largest. Dragging previews live; the size is saved on release. */
  const sizerTrack = sizer.querySelector('.track');
  // Declared as a function so apply() can call it before this section has run.
  // The scale is always 14 to 30; sizes the window is too narrow for are shown but cannot be chosen.
  function renderSizer() {
    const pos = (v) => ((FS_MAX - v) / (FS_MAX - FS_MIN)) * 100 + '%';
    const hi = Math.max(FS_MIN, maxFs());
    $('#sizer .track').style.setProperty('--limit', pos(hi));
    $('#sizer .knob').style.top = pos(Math.max(FS_MIN, FS));
    $('#sizer .val').textContent = FS;
    $('#sizer').title = hi < FS_MAX ? 'Type size (a wider window allows larger type)' : 'Type size';
  }
  function sizeFromPointer(e) {
    const r = sizerTrack.getBoundingClientRect(), hi = Math.max(FS_MIN, maxFs());
    const t = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    const v = Math.min(hi, Math.round(FS_MAX - t * (FS_MAX - FS_MIN)));
    if (v !== S.fontSize) { S.fontSize = v; apply(); }
  }
  // The drag is tracked on the whole window, so it keeps working when the pointer drifts off the
  // narrow track (pointer capture is not reliable in every embedding browser).
  sizerTrack.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sizer.classList.add('drag'); clearTimeout(hintTimer);
    sizeFromPointer(e);
  });
  on(win, 'pointermove', (e) => { if (sizer.classList.contains('drag')) sizeFromPointer(e); });
  const endSize = () => {
    if (!sizer.classList.contains('drag')) return;
    sizer.classList.remove('drag'); saveSettings(); showHint(1200); ta.focus();
  };
  on(win, 'pointerup', endSize);
  on(win, 'pointercancel', endSize);
  on(win, 'blur', endSize);
  sizer.addEventListener('mousedown', (e) => e.preventDefault());
  sizer.addEventListener('mouseenter', () => clearTimeout(hintTimer));
  sizer.addEventListener('mouseleave', () => { if (!sizer.classList.contains('drag')) showHint(1200); });
  hint.addEventListener('mouseenter', () => clearTimeout(hintTimer));
  hint.addEventListener('mouseleave', () => showHint(1200));
  hint.addEventListener('mousedown', (e) => e.preventDefault());
  hint.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    hideHint();
    if (act === 'sheets') openPicker();
    else if (act === 'new') { ta.focus(); newPage(); }
    else if (act === 'settings') openCard();
    else if (act === 'exit') exit();
  });

  /* ---------------- persistence & boot ---------------- */
  let saveTimer = 0;
  function saveText() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 300); }
  if (hostLoaded) { const n = parseNote(host.markdown); ta.value = n.text; noteMeta = n.meta; }

  // Re-measure when the container changes size (window resize, Obsidian pane resize).
  let lastSize = '';
  const resizeObs = new win.ResizeObserver(() => {
    const size = W() + 'x' + H();
    if (size !== lastSize && W() > 0) { lastSize = size; apply(); }
  });
  resizeObs.observe(el);
  el.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('.overlay, #hint, #sizer')) return;
    if (!panel.contains(e.target) && e.target !== lamp && e.target !== cord && e.target !== ta) setTimeout(() => ta.focus());
  });

  buildPanel();
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  apply();
  let destroyed = false;
  (doc.fonts ? doc.fonts.ready : Promise.resolve()).then(() => { if (!destroyed) apply(); });
  showHint(6000);
  if (EMBED) el.classList.add('embed');

  return {
    /** Show a note. Settings, when given, replace the current ones. */
    load(markdown, settings) {
      if (settings) S = { ...defaults, ...settings };
      const n = parseNote(markdown || '');
      noteMeta = n.meta;
      const first = !hostLoaded;
      hostLoaded = true;
      if (ta.value !== n.text) {
        ta.value = n.text; memory.innerHTML = '';
        ta.setSelectionRange(n.text.length, n.text.length);
      } else if (first) ta.setSelectionRange(n.text.length, n.text.length);
      apply(); buildPanel();
    },
    /** The note as Markdown, or null if no note has been loaded yet. */
    getMarkdown,
    /** Report any pending change to the host now. */
    flush: saveNow,
    focus: () => ta.focus({ preventScroll: true }),
    settings: () => ({ ...S }),
    togglePages: () => (isOpen(sheetsOv) ? closePicker() : openPicker()),
    toggleSettings: () => (isOpen(cardOv) ? closeCard() : openCard()),
    /** Close whatever is open over the page. Returns false if nothing was open. */
    escape() {
      if (panel.classList.contains('open')) { panel.classList.remove('open'); ta.focus(); return true; }
      if (isOpen(sheetsOv)) { closePicker(); return true; }
      if (isOpen(cardOv)) { closeCard(); return true; }
      return false;
    },
    newPage: () => { ta.focus(); newPage(); },
    toggleEraser,
    toggleFullscreen,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      saveNow();
      resizeObs.disconnect();
      cleanups.forEach((f) => f());
      clearTimeout(saveTimer); clearTimeout(hintTimer); clearTimeout(toastTimer); clearTimeout(guideTimer);
      if (roll) cancelAnimationFrame(roll.raf);
      if (pasting) cancelAnimationFrame(pasting.raf);
      if (ac) ac.close();
      styleEl.remove(); el.remove();
    },
  };
}
