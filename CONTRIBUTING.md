# Contributing to Typist

Thank you for helping. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug

[Open an issue](https://github.com/rishisidhu/typist/issues/new/choose) and include:

- what you did, what you expected, and what happened instead;
- your Typist version (Settings → Community plugins) and Obsidian version (Settings → General);
- your operating system, and your theme if it isn't the default;
- a screenshot or short screen recording if the problem is something you see.

If the problem involves a particular note, a few lines that reproduce it are enough. Please don't
share notes you would rather keep private.

## Suggesting an idea

Open an issue and describe what you were trying to write and where Typist got in the way. Typist
aims to feel like a typewriter without getting in your way: the line being typed stays in one
place while the paper rolls, mistakes are corrected visibly rather than forbidden, and nothing
slows the writer down. Ideas that fit that are the easiest to take on.

## Working on the code

You need Node.js 22 or later, and Google Chrome for the tests.

```sh
npm install
npm run build
npm test
```

`npm test` type-checks, builds, and runs every check in headless Chrome and Node. Set
`CHROME_PATH` if Chrome is not in the default macOS location. The README's
[Source](README.md#source) and [Tests](README.md#tests) sections say what lives where.

To try your build in Obsidian, use a vault set aside for testing:

```sh
npm run install:obsidian -- "/path/to/test vault"
```

Then run **Reload app without saving** from Obsidian's command palette.

## Pull requests

- Keep each pull request to one change, and say in the description what it changes for the writer.
- Run `npm test` before opening it, and add a check for anything you fix or add.
- Follow Obsidian's [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines):
  no default hotkeys, no network requests, styles in CSS rather than set from code.
- Typing speed matters most. Nothing may delay a letter reaching the page.
- CSS must work in the oldest Obsidian that Typist supports (1.5.7). Obsidian's plugin review
  flags newer features.

Releases are made by the maintainer: pushing a tag that matches `manifest.json` drafts one.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
