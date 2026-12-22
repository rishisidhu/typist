/*
 * Standalone page: the surface fills the window and keeps the note and settings in the
 * browser's local storage. It runs in a browser, never in Obsidian, so it is kept out of src/.
 */
import { createSurface } from '../src/surface/surface.js';
import { BREAK_MD } from '../src/document.ts';

// Storage can be unavailable (private windows, blocked site data); the page keeps working without it.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* not persisted */ } },
};

function loadNote() {
  const md = store.get('typist.doc');
  if (md != null) return md;
  // Earlier versions kept separate sheets; join them as pages of one document.
  const old = JSON.parse(store.get('typist.sheets') || 'null');
  if (old && old.length) {
    return old.sort((x, y) => x.updated - y.updated).map((x) => x.text).filter((t) => t.trim())
      .join(`\n${BREAK_MD}\n`);
  }
  return store.get('typist.text') || '';
}

function loadSettings() {
  const saved = JSON.parse(store.get('typist.settings.v4') || '{}');
  if (saved.fluidHoldMs === 1400) delete saved.fluidHoldMs;   // previous default; the shorter hold applies
  return saved;
}

const surface = createSurface({
  mount: document.getElementById('typist'),
  host: {
    markdown: loadNote(),
    settings: loadSettings(),
    save: (markdown) => store.set('typist.doc', markdown),
    saveSettings: (settings) => store.set('typist.settings.v4', JSON.stringify(settings)),
  },
});
window.addEventListener('beforeunload', () => surface.flush());
window.typist = surface;   // for the feature check and the browser console
