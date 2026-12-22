// Which tabs show Typist: runs the real plugin entry against a small stand-in for Obsidian's
// workspace. The stand-in follows the published interface; it is not Obsidian.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const STUB = `
  export class TFile { constructor(path) { this.path = path; this.extension = path.split('.').pop(); } }
  export class View { constructor(leaf) { this.leaf = leaf; this.app = leaf.app; this.file = null; } async onOpen() {} async save() {} }
  export class TextFileView extends View {}
  export class MarkdownView extends View { getViewType() { return 'markdown'; } }
  export class WorkspaceLeaf {
    constructor(app) { this.app = app; this.view = null; }
    async setViewState(state) {
      const make = this.app.views[state.type] ?? ((leaf) => new MarkdownView(leaf));
      if (this.view?.getViewType() !== state.type) { this.view = make(this); this.app.onOpen(this); }
      this.view.file = new TFile(state.state.file);
    }
  }
  export class Plugin {
    constructor(app) { this.app = app; this.cleanups = []; }
    async loadData() { return null; } async saveData(d) { this.saved = d; } registerView(t, f) { this.app.views[t] = f; } register(f) { this.cleanups.push(f); }
    addRibbonIcon() {} addCommand() {} registerEvent() {} onunload() {}
    unload() { this.onunload(); this.cleanups.forEach((f) => f()); }
  }
  export class Scope { register() {} }
  export const addIcon = () => {};
export class Notice {}
  export const normalizePath = (p) => p, parseLinktext = () => ({}), parseFrontMatterAliases = () => null,
    prepareFuzzySearch = () => () => null, stripHeadingForLink = (h) => h;
`;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { outputFiles } = await esbuild.build({
  stdin: { contents: "export { default as TypistPlugin } from './src/main.ts'; export { TypistView } from './src/view.ts'; export { WorkspaceLeaf } from 'obsidian';", resolveDir: root },
  bundle: true, write: false, format: 'esm', loader: { '.css': 'text', '.html': 'text' },
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: STUB }));
  } }],
});
const { TypistPlugin, WorkspaceLeaf } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
globalThis.document ??= { body: { toggleClass() {}, removeClass() {} } };

const tick = () => new Promise((r) => setTimeout(r));
async function setup(properties) {
  const events = {}, leaves = [];
  const on = (name, f) => { (events[name] ??= []).push(f); };
  const app = {
    views: {}, onOpen: (leaf) => { if (leaf.view.getViewType() === 'typist') plugin.typistLeaves.add(leaf); },
    metadataCache: { getCache: (p) => (p in properties ? { frontmatter: properties[p] } : null), on },
    workspace: { on, onLayoutReady: (f) => f(), iterateAllLeaves: (f) => leaves.forEach(f), getActiveViewOfType: () => null, getLeavesOfType: (t) => leaves.filter((l) => l.view?.getViewType() === t), getMostRecentLeaf: () => leaves[0] },
  };
  const plugin = new TypistPlugin(app);
  await plugin.onload();
  const leaf = new WorkspaceLeaf(app); leaves.push(leaf);
  return {
    plugin, leaf, properties,
    addLeaf: () => { const l = new WorkspaceLeaf(app); leaves.push(l); return l; },
    open: (file, l = leaf) => l.setViewState({ type: 'markdown', state: { file } }),
    fire: async (name) => { events[name].forEach((f) => f()); await tick(); },
    shows: () => `${leaf.view.getViewType()} ${leaf.view.file.path}`,
  };
}

test('a note with typist: true opens in Typist, others in the editor', async () => {
  const t = await setup({ 'a.md': {}, 'b.md': { typist: true }, 'c.md': { typist: false } });
  await t.open('a.md'); assert.equal(t.shows(), 'markdown a.md');
  await t.open('c.md'); assert.equal(t.shows(), 'markdown c.md');
  await t.open('b.md'); assert.equal(t.shows(), 'typist b.md');
  t.plugin.unload();
});

test('Back to editor is respected until the note is opened again', async () => {
  const t = await setup({ 'a.md': {}, 'b.md': { typist: true } });
  await t.open('b.md');
  await t.plugin.closeTypist(t.leaf); assert.equal(t.shows(), 'markdown b.md');
  await t.fire('layout-change'); await t.fire('file-open'); await t.open('b.md');
  assert.equal(t.shows(), 'markdown b.md');
  await t.open('a.md'); await t.open('b.md');
  assert.equal(t.shows(), 'typist b.md');
  t.plugin.unload();
});

test('adding the property while editing does not switch the tab', async () => {
  const t = await setup({ 'a.md': {} });
  await t.open('a.md');
  t.properties['a.md'] = { typist: true };
  await t.fire('resolved'); await t.fire('layout-change');
  assert.equal(t.shows(), 'markdown a.md');
  t.plugin.unload();
});

test('a note opened before its properties were read switches once they are', async () => {
  const t = await setup({});
  await t.open('b.md'); assert.equal(t.shows(), 'markdown b.md');
  t.properties['b.md'] = { typist: true };
  await t.fire('resolved');
  assert.equal(t.shows(), 'typist b.md');
  t.plugin.unload();
});

test('a tab showing Typist stays in Typist, and unloading restores Obsidian', async () => {
  const t = await setup({ 'a.md': {}, 'b.md': { typist: true } });
  await t.open('b.md'); await t.open('a.md'); assert.equal(t.shows(), 'typist a.md');
  t.plugin.unload();
  await t.open('b.md'); assert.equal(t.shows(), 'markdown b.md');
});

test('settings changed in one tab reach the others', async () => {
  const t = await setup({ 'b.md': { typist: true }, 'c.md': { typist: true } });
  const other = t.addLeaf();
  await t.open('b.md'); await t.open('c.md', other);
  const got = [];
  for (const l of [t.leaf, other]) l.view.surface = { setSettings: (s) => got.push([l.view.file.path, s]) };
  const settings = { machine: 'paper', columns: 80 };
  await t.plugin.updateSettings(settings, t.leaf.view);
  assert.deepEqual(got, [['c.md', settings]]);
  assert.deepEqual(t.plugin.saved, settings);
  t.plugin.unload();
});
