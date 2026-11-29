# Typist

A distraction-free writing surface that behaves like a typewriter. The page sits on a roller,
the current line is always the one being typed, and every keystroke is struck onto the paper.

Typist is an Obsidian plugin (in development) with a standalone browser page built from the
same source.

## Building

```sh
npm install
npm run build
```

| Output | Use |
| --- | --- |
| `dist/obsidian/typist/` | The Obsidian plugin: `main.js`, `manifest.json`, `styles.css` |
| `dist/web/index.html` | Standalone page; open it in a Chromium-based browser |

## Using it

| Shortcut | Action |
| --- | --- |
| ⌘ O | Pages of the current document |
| ⌥ ⌘ N | New page (inserts a page break at the cursor) |
| ⌘ . | Settings |
| ⌘ ⇧ E | Switch eraser (correction fluid / vanishing ink) |
| ⌘ ⇧ F | Fullscreen |
| Esc | Back to the Markdown editor (Obsidian) |
| ⌥ ⌘ . | Fine-tuning panel (development) |

The left roller knob opens the pages, the right knob opens settings, the lever starts a new page,
and the lamp switches the light. Scrolling turns the roller: it moves the cursor line by line and
the paper follows. Moving the mouse shows a shortcut bar and, on the left edge, a type size bar;
typing hides both.

## Documents and pages

A document is a single Markdown file. Pages are computed from the layout: a page holds 40 lines
of 62 characters (A4 at 1.5 line spacing), and the next page feeds in automatically when it is full.
Only page breaks inserted by the user are written to the file, using the snippet Obsidian's PDF
export already honours:

```html
<div style="page-break-after: always; break-after: page;"></div>
```

A note's properties (frontmatter) are kept off the paper and written back unchanged, as are
existing page-break snippets and Windows line endings.

## Trying it in Obsidian

```sh
npm run build
npm run install:obsidian -- "/path/to/test vault"
```

Then enable **Typist** under Settings → Community plugins (or reload Obsidian if it was already
enabled). Open a note and use the keyboard ribbon icon, the command **Typist: Open current note in
Typist**, or **Open in Typist** in a file's menu. Esc returns to the normal editor.

Every Typist action is also an Obsidian command (Show pages, Show settings, New page, Switch
eraser, Back to editor) with no default hotkey, so hotkeys can be assigned in Obsidian's settings.

## Source

| Path | Contents |
| --- | --- |
| `src/surface/` | The typing surface: paper, machine, lamp, sound and effects; mounts into any element |
| `src/document.ts` | Markdown in and out: page breaks, frontmatter, line endings |
| `src/main.ts`, `src/view.ts` | The Obsidian plugin and its view |
| `src/web.js` | The standalone page, which stores the note in the browser |

## Tests

`npm test` type-checks, builds, and runs three checks in headless Chrome or Node:

- `tests/document.test.mjs`: the Markdown round trip.
- `tests/features.test.mjs`: every feature on the standalone page (typebar, keyboard, erasers,
  paste, paging, lamp, settings, persistence, machine modes), verified through what appears on
  the page.
- `tests/pane.test.mjs`: the surface mounted as the Obsidian view mounts it, in a pane beside a
  sidebar: geometry, keys and scrolling stay in the pane, saving through the host, tear-down.

Set `CHROME_PATH` if Chrome is not in the default macOS location.
