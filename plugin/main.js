/*
 * Typist: test build of the Obsidian plugin.
 *
 * A note opens in a dedicated view that hosts the writing surface (typist.html) in a frame.
 * Obsidian reads and saves the note as usual; the view passes the Markdown to the surface
 * and receives every change back. Settings are stored with the plugin's data.
 */
const { Plugin, TextFileView, Notice } = require('obsidian');

const VIEW_TYPE = 'typist';
const ICON = 'keyboard';

class TypistView extends TextFileView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.frame = null;
    this.frameReady = false;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return this.file ? this.file.basename : 'Typist'; }
  getIcon() { return ICON; }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('typist-host');
    this.frame = this.contentEl.createEl('iframe', { cls: 'typist-frame' });
    this.frame.setAttribute('allow', 'fullscreen; autoplay');
    this.frame.srcdoc = this.plugin.surfaceHtml;
    this.registerDomEvent(window, 'message', (event) => this.onMessage(event));
  }

  async onClose() {
    this.frameReady = false;
    this.contentEl.empty();
  }

  // Obsidian calls this when the file is loaded or changed on disk.
  setViewData(data, clear) {
    this.data = data;
    if (this.frameReady) this.sendNote();
  }

  getViewData() { return this.data; }

  clear() { this.data = ''; }

  sendNote() {
    this.frame.contentWindow.postMessage(
      { type: 'typist:load', markdown: this.data, settings: this.plugin.settings }, '*');
  }

  async onMessage(event) {
    if (!this.frame || event.source !== this.frame.contentWindow || !event.data) return;
    const msg = event.data;
    if (msg.type === 'typist:ready') {
      this.frameReady = true;
      this.sendNote();
      this.frame.focus();
    } else if (msg.type === 'typist:change') {
      if (msg.markdown !== this.data) {
        this.data = msg.markdown;
        this.requestSave();
      }
    } else if (msg.type === 'typist:settings') {
      this.plugin.settings = msg.settings;
      await this.plugin.saveData(this.plugin.settings);
    } else if (msg.type === 'typist:exit') {
      await this.plugin.closeTypist(this.leaf);
    }
  }
}

module.exports = class TypistPlugin extends Plugin {
  async onload() {
    this.settings = (await this.loadData()) || {};
    const html = await this.app.vault.adapter.read(`${this.manifest.dir}/typist.html`);
    // The surface checks this flag to load and save through the plugin instead of the browser.
    this.surfaceHtml = html.replace('<head>', '<head><script>window.TYPIST_EMBED = true;</script>');

    this.registerView(VIEW_TYPE, (leaf) => new TypistView(leaf, this));

    this.addRibbonIcon(ICON, 'Open in Typist', () => {
      const view = this.app.workspace.getActiveViewOfType(TypistView);
      if (view) this.closeTypist(view.leaf);
      else this.openActiveFile();
    });

    this.addCommand({
      id: 'open-in-typist',
      name: 'Open current note in Typist',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const ok = file && file.extension === 'md' && !this.app.workspace.getActiveViewOfType(TypistView);
        if (ok && !checking) this.openFile(file);
        return !!ok;
      },
    });

    this.addCommand({
      id: 'back-to-editor',
      name: 'Back to editor',
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(TypistView);
        if (view && !checking) this.closeTypist(view.leaf);
        return !!view;
      },
    });

    // Obsidian's status bar floats over the bottom of the view, so hide it while Typist is active.
    const syncStatusBar = () => document.body.toggleClass('typist-active',
      !!this.app.workspace.getActiveViewOfType(TypistView));
    this.registerEvent(this.app.workspace.on('active-leaf-change', syncStatusBar));
    this.registerEvent(this.app.workspace.on('layout-change', syncStatusBar));
    this.app.workspace.onLayoutReady(syncStatusBar);

    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (!file || file.extension !== 'md') return;
      menu.addItem((item) => item
        .setTitle('Open in Typist')
        .setIcon(ICON)
        .onClick(() => this.openFile(file)));
    }));
  }

  onunload() {
    document.body.removeClass('typist-active');
  }

  openActiveFile() {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      new Notice('Open a note first, then choose Open in Typist.');
      return;
    }
    this.openFile(file);
  }

  async openFile(file) {
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE, state: { file: file.path }, active: true });
  }

  /** Save and return the tab to the normal Markdown editor for the same note. */
  async closeTypist(leaf) {
    const view = leaf.view;
    if (!(view instanceof TypistView) || !view.file) return;
    const path = view.file.path;
    await view.save();
    await leaf.setViewState({ type: 'markdown', state: { file: path, mode: 'source' }, active: true });
  }
};
