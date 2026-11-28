# Typist

A distraction-free writing surface that behaves like a typewriter. The page sits on a roller,
the current line is always the one being typed, and every keystroke is struck onto the paper.

The goal is an Obsidian community plugin. This repository currently holds an interactive
prototype used to tune the look, feel and sound.

## Running the prototype

Open `prototype/index.html` in a Chromium-based browser (Chrome, Edge, Arc). No build step.

| Shortcut | Action |
| --- | --- |
| ⌘ O | Pages of the current document |
| ⌥ ⌘ N | New page (inserts a page break at the cursor) |
| ⌘ . | Settings |
| ⌘ ⇧ E | Switch eraser (correction fluid / vanishing ink) |
| ⌘ ⇧ F | Fullscreen |
| ⌥ ⌘ . | Fine-tuning panel (development) |

The left roller knob opens the pages, the right knob opens settings, the lever starts a new page,
and the lamp switches the light. Scrolling turns the roller: it moves the cursor line by line and
the paper follows. Moving the mouse shows a shortcut bar and, on the left edge, a type size bar; typing hides both.

## Documents and pages

A document is a single Markdown file. Pages are computed from the layout: a page holds 40 lines
of 62 characters (A4 at 1.5 line spacing), and the next page feeds in automatically when it is full.
Only page breaks inserted by the user are written to the file, using the snippet Obsidian's PDF
export already honours:

```html
<div style="page-break-after: always; break-after: page;"></div>
```

## Trying it in Obsidian (test build)

`plugin/` holds a test build of the Obsidian plugin. It opens a note in a Typist view that hosts
the prototype surface; Obsidian reads and saves the note, and settings are stored with the plugin.

```sh
npm run build
npm run install:obsidian -- "/path/to/test vault"
```

Then enable **Typist** under Settings → Community plugins. Open a note and use the keyboard ribbon
icon, the command **Typist: Open current note in Typist**, or **Open in Typist** in a file's menu.
Esc returns to the normal editor.

## Feature check

`npm install` once, then `npm test`. The check opens the prototype in headless Chrome and verifies
each feature (typebar, keyboard, erasers, paste, paging, lamp, settings, persistence, machine modes)
through what appears on the page. Set `CHROME_PATH` if Chrome is not in the default macOS location.
