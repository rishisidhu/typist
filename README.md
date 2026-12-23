<img src="docs/images/logo.svg" width="112" alt="Typist logo: a sheet with a T on it, coming up out of a teak roller">

# Typist

A distraction-free writing surface that behaves like a typewriter. The page sits on a roller,
the current line is always the one being typed, and every keystroke is struck onto the paper.

Typist is a plugin for Obsidian on the desktop. It edits your ordinary Markdown notes.

[![Watch the 38-second video: Typist, a typewriter for your notes](docs/images/video.jpg)](https://youtu.be/5ovbocVENJM)

![A teak typewriter under a lamp, with the first lines of a chapter on the paper](docs/images/typewriter.jpg)

## Installing

In Obsidian, open **Settings → Community plugins → Browse**, search for **Typist**, then install and
enable it. Until it is listed there, download `main.js`, `manifest.json` and `styles.css` from the
latest release into `.obsidian/plugins/typist/` in your vault, and enable **Typist** under
**Settings → Community plugins**.

To start, open a note and click the Typist icon (a sheet on a roller) in the ribbon, run the command **Typist: Open
current note**, or choose **Open in Typist** from a file's menu. Esc returns to the normal editor.

## Using it

| Shortcut | Action |
| --- | --- |
| ⌘ O | Pages of the current document |
| ⌥ ⌘ N | New page (inserts a page break at the cursor) |
| ⌘ . | Settings |
| ⌘ ⇧ E | Switch eraser (correction fluid / vanishing ink) |
| ⌘ ⇧ F | Fullscreen |
| ⌘ ⇧ ↩ | Focus mode |
| Esc | Back to the Markdown editor (Obsidian) |
| ⌥ ⌘ . | Fine-tuning panel |

The left roller knob opens the pages, the right knob opens settings, the lever starts a new page,
and the lamp switches the light. Scrolling turns the roller: it moves the cursor line by line and
the paper follows. Moving the mouse shows a shortcut bar and, on the left edge, + and − for the type size;
typing hides them.

## Markdown on the paper

The paragraph being typed shows its Markdown as typed. Every other paragraph shows it the way a
typist would mark it: links show only their text, underlined; `*emphasis*` is underlined;
`**strong**` is struck twice; `# Heading` is underlined capitals and `## Heading` underlined,
with the `#` marks in the left margin; quotes are indented five columns; list items hang under
their text; `---` is typed across the page. The note itself is never changed.

## Machine settings

**Full** shows the whole teak typewriter, **Roller only** just the roller, and **Paper only** a sheet
coming up through a slot in the desk. The typing line is at eye level in all three, so the first
line of a new page is in front of you rather than at the bottom of the screen. Changing the machine
changes nothing else.

| Roller only | Paper only |
| --- | --- |
| ![Only the wooden roller below the paper](docs/images/roller.jpg) | ![A full-width sheet coming up through a slot in the desk](docs/images/paper.jpg) |

Moving the mouse shows a **ruler** under the typing line with a margin stop at each end of the text.
Drag a stop to change how many letters fit on a line, from 30 up to the full width of the window;
double-click one to return to the standard 62. The letters stay the same size. Pulled all the way
out, the page follows the window as you resize it. If the window is too narrow for the line you
chose, the line is shorter until there is room. A page is always 40 lines, so longer lines mean
fewer pages; page breaks you put in yourself stay where they are. The commands **Move margins out**
and **Move margins in** do the same from the keyboard.

![The ruler under the typing line, with a margin stop at each end](docs/images/ruler.jpg)

The + and − at the left edge change the size of the letters, and nothing else.

Animations follow your system's **Reduce motion** setting.

## Focus mode

**⌘ ⇧ ↩**, **Focus** in the shortcut bar, or the command **Toggle focus mode** leaves only the
paper, in fullscreen. The machine, lamp, typebar, ruler and buttons are gone, and moving the mouse
brings none of them back. The page lies still on the desk, evenly lit, and the caret moves across
it from where your text ends. A page that fits the screen is shown whole; a taller one slides up
by a third of the screen when the caret nears the bottom. The type, its size and the sounds stay
the same. Backspace uses vanishing ink, since there is no typebar to apply correction fluid.
The shortcuts keep working: ⌘O for pages, ⌘. for settings, ⌥⌘N for a new page.

Esc, or leaving fullscreen, ends focus mode and keeps you in Typist; the next Esc returns to the
editor. Focus mode changes no setting, so the machine, eraser and lamp are as you left them.

## Switching notes

A tab showing Typist stays in Typist: open another note in it (from the file list, search, the
quick switcher or a link elsewhere) and it loads into the machine. **Back to editor**, or the
ribbon button, returns the tab to Obsidian's editor.

To have a note always open in Typist, add this to its properties:

```yaml
---
typist: true
---
```

**Back to editor** still works on such a note; it opens in Typist again the next time you open it.

## Links

Type `[[` and a list of notes appears at the typing line, narrowing as you type; aliases are
matched too, and `#` after a note's name lists its headings. Up and Down choose, Enter or Tab
writes the link, Esc closes the list. A name with no match is offered as a new note: the link is
written, and the note is created only when you ask for it from the copy holder.

![A list of two matching notes under the typing line](docs/images/links.jpg)

Click a link that is shown in typed form and the note appears on the copy holder beside the
machine; you keep typing. Scroll over the holder (or hold the pointer there and use the arrow
keys) to turn its pages. **Type on this** puts that note in the machine; **Cmd+[** brings back
the one before, at the same place. A link to a note that does not exist shows a card with
**Create note**. Option-click opens the note in a new tab, in Obsidian's editor. Esc puts the holder down.
On the paragraph being typed, a click edits the link instead.

![A linked note on the copy holder beside the typewriter](docs/images/copy-holder.jpg)

## Accessibility

A screen reader finds the page as one text field holding the current page's text, and reads, spells
and moves through it as usual. Page changes, settings, the page list, link suggestions and the copy
holder are announced. Everything on the machine can also be done from the keyboard or the command
palette. With **Reduce motion** on in the system settings, nothing moves.

## Documents and pages

A document is a single Markdown file. Pages are computed from the layout: a page holds 40 lines
of 62 characters (A4 at 1.5 line spacing; see the ruler above), and the next page feeds in automatically when it is full.
Only page breaks inserted by the user are written to the file, using the snippet Obsidian's PDF
export already honours:

```html
<div style="page-break-after: always; break-after: page;"></div>
```

A note's properties (frontmatter) are kept off the paper and written back unchanged, as are
existing page-break snippets and Windows line endings.

## Editing

Typist draws its own text, so it handles the usual editing keys itself: arrows (with Shift to
select), Option+arrows by word, Cmd+arrows to the line or document ends, Option+Up/Down by
paragraph, Page Up/Down by a page, Home/End, Option/Cmd+Backspace, Cmd+A, Cmd+Z and Cmd+Shift+Z,
and the Ctrl+A/E/B/F/N/P/H/D/K keys every Mac text field has. On Windows and Linux, Ctrl takes
the place of Cmd and Option. Click to place the caret, drag to select, double-click for a word,
triple-click for a paragraph. Input methods and dead keys compose in place. Undo groups typing
into phrases, and a paste is one step. Tabs advance to the next stop of four columns.

## Commands

Every Typist action is also an Obsidian command (Show pages, Show settings, New page, Switch
eraser, Toggle focus mode, Back to editor) with no default hotkey, so hotkeys can be assigned in Obsidian's settings.

## Privacy

Typist makes no network requests, collects nothing, and needs no account. It reads and writes only
notes in your vault, through Obsidian. A web link you click opens in your browser.

## Building from source

```sh
npm install
npm run build
```

| Output | Use |
| --- | --- |
| `dist/obsidian/typist/` | The Obsidian plugin: `main.js`, `manifest.json`, `styles.css` |
| `dist/web/index.html` | Standalone page; open it in a Chromium-based browser |

`npm run screenshots` takes this page's pictures again (it needs Chrome).

To try a build in a vault:

```sh
npm run install:obsidian -- "/path/to/test vault"
```

Pushing a tag that matches the version in `manifest.json` builds the plugin and drafts a release.

## Source

| Path | Contents |
| --- | --- |
| `src/surface/` | The typing surface: drawing the page, keyboard and mouse input, machine, lamp, sound and effects; mounts into any element |
| `src/editor/` | The text model: line breaking and pages (`layout.ts`), Markdown in typed form (`markdown.ts`), the link being typed (`links.ts`), character widths (`text.ts`), undo (`history.ts`) |
| `src/document.ts` | Markdown in and out: page breaks, frontmatter, line endings |
| `src/main.ts`, `src/view.ts` | The Obsidian plugin and its view |
| `web/standalone.js` | The standalone page, which stores the note in the browser (not part of the plugin) |

## Tests

`npm test` type-checks, builds, and runs these checks in headless Chrome or Node:

- `tests/document.test.mjs`: the Markdown round trip.
- `tests/layout.test.mjs`: line breaking, wide and combined characters, tabs, positions, pages
  and undo grouping.
- `tests/markdown.test.mjs`: how links, emphasis, headings, quotes, lists and code fences are
  shown off the typing paragraph.
- `tests/plugin.test.mjs`: which tabs show Typist, with a stand-in for Obsidian's workspace.
- `tests/links.test.mjs`: finding the `[[link]]` being typed at the caret.
- `tests/features.test.mjs`: every feature on the standalone page (typebar, keyboard, erasers,
  paste, paging, lamp, settings, persistence, machine modes), verified through what appears on
  the page.
- `tests/editor.test.mjs`: keyboard movement and selection, mouse, clipboard, input methods,
  undo, drawing, and typing speed on a 100-page note (under 16 ms a key).
- `tests/pane.test.mjs`: the surface mounted as the Obsidian view mounts it, in a pane beside a
  sidebar: geometry, keys and scrolling stay in the pane, saving through the host, tear-down.

Set `CHROME_PATH` if Chrome is not in the default macOS location.

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
