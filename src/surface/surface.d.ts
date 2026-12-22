export type Settings = Record<string, unknown>;

/** A linked note or file, as the copy holder shows it. */
export interface LinkedNote {
  kind: 'note' | 'image' | 'missing' | 'other';
  /** The note's name, or the link as written for a missing note. */
  title: string;
  /** The link as written (without any |label), passed back to createNote, typeOn and openInTab. */
  target: string;
  /** The note's Markdown. */
  markdown?: string;
  /** "#Heading" or "#^block" from the link, if any. */
  subpath?: string;
  /** Address of an image. */
  src?: string;
}

/** One row of the list shown while a [[link]] is typed. */
export interface LinkSuggestion {
  /** The name shown. */
  label: string;
  /** Shown after it in lighter type: a folder, or the note an alias belongs to. */
  detail?: string;
  /** What is written between the brackets. */
  target: string;
  /** Written after the target as |alias. */
  alias?: string;
}

export interface SurfaceHost {
  /** Initial note, or null until `load()` is called. */
  markdown?: string | null;
  settings?: Settings;
  /** True inside Obsidian: Esc and the "Editor" hint return to the Markdown editor. */
  embedded?: boolean;
  save?(markdown: string): void;
  saveSettings?(settings: Settings): void;
  exit?(): void;
  /** Look up a link for the copy holder. Without it, links to notes do nothing. */
  openLink?(target: string): Promise<LinkedNote>;
  /**
   * Called when a [[link]] is begun. Returns a function giving the suggestions for what has been
   * typed after the brackets, best first. Without it no list is shown.
   */
  linkSuggester?(): (query: string) => LinkSuggestion[];
  /** Create the note a link points at, then describe it. */
  createNote?(target: string): Promise<LinkedNote>;
  /** Put the linked note in the machine instead of the current one. */
  typeOn?(target: string): void;
  /** Open the linked note in an ordinary tab. */
  openInTab?(target: string): void;
  /** Open a web address (defaults to window.open). */
  openExternal?(url: string): void;
}

export interface Surface {
  load(markdown: string, settings?: Settings): void;
  getMarkdown(): string | null;
  flush(): void;
  focus(): void;
  /** The text on the paper, with page breaks as form feeds. */
  text(): string;
  /** The selection as offsets into text(). */
  selection(): { anchor: number; head: number };
  select(anchor: number, head?: number): void;
  /** Type text at the selection as one undoable step. */
  insert(text: string): void;
  undo(): void;
  redo(): void;
  settings(): Settings;
  togglePages(): void;
  toggleSettings(): void;
  /** Close whatever is open over the page, then leave focus mode; false if neither applied. */
  escape(): boolean;
  newPage(): void;
  toggleEraser(): void;
  /** Move the margins: 1 for longer lines, -1 for shorter. */
  moveMargins(dir: 1 | -1): void;
  /** Take over settings changed elsewhere, without saving them again. */
  setSettings(settings: Settings): void;
  toggleFullscreen(): void;
  /** Only the paper, in fullscreen. Never saved; leaving it restores everything as it was. */
  toggleFocus(): void;
  /** Whether focus mode is on. */
  focused(): boolean;
  destroy(): void;
}

export const DEFAULTS: Settings;

export function createSurface(options: {
  mount: HTMLElement;
  shadow?: boolean;
  host?: SurfaceHost;
}): Surface;
