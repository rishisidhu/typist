import { Scope, TextFileView, type WorkspaceLeaf } from 'obsidian';
import { createSurface, type Surface } from './surface/surface.js';
import type TypistPlugin from './main';

export const VIEW_TYPE = 'typist';
export const ICON = 'keyboard';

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
  }

  getViewType(): string { return VIEW_TYPE; }
  getDisplayText(): string { return this.file ? this.file.basename : 'Typist'; }
  getIcon(): string { return ICON; }

  async onOpen(): Promise<void> {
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
      },
    });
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
    if (clear) this.surface?.focus();
  }

  getViewData(): string {
    return this.surface?.getMarkdown() ?? this.data;
  }

  clear(): void {
    this.data = '';
  }
}
