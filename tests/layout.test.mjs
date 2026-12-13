// Layout, positions and undo history of the editor model. Run with `node --test tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doc, layoutParagraph, COLS, PAGE_LINES } from '../src/editor/layout.ts';
import { History, inverse } from '../src/editor/history.ts';

const words = (n) => Array.from({ length: n }, (_, i) => 'word' + (i % 10)).join(' ');

test('short paragraphs are one line', () => {
  assert.deepEqual(layoutParagraph('Hello there').lines, [0]);
  assert.deepEqual(layoutParagraph('').ends, [0]);
});

test('a letter that passes the margin starts the next line; the word is not moved', () => {
  const s = words(40);
  const L = layoutParagraph(s);
  assert.ok(L.lines.length > 1);
  for (let i = 1; i < L.lines.length; i++) {
    assert.notEqual(s[L.lines[i]], ' ', 'a line never starts with a space');
    assert.ok(L.lines[i] - L.lines[i - 1] >= COLS, 'each line is filled to the margin');
    assert.ok(s.slice(L.lines[i - 1], L.lines[i]).trimEnd().length <= COLS);
  }
  const second = (t) => t.slice(layoutParagraph(t).lines[1]);
  assert.equal(second('a'.repeat(61) + ' word'), 'word');   // the space hangs, the word starts the line
  assert.equal(second('a'.repeat(60) + ' word'), 'ord');    // "w" fits at the margin, the rest follows
});

test('a word longer than the line breaks at the margin', () => {
  const L = layoutParagraph('x'.repeat(150));
  assert.deepEqual(L.lines, [0, 62, 124]);
  assert.deepEqual(L.ends, [62, 62, 26]);
});

test('spaces at the end of a line hang in the margin', () => {
  const s = 'a'.repeat(60) + '      b';
  const L = layoutParagraph(s);
  assert.deepEqual(L.lines, [0, 66]);
  assert.equal(L.ends[0], 66);
});

test('wide characters take two columns and wrap on either side', () => {
  const s = '日本語'.repeat(15);   // 45 characters, 90 columns
  const L = layoutParagraph(s);
  assert.deepEqual(L.lines, [0, 31]);
  assert.equal(L.ends[0], 62);
});

test('combined characters are one cluster', () => {
  const s = 'été';   // é t é with combining accents
  const d = new Doc(s);
  assert.deepEqual(d.boxes(0, s.length).map((b) => b.ch), ['é', 't', 'é']);
  assert.equal(d.nextBoundary(0), 2);
  assert.equal(d.prevBoundary(s.length), 3);
  assert.equal(d.posOf(s.length).col, 3);
});

test('tabs advance to the next stop of four', () => {
  const d = new Doc('\tx\t\ty');
  assert.deepEqual(d.boxes(0, 5).map((b) => [b.col, b.width]), [[0, 4], [4, 1], [5, 3], [8, 4], [12, 1]]);
});

test('positions round trip through offsets', () => {
  const text = `${words(30)}\n\nShort.\n${words(25)}`;
  const d = new Doc(text);
  for (let o = 0; o <= text.length; o++) {
    const p = d.posOf(o);
    const r = d.line(p.line);
    if (o === r.end && !r.last) continue;   // the end of a wrapped line shows at the start of the next
    assert.equal(d.offsetAt(p.line, p.col), o, `offset ${o}`);
  }
  assert.equal(d.lineCount, d.posOf(text.length).line + 1);
});

test('clicking past the end of a wrapped line stays on that line', () => {
  const d = new Doc(words(30));
  const r = d.line(0);
  assert.equal(d.posOf(d.offsetAt(0, 70)).line, 0);
  assert.ok(d.offsetAt(0, 70) < r.end);
});

test('edits update text, lines and only touched paragraphs', () => {
  const d = new Doc('one\ntwo\nthree');
  assert.equal(d.replace(4, 7, 'TWO\nand a half'), 'two');
  assert.equal(d.text(), 'one\nTWO\nand a half\nthree');
  assert.equal(d.length, d.text().length);
  assert.equal(d.lineCount, 4);
  assert.equal(d.replace(3, 4, ''), '\n');
  assert.equal(d.text(), 'oneTWO\nand a half\nthree');
  assert.equal(d.slice(2, 9), 'eTWO\nan');
  assert.equal(d.lineText(1), 'and a half');
});

test('words: movement and double-click', () => {
  const d = new Doc("It's a fine day, isn't it?");
  assert.equal(d.wordRight(0), 4);
  assert.equal(d.wordRight(4), 6);
  assert.equal(d.wordLeft(16), 12);
  assert.deepEqual(d.wordAt(8), [7, 11]);
  assert.deepEqual(d.wordAt(15), [15, 16]);
});

test('pages hold 40 lines and a page break ends its page', () => {
  const lines = Array.from({ length: 90 }, (_, i) => 'Row ' + i);
  assert.deepEqual(new Doc(lines.join('\n')).pages(), [[0, PAGE_LINES], [40, 80], [80, 90]]);
  const d = new Doc('A\n\f\nB');
  assert.deepEqual(d.pages(), [[0, 2], [2, 3]]);
  assert.deepEqual(new Doc('').pages(), [[0, 1]]);
});

test('typing merges into one undo step; a pause or a new line starts another', () => {
  const h = new History(), sel = (n) => ({ anchor: n, head: n });
  h.record({ from: 0, removed: '', inserted: 'a' }, sel(0), sel(1), 'type', 0);
  h.record({ from: 1, removed: '', inserted: 'b' }, sel(1), sel(2), 'type', 100);
  h.record({ from: 2, removed: '', inserted: '\n' }, sel(2), sel(3), 'type', 200);
  h.record({ from: 3, removed: '', inserted: 'c' }, sel(3), sel(4), 'type', 300);
  h.record({ from: 4, removed: '', inserted: 'd' }, sel(4), sel(5), 'type', 2000);
  assert.equal(h.undo().change.inserted, 'd');
  assert.equal(h.undo().change.inserted, 'c');
  assert.equal(h.undo().change.inserted, '\n');
  const first = h.undo();
  assert.equal(first.change.inserted, 'ab');
  assert.deepEqual(first.before, sel(0));
  assert.equal(h.undo(), null);
  assert.equal(h.redo().change.inserted, 'ab');
});

test('backspaces merge, and the inverse restores the text', () => {
  const h = new History(), sel = (n) => ({ anchor: n, head: n });
  h.record({ from: 4, removed: 'd', inserted: '' }, sel(5), sel(4), 'delete', 0);
  h.record({ from: 3, removed: 'c', inserted: '' }, sel(4), sel(3), 'delete', 50);
  const e = h.undo();
  assert.deepEqual(e.change, { from: 3, removed: 'cd', inserted: '' });
  assert.deepEqual(inverse(e.change), { from: 3, removed: '', inserted: 'cd' });
});

test('changing the width lays the note out again', () => {
  const t = 'abcdefghi '.repeat(30) + '\n\nshort', d = new Doc(t), n = d.lineCount;
  d.cols = 100;
  assert.ok(d.lineCount < n);
  assert.equal(d.text(), t);
  assert.ok(d.line(0).endCol > COLS && d.line(0).endCol <= 100);
  const fresh = new Doc(t, 100);
  for (let o = 0; o <= t.length; o++) assert.deepEqual(d.posOf(o), fresh.posOf(o));
  d.cols = COLS;
  assert.equal(d.lineCount, n);
});
