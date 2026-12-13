/**
 * The manuscript as paragraphs laid out on the page: line breaking at 62 columns, pages of 40
 * lines, and conversion between text offsets and (line, column) positions.
 *
 * Every character has a whole number of columns (Courier New is monospaced), so layout is plain
 * arithmetic and needs no measuring in the browser. Each paragraph is laid out on its own and
 * kept until it changes, so an edit re-lays out only the paragraphs it touches.
 */
import { TAB, clusterStarts, clusterWidth, isPlainAscii, isSpace, isWordChar } from './text.ts';
import { isFence, styleParagraph, type ParaStyle } from './markdown.ts';

export const COLS = 62;
export const PAGE_LINES = 40;

export interface ParaLayout {
  /** Offset (within the paragraph) where each visual line starts; the first is 0. */
  lines: number[];
  /** Column where each visual line ends, trailing spaces included (they may hang past the margin). */
  ends: number[];
  /** Visual lines that hold a page break (form feed). */
  ff: number[];
  /** Cluster starts and their columns, plus the paragraph length; null when every character is one column. */
  cs: number[] | null;
  x: number[] | null;
  /** Column where the first line starts, and where the lines after it start. */
  indent: number;
  hang: number;
}

export interface LayoutOptions {
  /** Ranges [from, to) that take no columns (Markdown markers off the typing paragraph). */
  hidden?: [number, number][];
  indent?: number;
  hang?: number;
}

/**
 * Break a paragraph into lines the way a typewriter fills them: each character lands where it is
 * struck, and a character that would pass the margin starts the next line on its own (words are
 * never moved down whole). Spaces at the end of a line hang in the margin, so a line never starts
 * with the space that ended the one before.
 */
export function layoutParagraph(s: string, opts: LayoutOptions = {}, cols = COLS): ParaLayout {
  const ff: number[] = [];
  const lines = [0], ends: number[] = [];
  const indent = opts.indent ?? 0, hang = opts.hang ?? 0;
  const hidden = (opts.hidden ?? []).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  if (!hidden.length && !indent && !hang && isPlainAscii(s)) {
    let col = 0;
    for (let i = 0; i < s.length; i++) {
      if (s.charCodeAt(i) !== 32 && col >= cols) { ends.push(col); lines.push(i); col = 0; }
      col++;
    }
    ends.push(col);
    return { lines, ends, ff, cs: null, x: null, indent: 0, hang: 0 };
  }
  const cs = clusterStarts(s), n = cs.length - 1, x = new Array<number>(n + 1);
  let col = indent, h = 0;
  const lineStart = () => (lines.length === 1 ? indent : hang);
  for (let k = 0; k < n; k++) {
    while (h < hidden.length && hidden[h][1] <= cs[k]) h++;
    if (h < hidden.length && hidden[h][0] <= cs[k]) { x[k] = col; continue; }   // a marker: no columns
    const c = s.slice(cs[k], cs[k + 1]);
    if (c === '\t' || isSpace(c)) { x[k] = col; col += c === '\t' ? TAB - (col % TAB) : clusterWidth(c); continue; }
    const w = clusterWidth(c);
    if (w > 0 && col + w > cols && col > lineStart()) { ends.push(col); lines.push(cs[k]); col = hang; }
    x[k] = col; col += w;
  }
  x[n] = col; ends.push(col);
  for (let i = s.indexOf('\f'); i !== -1; i = s.indexOf('\f', i + 1)) {
    let li = lines.length - 1;
    while (li > 0 && lines[li] > i) li--;
    if (ff[ff.length - 1] !== li) ff.push(li);
  }
  return { lines, ends, ff, cs, x, indent, hang };
}

/** Position on the page: visual line (counted from the top of the document) and column. */
export interface Pos { line: number; col: number }
/** A laid out character: its text, line and column and the columns it takes. */
export interface CharBox { ch: string; offset: number; line: number; col: number; width: number }

export class Doc {
  private paras: string[];
  private lay: (ParaLayout | null)[];
  /** Markdown style of each paragraph, and whether it was styled as inside a code fence. */
  private sty: (ParaStyle | null)[];
  private styFence: boolean[] = [];
  /** Whether a code fence is open after each paragraph. */
  private fenceAfter: boolean[] = [];
  /** A number for each layout, so the renderer can tell when a paragraph was laid out again. */
  private ids: number[] = [];
  private nextId = 1;
  /** The paragraph being typed: shown as typed, with no markers hidden. */
  private livePara = -1;
  /** Offset of each paragraph's first character and its first visual line; valid below `dirty`. */
  private start: number[] = [];
  private first: number[] = [];
  private dirty = 0;
  private len = 0;

  private columns: number;

  constructor(text = '', columns = COLS) {
    this.columns = columns;
    this.paras = text.split('\n');
    this.lay = this.paras.map(() => null);
    this.sty = this.paras.map(() => null);
    this.len = text.length;
    this.sync();
  }

  private layout(i: number): void {
    const st = this.sty[i]!, live = i === this.livePara;
    this.lay[i] = layoutParagraph(this.paras[i], live
      ? { hang: st.liveHang }
      : { hidden: st.hidden, indent: st.indent, hang: st.hang }, this.columns);
    this.ids[i] = this.nextId++;
  }

  /** Characters per line. Changing it lays the whole note out again. */
  get cols(): number { return this.columns; }
  set cols(n: number) {
    if (n === this.columns) return;
    this.columns = n;
    this.lay = this.paras.map(() => null);
    this.dirty = 0;
    this.sync();
  }

  /** Make paragraph `p` the one being typed. Returns true if anything was laid out again. */
  setLive(p: number): boolean {
    if (p === this.livePara) return false;
    const old = this.livePara;
    this.livePara = p;
    this.sync();
    for (const i of [old, p]) if (i >= 0 && i < this.paras.length) {
      const L = this.lay[i]!, st = this.sty[i]!;
      const plain = !st.hidden.length && !st.indent && st.hang === st.liveHang;
      if (plain) continue;   // looks the same either way
      this.layout(i);
      if (this.lay[i]!.lines.length !== L.lines.length) this.dirty = Math.min(this.dirty, i);
    }
    return true;
  }
  get live(): number { return this.livePara; }
  /** The Markdown style of paragraph `i`. */
  style(i: number): ParaStyle { this.sync(); return this.sty[i]!; }
  /** Changes whenever paragraph `i` is laid out again. */
  layoutId(i: number): number { this.sync(); return this.ids[i]; }

  get length(): number { return this.len; }
  get paragraphCount(): number { return this.paras.length; }
  text(): string { return this.paras.join('\n'); }

  /** Bring offsets, line numbers, styles and layouts up to date from the first changed paragraph. */
  private sync(): void {
    const n = this.paras.length;
    if (this.dirty >= n && this.start.length === n) return;
    this.start.length = n; this.first.length = n;
    let i = Math.min(this.dirty, n);
    let off = i === 0 ? 0 : this.start[i - 1] + this.paras[i - 1].length + 1;
    let line = i === 0 ? 0 : this.first[i - 1] + this.lay[i - 1]!.lines.length;
    let fence = i === 0 ? false : this.fenceAfter[i - 1];
    for (; i < n; i++) {
      // A paragraph is styled again when it changed or when a code fence above it opened or closed.
      if (!this.sty[i] || this.styFence[i] !== fence) {
        this.sty[i] = styleParagraph(this.paras[i], fence);
        this.styFence[i] = fence;
        this.lay[i] = null;
      }
      if (!this.lay[i]) this.layout(i);
      this.fenceAfter[i] = fence = fence !== isFence(this.paras[i]);
      this.start[i] = off; this.first[i] = line;
      off += this.paras[i].length + 1; line += this.lay[i]!.lines.length;
    }
    this.dirty = n;
  }

  /** Index of the paragraph holding `offset` (an offset on a line break belongs to the paragraph before it). */
  paraAt(offset: number): number {
    this.sync();
    let lo = 0, hi = this.paras.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.start[m] <= offset) lo = m; else hi = m - 1; }
    return lo;
  }
  private paraOfLine(line: number): number {
    this.sync();
    let lo = 0, hi = this.paras.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.first[m] <= line) lo = m; else hi = m - 1; }
    return lo;
  }
  paraStart(i: number): number { this.sync(); return this.start[i]; }
  paraText(i: number): string { return this.paras[i]; }

  get lineCount(): number {
    this.sync();
    const n = this.paras.length - 1;
    return this.first[n] + this.lay[n]!.lines.length;
  }

  slice(a: number, b: number): string {
    a = Math.max(0, a); b = Math.min(this.len, b);
    if (b <= a) return '';
    const pa = this.paraAt(a), pb = this.paraAt(b);
    if (pa === pb) return this.paras[pa].slice(a - this.start[pa], b - this.start[pa]);
    const parts = [this.paras[pa].slice(a - this.start[pa])];
    for (let i = pa + 1; i < pb; i++) parts.push(this.paras[i]);
    parts.push(this.paras[pb].slice(0, b - this.start[pb]));
    return parts.join('\n');
  }

  /** Replace [from, to) with `insert` and lay out the paragraphs it touched. Returns the removed text. */
  replace(from: number, to: number, insert: string): string {
    from = Math.max(0, Math.min(from, this.len)); to = Math.max(from, Math.min(to, this.len));
    const removed = this.slice(from, to);
    const pa = this.paraAt(from), pb = this.paraAt(to);
    const text = this.paras[pa].slice(0, from - this.start[pa]) + insert + this.paras[pb].slice(to - this.start[pb]);
    const parts = text.split('\n'), empty = parts.map(() => null);
    const splice = <T>(a: T[], items: T[]): T[] => {
      if (items.length < 5000) { a.splice(pa, pb - pa + 1, ...items); return a; }
      return a.slice(0, pa).concat(items, a.slice(pb + 1));
    };
    this.paras = splice(this.paras, parts);
    this.lay = splice<ParaLayout | null>(this.lay, empty);
    this.sty = splice<ParaStyle | null>(this.sty, empty);
    this.styFence = splice(this.styFence, parts.map(() => false));
    this.fenceAfter = splice(this.fenceAfter, parts.map(() => false));
    this.ids = splice(this.ids, parts.map(() => 0));
    // The edit happens where the caret is, so the paragraph it ends in stays the typing one.
    if (this.livePara > pb) this.livePara += parts.length - (pb - pa + 1);
    else if (this.livePara >= pa) this.livePara = pa + parts.length - 1;
    this.dirty = Math.min(this.dirty, pa);
    this.len += insert.length - removed.length;
    return removed;
  }

  /* ---------- offsets and positions ---------- */

  private lineIn(L: ParaLayout, o: number): number {
    let li = L.lines.length - 1;
    while (li > 0 && L.lines[li] > o) li--;
    return li;
  }
  private colIn(L: ParaLayout, li: number, o: number): number {
    if (!L.cs || !L.x) return o - L.lines[li];
    return L.x[bsearch(L.cs, o)];
  }

  /** Line and column of the caret at `offset`. At a soft wrap the caret sits at the start of the next line. */
  posOf(offset: number): Pos {
    offset = Math.max(0, Math.min(offset, this.len));
    const p = this.paraAt(offset), L = this.lay[p]!, o = offset - this.start[p];
    const li = this.lineIn(L, o);
    return { line: this.first[p] + li, col: Math.min(this.colIn(L, li, o), this.columns) };
  }

  /** The visual line: its offsets [start, end) (end before any line break) and end column. */
  line(line: number): { start: number; end: number; startCol: number; endCol: number; last: boolean; para: number; index: number } {
    line = Math.max(0, Math.min(line, this.lineCount - 1));
    const p = this.paraOfLine(line), L = this.lay[p]!, li = line - this.first[p], s = this.start[p];
    const last = li === L.lines.length - 1;
    return {
      start: s + L.lines[li], end: s + (last ? this.paras[p].length : L.lines[li + 1]),
      startCol: li === 0 ? L.indent : L.hang, endCol: L.ends[li], last, para: p, index: li,
    };
  }
  lineText(line: number): string {
    const r = this.line(line);
    return this.slice(r.start, r.end);
  }

  /** The caret offset on `line` nearest to column `col`. A wrapped line keeps the caret on itself. */
  offsetAt(line: number, col: number): number {
    if (line < 0) return 0;
    if (line >= this.lineCount) return this.len;
    const r = this.line(line), L = this.lay[r.para]!, s = this.start[r.para];
    let best: number;
    if (!L.cs || !L.x) best = r.start + Math.max(0, Math.min(Math.round(col), r.end - r.start));
    else {
      const k0 = bsearch(L.cs, r.start - s), k1 = bsearch(L.cs, r.end - s);
      best = r.start; let d = Infinity;
      for (let k = k0; k <= k1; k++) {
        const c = k === k1 ? r.endCol : L.x[k], dd = Math.abs(c - col);
        if (dd <= d) { d = dd; best = s + L.cs[k]; }   // on a tie, after any hidden markers
      }
    }
    if (!r.last && best >= r.end) best = this.prevBoundary(r.end);
    return best;
  }

  /** The visible character under column `col` of `line` (not a caret position), or -1 if there is none. */
  charAt(line: number, col: number): number {
    if (line < 0 || line >= this.lineCount) return -1;
    const r = this.line(line);
    for (const b of this.boxes(r.start, r.end)) if (b.width && b.col <= col && col < b.col + b.width) return b.offset;
    return -1;
  }
  /** Whether `offset` is in a fenced code block. */
  inFence(offset: number): boolean {
    const p = this.paraAt(offset);
    this.style(p);   // brings the fence state up to date
    return this.styFence[p] || this.fenceAfter[p];
  }
  /** The link covering `offset`, as written in the note ("Note#Heading" or a web address), or null. */
  linkAt(offset: number): string | null {
    const p = this.paraAt(offset), o = offset - this.paraStart(p);
    const m = this.style(p).marks.find((x) => x.mark === 'link' && x.from <= o && o < x.to);
    return m?.target ?? null;
  }

  /** The characters in [a, b) with their positions, one entry per cluster. */
  boxes(a: number, b: number): CharBox[] {
    const out: CharBox[] = [];
    a = Math.max(0, a); b = Math.min(this.len, b);
    if (b <= a) return out;
    for (let p = this.paraAt(a); p < this.paras.length; p++) {
      const s = this.start[p], t = this.paras[p], L = this.lay[p]!;
      if (s > b) break;
      const from = Math.max(a, s) - s, to = Math.min(b, s + t.length) - s;
      const cs = L.cs;
      let li = this.lineIn(L, from);
      if (!cs || !L.x) {
        for (let o = from; o < to; o++) {
          while (li + 1 < L.lines.length && L.lines[li + 1] <= o) li++;
          out.push({ ch: t[o], offset: s + o, line: this.first[p] + li, col: o - L.lines[li], width: 1 });
        }
      } else {
        for (let k = bsearch(cs, from); k < cs.length - 1 && cs[k] < to; k++) {
          while (li + 1 < L.lines.length && L.lines[li + 1] <= cs[k]) li++;
          const ch = t.slice(cs[k], cs[k + 1]);
          const wraps = li + 1 < L.lines.length && L.lines[li + 1] === cs[k + 1];
          const next = wraps ? L.ends[li] : L.x[k + 1];
          out.push({ ch, offset: s + cs[k], line: this.first[p] + li, col: L.x[k], width: Math.max(0, next - L.x[k]) });
        }
      }
      if (s + t.length < b) out.push({ ch: '\n', offset: s + t.length, line: this.first[p] + L.lines.length - 1, col: L.ends[L.lines.length - 1], width: 0 });
    }
    return out;
  }

  /* ---------- movement ---------- */

  prevBoundary(offset: number): number {
    if (offset <= 0) return 0;
    const p = this.paraAt(offset), o = offset - this.start[p], cs = this.lay[p]!.cs;
    if (o === 0) return offset - 1;
    if (!cs) return offset - 1;
    return this.start[p] + cs[bsearch(cs, o - 1)];
  }
  nextBoundary(offset: number): number {
    if (offset >= this.len) return this.len;
    const p = this.paraAt(offset), o = offset - this.start[p], t = this.paras[p], cs = this.lay[p]!.cs;
    if (o >= t.length) return offset + 1;
    if (!cs) return offset + 1;
    return this.start[p] + cs[bsearch(cs, o) + 1];
  }

  /** Start of the word before `offset` (Option+Left on macOS). */
  wordLeft(offset: number): number {
    const p = this.paraAt(offset), s = this.start[p], t = this.paras[p];
    let o = offset - s;
    if (o === 0) return Math.max(0, offset - 1);
    while (o > 0 && !isWordChar(t[o - 1])) o--;
    while (o > 0 && isWordChar(t[o - 1])) o--;
    return s + o;
  }
  /** End of the word after `offset` (Option+Right on macOS). */
  wordRight(offset: number): number {
    const p = this.paraAt(offset), s = this.start[p], t = this.paras[p];
    let o = offset - s;
    if (o >= t.length) return Math.min(this.len, offset + 1);
    while (o < t.length && !isWordChar(t[o])) o++;
    while (o < t.length && isWordChar(t[o])) o++;
    return s + o;
  }
  /** The word (or run of spaces or punctuation) at `offset`, for double-click selection. */
  wordAt(offset: number): [number, number] {
    const p = this.paraAt(offset), s = this.start[p], t = this.paras[p];
    let o = offset - s;
    if (!t.length) return [offset, offset];
    if (o >= t.length) o = t.length - 1;
    const kind = (c: string) => (isWordChar(c) ? 1 : isSpace(c) ? 2 : 3);
    const k = kind(t[o]);
    let a = o, b = o + 1;
    while (a > 0 && kind(t[a - 1]) === k) a--;
    while (b < t.length && kind(t[b]) === k) b++;
    return [s + a, s + b];
  }
  /** The paragraph around `offset`, without its line break. */
  paraRange(offset: number): [number, number] {
    const p = this.paraAt(offset), s = this.start[p];
    return [s, s + this.paras[p].length];
  }

  /* ---------- pages ---------- */

  /** Pages as [startLine, endLine): 40 lines each, and a page break ends its page after its line. */
  pages(): [number, number][] {
    this.sync();
    const total = this.lineCount, hard: number[] = [];
    for (let p = 0; p < this.paras.length; p++) for (const li of this.lay[p]!.ff) hard.push(this.first[p] + li + 1);
    const pages: [number, number][] = [];
    let start = 0;
    for (const stop of [...hard, Infinity]) {
      const segEnd = Math.min(stop, total);
      while (segEnd - start > PAGE_LINES) { pages.push([start, start + PAGE_LINES]); start += PAGE_LINES; }
      if (stop === Infinity) { pages.push([start, Math.max(segEnd, start + 1)]); break; }
      pages.push([start, stop]); start = stop;
    }
    return pages;
  }
}

/** Index of the last entry in sorted `a` that is <= v. */
function bsearch(a: number[], v: number): number {
  let lo = 0, hi = a.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m] <= v) lo = m; else hi = m - 1; }
  return lo;
}
