/**
 * Markdown in and out of the typing surface.
 *
 * The surface edits plain text. Page breaks are a form feed character (U+000C) in that text and
 * the page-break div used by Obsidian's PDF export in the note. A note's properties (YAML
 * frontmatter) are kept off the paper and restored on save, and Windows line endings survive
 * the round trip.
 */

/** The page-break div written for new breaks. */
export const BREAK_MD = '<div style="page-break-after: always; break-after: page;"></div>';

const BREAK_RE = /^[ \t]*<div\b[^>]*(?:page-break-after\s*:\s*always|break-after\s*:\s*page)[^>]*>\s*<\/div>[ \t]*$/gim;
const FRONTMATTER_RE = /^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/;

export interface ParsedNote {
  /** The text shown on the paper, with page breaks as form feeds. */
  text: string;
  /** What is needed to write the note back exactly as it was. */
  meta: NoteMeta;
}

export interface NoteMeta {
  /** Frontmatter block including its closing line break, or an empty string. */
  frontmatter: string;
  /** Line ending used by the note. */
  eol: '\n' | '\r\n';
  /** The original page-break markup, in order, so existing breaks are written back unchanged. */
  breaks: string[];
}

export const EMPTY_META: NoteMeta = { frontmatter: '', eol: '\n', breaks: [] };

export function parseNote(markdown: string): ParsedNote {
  const eol: NoteMeta['eol'] = markdown.includes('\r\n') ? '\r\n' : '\n';
  let body = eol === '\r\n' ? markdown.replace(/\r\n/g, '\n') : markdown;
  const fm = FRONTMATTER_RE.exec(body);
  const frontmatter = fm ? fm[0] : '';
  body = body.slice(frontmatter.length);
  const breaks: string[] = [];
  const text = body.replace(BREAK_RE, (m) => { breaks.push(m); return '\f'; });
  return { text, meta: { frontmatter, eol, breaks } };
}

export function serializeNote(text: string, meta: NoteMeta = EMPTY_META): string {
  let i = 0;
  const body = text.replace(/\f/g, () => meta.breaks[i++] ?? BREAK_MD);
  const out = meta.frontmatter + body;
  return meta.eol === '\r\n' ? out.replace(/\n/g, '\r\n') : out;
}
