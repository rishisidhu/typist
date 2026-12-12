export type Settings = Record<string, unknown>;

export interface SurfaceHost {
  /** Initial note, or null until `load()` is called. */
  markdown?: string | null;
  settings?: Settings;
  /** True inside Obsidian: Esc and the "Editor" hint return to the Markdown editor. */
  embedded?: boolean;
  save?(markdown: string): void;
  saveSettings?(settings: Settings): void;
  exit?(): void;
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
  /** Close whatever is open over the page; false if nothing was open. */
  escape(): boolean;
  newPage(): void;
  toggleEraser(): void;
  toggleFullscreen(): void;
  destroy(): void;
}

export const DEFAULTS: Settings;

export function createSurface(options: {
  mount: HTMLElement;
  shadow?: boolean;
  host?: SurfaceHost;
}): Surface;
