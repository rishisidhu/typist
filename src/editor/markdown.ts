/**
 * How a paragraph of Markdown is shown on the paper. Typewriters had one typeface and one size,
 * so structure is shown the way typists marked it: underlining, striking twice, indenting.
 *
 * Off the typing paragraph, markers such as `**`, `[[` and `](url)` take no columns (`hidden`);
 * on the typing paragraph everything is shown as typed. Styles apply to both, so a word turns
 * underlined as soon as its closing `*` is typed.
 */

export type Mark = 'em' | 'strong' | 'strike' | 'link' | 'h1' | 'h2' | 'code';

export interface ParaStyle {
  /** Ranges [from, to) shown with no width when the paragraph is not the one being typed. */
  hidden: [number, number][];
  /** Styled ranges [from, to). */
  marks: { from: number; to: number; mark: Mark; target?: string }[];
  /** Block kind, for the renderer. */
  block: 'plain' | 'heading' | 'quote' | 'list' | 'rule' | 'fence' | 'code';
  /** Heading level (1 to 6) or 0. Off the typing paragraph the `#` marks sit in the left margin. */
  level: number;
  /** Columns before the first line and before continuation lines, off the typing paragraph. */
  indent: number;
  hang: number;
  /** Continuation indent while typing (a list keeps its hanging indent as typed). */
  liveHang: number;
}

const PLAIN: ParaStyle = { hidden: [], marks: [], block: 'plain', level: 0, indent: 0, hang: 0, liveHang: 0 };

const FENCE_RE = /^ {0,3}(```|~~~)/;
const HEADING_RE = /^(#{1,6})([ \t]+|$)/;
const QUOTE_RE = /^ {0,3}>[ \t]?/;
const LIST_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
const RULE_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** Whether this paragraph opens or closes a fenced code block. */
export const isFence = (text: string): boolean => FENCE_RE.test(text);

/** Columns a run of leading whitespace takes (tabs stop every four). */
function cols(s: string): number {
  let c = 0;
  for (const ch of s) c = ch === '\t' ? c + 4 - (c % 4) : c + 1;
  return c;
}

/** The style of one paragraph. `inFence` is true inside a fenced code block. */
export function styleParagraph(text: string, inFence: boolean): ParaStyle {
  if (isFence(text)) return { ...PLAIN, block: 'fence' };
  if (inFence) return { ...PLAIN, block: 'code' };
  if (!text) return PLAIN;
  const st: ParaStyle = { hidden: [], marks: [], block: 'plain', level: 0, indent: 0, hang: 0, liveHang: 0 };
  let body = 0;
  let m: RegExpExecArray | null;
  if (RULE_RE.test(text)) {
    st.block = 'rule';
    st.hidden.push([0, text.length]);
    return st;
  }
  if ((m = HEADING_RE.exec(text))) {
    st.block = 'heading'; st.level = m[1].length;
    body = m[0].length;
    st.hidden.push([0, body]);
    if (st.level <= 2 && body < text.length) st.marks.push({ from: body, to: text.length, mark: st.level === 1 ? 'h1' : 'h2' });
  } else if ((m = QUOTE_RE.exec(text))) {
    st.block = 'quote';
    body = m[0].length;
    st.hidden.push([0, body]);
    st.indent = st.hang = 5;
  } else if ((m = LIST_RE.exec(text))) {
    st.block = 'list';
    body = m[0].length;
    st.hang = st.liveHang = cols(m[0]);
  }
  inline(text, body, text.length, st);
  return st;
}

const INLINE_RE = new RegExp([
  /(`+)([^`]|[^`].*?[^`])\1(?!`)/.source,                          // 1-2 `code`
  /(!?)\[\[([^\]\n|]+?)(?:\|([^\]\n]+?))?\]\]/.source,              // 3-5 [[target|label]]
  /(!?)\[((?:[^\][]|\[[^\]]*\])+)\]\(([^()\s]*(?:\([^()\s]*\))?[^()\s]*)(?:\s+"[^"]*")?\)/.source,  // 6-8 [text](url)
  /\*\*\*(?=[^\s*])([\s\S]*?[^\s*])\*\*\*/.source,                  // 9 ***strong emphasis***
  /\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/.source,                        // 10 **strong**
  /(?<![\p{L}\p{N}])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}])/u.source,  // 11 __strong__
  /\*(?=[^\s*])([\s\S]*?[^\s*])\*/.source,                          // 12 *emphasis*
  /(?<![\p{L}\p{N}])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\p{L}\p{N}])/u.source,  // 13 _emphasis_
  /~~(?=\S)([\s\S]*?\S)~~/.source,                                  // 14 ~~strike~~
].join('|'), 'gu');

/** Styles inside [from, to) of `text`, appended to `st`. */
function inline(text: string, from: number, to: number, st: ParaStyle): void {
  const re = new RegExp(INLINE_RE.source, 'gu');
  re.lastIndex = from;
  const src = text.slice(0, to);
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const a = m.index, b = a + m[0].length;
    if (m[1] !== undefined) {                                   // `code`: as typed, nothing inside is parsed
      st.marks.push({ from: a, to: b, mark: 'code' });
    } else if (m[4] !== undefined) {                            // [[target|label]]
      const open = a + m[3].length + 2;                         // after ![[ or [[
      const label = m[5] !== undefined ? b - 2 - m[5].length : open;
      st.hidden.push([a, label], [b - 2, b]);
      st.marks.push({ from: label, to: b - 2, mark: 'link', target: m[4] });
    } else if (m[7] !== undefined) {                            // [text](url)
      const t0 = a + m[6].length + 1, t1 = t0 + m[7].length;
      st.hidden.push([a, t0], [t1, b]);
      st.marks.push({ from: t0, to: t1, mark: 'link', target: m[8] });
      inline(text, t0, t1, st);
    } else if (m[9] !== undefined) {                            // ***strong emphasis***
      st.hidden.push([a, a + 3], [b - 3, b]);
      st.marks.push({ from: a + 3, to: b - 3, mark: 'strong' }, { from: a + 3, to: b - 3, mark: 'em' });
      inline(text, a + 3, b - 3, st);
    } else {
      const strong = m[10] !== undefined || m[11] !== undefined;
      const mark = strong ? 'strong' : m[14] !== undefined ? 'strike' : 'em';
      const len = mark === 'em' ? 1 : 2;
      st.hidden.push([a, a + len], [b - len, b]);
      st.marks.push({ from: a + len, to: b - len, mark });
      inline(text, a + len, b - len, st);
    }
  }
}
