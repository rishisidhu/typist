import { addIcon, MarkdownView, Notice, Plugin, TFile, WorkspaceLeaf, type ViewState } from 'obsidian';
import type { Settings } from './surface/surface.js';
import { ICON, ICON_SVG, TypistView, VIEW_TYPE } from './view';

/** A manuscript that was in the machine before "Type on this". */
interface Manuscript { path: string; selection: { anchor: number; head: number } | null }

export default class TypistPlugin extends Plugin {
  settings: Settings = {};
  /** Per tab: manuscripts to return to with Cmd+[, and the caret to restore when one loads. */
  private manuscripts = new WeakMap<WorkspaceLeaf, Manuscript[]>();
  pendingSelection = new WeakMap<WorkspaceLeaf, { anchor: number; head: number } | null>();
  /** Tabs being returned to the normal editor on purpose. */
  private leaving = new WeakSet<WorkspaceLeaf>();
  /** Tabs that show Typist, until the writer chooses Back to editor. */
  typistLeaves = new WeakSet<WorkspaceLeaf>();
  /** The note each tab was last checked for `typist: true`, so it is checked once each time it is opened. */
  private checked = new WeakMap<WorkspaceLeaf, string>();

  /**
   * Whether a note just opened in `leaf` asks for Typist with `typist: true` in its properties.
   * Asked once per opening: after Back to editor, or when the property is added while the note is
   * being edited, the tab stays as it is.
   */
  private asksForTypist(leaf: WorkspaceLeaf, path: string): boolean {
    if (this.checked.get(leaf) === path) return false;
    const cache = this.app.metadataCache.getCache(path);
    if (!cache) return false;   // not read yet; asked again when it has been
    this.checked.set(leaf, path);
    return cache.frontmatter?.typist === true;
  }

  pushManuscript(leaf: WorkspaceLeaf, m: Manuscript): void {
    const list = this.manuscripts.get(leaf) ?? [];
    list.push(m);
    if (list.length > 50) list.shift();
    this.manuscripts.set(leaf, list);
  }
  popManuscript(leaf: WorkspaceLeaf): Manuscript | undefined {
    return this.manuscripts.get(leaf)?.pop();
  }

  async onload(): Promise<void> {
    this.settings = ((await this.loadData()) as Settings | null) ?? {};

    addIcon(ICON, ICON_SVG);
    this.registerView(VIEW_TYPE, (leaf) => new TypistView(leaf, this));

    // A tab showing Typist keeps showing Typist: a note opened in it from the file list, a link,
    // search or quick switcher loads into the machine instead of the normal editor.
    // "Back to editor" (or the ribbon button) is the way out.
    const proto = WorkspaceLeaf.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- always called with the tab as `this`, below
    const original = proto.setViewState;
    let active = true;
    const redirect = (leaf: WorkspaceLeaf, state: ViewState): ViewState => {
      const file = state?.state?.file;
      return active && state?.type === 'markdown' && !this.leaving.has(leaf) && typeof file === 'string' && file.endsWith('.md')
        && (leaf.view instanceof TypistView || this.asksForTypist(leaf, file))
        ? { ...state, type: VIEW_TYPE, state: { file } } : state;
    };
    const patched = function (this: WorkspaceLeaf, state: ViewState, eState?: unknown) {
      return original.call(this, redirect(this, state), eState);
    };
    proto.setViewState = patched;
    this.register(() => {
      active = false;
      // Another plugin may have wrapped the method since; then leave its wrapper in place.
      if (proto.setViewState === patched) proto.setViewState = original;
    });

    // If a Typist tab still turned into the normal editor by some other route, put it back. Notes with
    // `typist: true` that were opened by such a route, or before their properties were read, switch here.
    const restore = () => {
      this.app.workspace.iterateAllLeaves((leaf) => {
        const view = leaf.view;
        if (view instanceof MarkdownView && view.file && !this.leaving.has(leaf)
          && (this.typistLeaves.has(leaf) || this.asksForTypist(leaf, view.file.path))) {
          void leaf.setViewState({ type: VIEW_TYPE, state: { file: view.file.path }, active: leaf === this.app.workspace.getMostRecentLeaf() });
        }
      });
    };
    this.registerEvent(this.app.workspace.on('file-open', restore));
    this.registerEvent(this.app.workspace.on('layout-change', restore));
    this.registerEvent(this.app.metadataCache.on('resolved', restore));
    this.app.workspace.onLayoutReady(restore);

    this.addRibbonIcon(ICON, 'Open in Typist', () => {
      const view = this.app.workspace.getActiveViewOfType(TypistView);
      if (view) void this.closeTypist(view.leaf);
      else this.openActiveFile();
    });

    this.addCommand({
      id: 'open-current-note',
      name: 'Open current note',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const ok = !!file && file.extension === 'md' && !this.app.workspace.getActiveViewOfType(TypistView);
        if (ok && !checking) void this.openFile(file);
        return ok;
      },
    });

    this.addCommand({
      id: 'back-to-editor',
      name: 'Back to editor',
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(TypistView);
        if (view && !checking) void this.closeTypist(view.leaf);
        return !!view;
      },
    });

    // Actions on the open manuscript. No default hotkeys: users can assign their own.
    const actions: [string, string, (view: TypistView) => void][] = [
      ['show-pages', 'Show pages', (v) => v.surface?.togglePages()],
      ['show-settings', 'Show settings', (v) => v.surface?.toggleSettings()],
      ['new-page', 'New page', (v) => v.surface?.newPage()],
      ['toggle-eraser', 'Switch eraser', (v) => v.surface?.toggleEraser()],
      ['toggle-focus-mode', 'Toggle focus mode', (v) => v.surface?.toggleFocus()],
      ['longer-lines', 'Move margins out (longer lines)', (v) => v.surface?.moveMargins(1)],
      ['shorter-lines', 'Move margins in (shorter lines)', (v) => v.surface?.moveMargins(-1)],
      ['previous-manuscript', 'Back to previous manuscript', (v) => { void v.back(); }],
    ];
    for (const [id, name, run] of actions) {
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const view = this.app.workspace.getActiveViewOfType(TypistView);
          if (view && !checking) run(view);
          return !!view;
        },
      });
    }

    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (!(file instanceof TFile) || file.extension !== 'md') return;
      menu.addItem((item) => item
        .setTitle('Open in Typist')
        .setIcon(ICON)
        .onClick(() => { void this.openFile(file); }));
    }));

    // Obsidian's status bar floats over the bottom of the view, so hide it while Typist is the active
    // tab. The class goes on the body of the window that shows that tab, and comes off it again when
    // another tab becomes active or the plugin unloads.
    let marked: Document | null = null;
    const syncStatusBar = () => {
      const doc = this.app.workspace.getActiveViewOfType(TypistView)?.containerEl.doc ?? null;
      if (marked && marked !== doc) marked.body.removeClass('typist-active');
      doc?.body.addClass('typist-active');
      marked = doc;
    };
    this.registerEvent(this.app.workspace.on('active-leaf-change', syncStatusBar));
    this.registerEvent(this.app.workspace.on('layout-change', syncStatusBar));
    this.app.workspace.onLayoutReady(syncStatusBar);
    this.register(() => { marked?.body.removeClass('typist-active'); marked = null; });
  }

  /** Save settings changed in `source` and pass them to every other open Typist tab. */
  async updateSettings(settings: Settings, source: TypistView): Promise<void> {
    this.settings = settings;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof TypistView && leaf.view !== source) leaf.view.surface?.setSettings(settings);
    }
    await this.saveData(settings);
  }

  openActiveFile(): void {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      new Notice('Open a note first, then choose Open in Typist.');
      return;
    }
    void this.openFile(file);
  }

  async openFile(file: TFile): Promise<void> {
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE, state: { file: file.path }, active: true });
  }

  /** Save and return the tab to the normal Markdown editor for the same note. */
  async closeTypist(leaf: WorkspaceLeaf): Promise<void> {
    const view = leaf.view;
    if (!(view instanceof TypistView) || !view.file) return;
    const path = view.file.path;
    await view.save();
    this.typistLeaves.delete(leaf);
    this.checked.set(leaf, path);
    this.leaving.add(leaf);
    try {
      await leaf.setViewState({ type: 'markdown', state: { file: path, mode: 'source' }, active: true });
    } finally {
      this.leaving.delete(leaf);
    }
  }
}
