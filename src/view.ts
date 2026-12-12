import { Scope, TextFileView, TFile, normalizePath, parseLinktext, type WorkspaceLeaf } from 'obsidian';
import { createSurface, type LinkedNote, type Surface } from './surface/surface.js';
import type TypistPlugin from './main';

export const VIEW_TYPE = 'typist';
export const ICON = 'keyboard';

const IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);

/**
 * A Markdown note on the typewriter. Obsidian reads and saves the file; the surface edits
 * its text. The surface is mounted directly in the pane (in a shadow root, so its styles and
 * Obsidian's stay apart), which keeps Obsidian's own hotkeys working.
 */
export class TypistView extends TextFileView {
  surface: Surface | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: TypistPlugin) {
    super(leaf);
    // Typist's keys take precedence over Obsidian's while this view is active.
    // Each handler also runs when the surface itself has focus; the surface ignores a key
    // whose default was already prevented, so an action never runs twice.
    this.scope = new Scope(this.app.scope);
    this.scope.register([], 'Escape', () => { if (!this.surface?.escape()) void plugin.closeTypist(this.leaf); return false; });
    this.scope.register(['Mod'], '.', () => { this.surface?.toggleSettings(); return false; });
    this.scope.register(['Mod'], 'o', () => { this.surface?.togglePages(); return false; });
    this.scope.register(['Mod'], '[', () => { void this.back(); return false; });
  }

  getViewType(): string { return VIEW_TYPE; }
  /** Notes opened in this tab load into the machine rather than replacing it with the editor. */
  canAcceptExtension(extension: string): boolean { return extension === 'md'; }
  getDisplayText(): string { return this.file ? this.file.basename : 'Typist'; }
  getIcon(): string { return ICON; }

  async onOpen(): Promise<void> {
    this.plugin.typistLeaves.add(this.leaf);
    this.contentEl.empty();
    this.contentEl.addClass('typist-host');
    const mount = this.contentEl.createDiv({ cls: 'typist-mount' });
    this.surface = createSurface({
      mount,
      shadow: true,
      host: {
        markdown: null,
        settings: this.plugin.settings,
        embedded: true,
        save: () => this.requestSave(),
        saveSettings: (settings) => { void this.plugin.updateSettings(settings); },
        exit: () => { void this.plugin.closeTypist(this.leaf); },
        openLink: (target) => this.describe(target),
        createNote: (target) => this.createNote(target),
        typeOn: (target) => { void this.typeOn(target); },
        openInTab: (target) => { void this.app.workspace.openLinkText(target, this.file?.path ?? '', 'split'); },
        openExternal: (url) => { window.open(url, '_blank'); },
      },
    });
  }

  /** The file a link points at, resolved the way Obsidian resolves links from this note. */
  private resolve(target: string): { file: TFile | null; path: string; subpath: string } {
    const { path, subpath } = parseLinktext(target);
    const file = path ? this.app.metadataCache.getFirstLinkpathDest(path, this.file?.path ?? '') : this.file;
    return { file, path, subpath };
  }

  /** What the copy holder shows for a link. */
  private async describe(target: string): Promise<LinkedNote> {
    const { file, path, subpath } = this.resolve(target);
    if (!file) return { kind: 'missing', title: path || target, target };
    if (file.extension === 'md') {
      // An open note may have unsaved changes in its editor; the vault's copy is close enough to read.
      return { kind: 'note', title: file.basename, target, markdown: await this.app.vault.cachedRead(file), subpath };
    }
    if (IMAGES.has(file.extension.toLowerCase())) return { kind: 'image', title: file.name, target, src: this.app.vault.getResourcePath(file) };
    return { kind: 'other', title: file.name, target };
  }

  /** Create the note a link points at, where Obsidian's settings put new notes. */
  private async createNote(target: string): Promise<LinkedNote> {
    const { file, path } = this.resolve(target);
    if (!file && path) {
      const name = path.endsWith('.md') ? path : path + '.md';
      const parent = name.includes('/') ? null : this.app.fileManager.getNewFileParent(this.file?.path ?? '', name);
      await this.app.vault.create(normalizePath(parent && parent.path !== '/' ? `${parent.path}/${name}` : name), '');
    }
    return this.describe(target);
  }

  /** Put the linked note in the machine. The current note and caret are kept for Cmd+[. */
  private async typeOn(target: string): Promise<void> {
    const { file } = this.resolve(target);
    if (!file || file.extension !== 'md' || !this.file || file === this.file) return;
    this.plugin.pushManuscript(this.leaf, { path: this.file.path, selection: this.surface?.selection() ?? null });
    await this.save();
    await this.leaf.setViewState({ type: VIEW_TYPE, state: { file: file.path }, active: true });
  }

  /** Return to the manuscript that was in the machine before "Type on this", at the same place. */
  async back(): Promise<void> {
    const prev = this.plugin.popManuscript(this.leaf);
    if (!prev) return;
    await this.save();
    this.plugin.pendingSelection.set(this.leaf, prev.selection);
    await this.leaf.setViewState({ type: VIEW_TYPE, state: { file: prev.path }, active: true });
  }

  async onClose(): Promise<void> {
    this.surface?.destroy();
    this.surface = null;
    this.contentEl.empty();
  }

  // Called by Obsidian when a file is opened in this view or changed on disk.
  setViewData(data: string, clear: boolean): void {
    this.data = data;
    this.surface?.load(data, this.plugin.settings);
    const sel = this.plugin.pendingSelection.get(this.leaf);
    if (sel) { this.plugin.pendingSelection.delete(this.leaf); this.surface?.select(sel.anchor, sel.head); }
    if (clear) this.surface?.focus();
  }

  getViewData(): string {
    return this.surface?.getMarkdown() ?? this.data;
  }

  clear(): void {
    this.data = '';
  }
}
