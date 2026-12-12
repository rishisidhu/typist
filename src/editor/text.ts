/**
 * Characters as the typewriter sees them: user-perceived characters (grapheme clusters) and the
 * number of columns each one takes on the 62-column page.
 *
 * Most text is plain ASCII, where every character is one column; that path avoids the segmenter.
 */

/** Columns between tab stops. */
export const TAB = 4;

const ASCII_RE = /^[\x20-\x7e]*$/;
export const isPlainAscii = (s: string): boolean => ASCII_RE.test(s);

let segmenter: Intl.Segmenter | null = null;

/** Start offsets of each grapheme cluster in `s`, plus `s.length` at the end. */
export function clusterStarts(s: string): number[] {
  if (isPlainAscii(s)) return Array.from({ length: s.length + 1 }, (_, i) => i);
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const out: number[] = [];
  for (const seg of segmenter.segment(s)) out.push(seg.index);
  out.push(s.length);
  return out;
}

/** True for East Asian wide and fullwidth characters and emoji shown as pictures. */
function isWide(cp: number): boolean {
  return (cp >= 0x1100 && cp <= 0x115f)
    || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f)
    || (cp >= 0xac00 && cp <= 0xd7a3)
    || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe30 && cp <= 0xfe4f)
    || (cp >= 0xff00 && cp <= 0xff60)
    || (cp >= 0xffe0 && cp <= 0xffe6)
    || (cp >= 0x1f300 && cp <= 0x1f64f)
    || (cp >= 0x1f900 && cp <= 0x1f9ff)
    || (cp >= 0x20000 && cp <= 0x3fffd);
}

/**
 * Columns taken by one cluster, not counting tabs (see `layoutParagraph`).
 * Form feeds (page breaks), zero-width characters and other controls take none.
 */
export function clusterWidth(c: string): number {
  const cp = c.codePointAt(0) ?? 0;
  if (cp < 0x20 || cp === 0x7f) return 0;
  if (cp < 0x7f) return 1;
  if ((cp >= 0x200b && cp <= 0x200f) || cp === 0xfeff || (cp >= 0x2028 && cp <= 0x202e)) return 0;
  if (isWide(cp) || c.includes('️')) return 2;
  return 1;
}

/** Word characters for word-wise movement and double-click selection. */
const WORD_RE = /[\p{L}\p{N}\p{M}_'’]/u;
export const isWordChar = (c: string): boolean => WORD_RE.test(c);
export const isSpace = (c: string): boolean => c === ' ' || c === '\t' || c === '　';
