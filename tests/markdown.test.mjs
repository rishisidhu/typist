// How Markdown is shown on the paper. Run with `node --test tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { styleParagraph } from '../src/editor/markdown.ts';
import { Doc } from '../src/editor/layout.ts';

const shown = (text) => {
  // the text left once hidden markers are removed
  const st = styleParagraph(text, false);
  return [...text].filter((_, i) => !st.hidden.some(([a, b]) => a <= i && i < b)).join('');
};
const marked = (text, mark) => {
  const st = styleParagraph(text, false);
  return st.marks.filter((m) => m.mark === mark).map((m) => text.slice(m.from, m.to));
};

test('links show only their label', () => {
  const t = 'See [[Chapter 2|the storm]], [[Notes]] and [the Importer](obsidian://show-plugin?id=x).';
  assert.equal(shown(t), 'See the storm, Notes and the Importer.');
  assert.deepEqual(marked(t, 'link'), ['the storm', 'Notes', 'the Importer']);
  assert.deepEqual(styleParagraph(t, false).marks.map((m) => m.target), ['Chapter 2', 'Notes', 'obsidian://show-plugin?id=x']);
});

test('strong and emphasis together', () => {
  for (const [t, strong, em] of [['a ***both*** b', 'both', 'both'], ['**bold *em***', 'bold *em*', 'em'], ['***em* bold**', '*em* bold', 'em']]) {
    const st = styleParagraph(t, false), of = (k) => st.marks.filter((m) => m.mark === k).map((m) => t.slice(m.from, m.to));
    assert.deepEqual([of('strong'), of('em')], [[strong], [em]], t);
    const shown = [...t].filter((_, i) => !st.hidden.some(([a, b]) => a <= i && i < b)).join('');
    assert.ok(!shown.includes('*'), shown);
  }
});

test('emphasis, strong and strike-through lose their markers', () => {
  const t = '**bold** and *em* and _under_ and ~~gone~~';
  assert.equal(shown(t), 'bold and em and under and gone');
  assert.deepEqual(marked(t, 'strong'), ['bold']);
  assert.deepEqual(marked(t, 'em'), ['em', 'under']);
  assert.deepEqual(marked(t, 'strike'), ['gone']);
});

test('underscores inside words and code spans stay as typed', () => {
  assert.equal(shown('snake_case_name'), 'snake_case_name');
  assert.equal(shown('run `a *b* c` now'), 'run `a *b* c` now');
});

test('headings, quotes, lists and rules', () => {
  assert.deepEqual([styleParagraph('# One', false).level, shown('# One'), marked('# One', 'h1')[0]], [1, 'One', 'One']);
  assert.deepEqual(marked('## Two', 'h2'), ['Two']);
  assert.equal(styleParagraph('#hashtag', false).block, 'plain');
  const q = styleParagraph('> quoted', false);
  assert.deepEqual([q.block, q.indent, q.hang, shown('> quoted')], ['quote', 5, 5, 'quoted']);
  const l = styleParagraph('- [ ] task', false);
  assert.deepEqual([l.block, l.hang, shown('- [ ] task')], ['list', 6, '- [ ] task']);
  assert.equal(styleParagraph('---', false).block, 'rule');
});

test('nothing is styled inside a code fence', () => {
  const d = new Doc('```\n**not bold** [[x]]\n```\n**bold**');
  assert.equal(d.style(1).block, 'code');
  assert.equal(d.style(1).marks.length, 0);
  assert.equal(d.style(3).marks[0].mark, 'strong');
  d.replace(0, 3, 'x');   // the fence is gone: the line below is styled again
  assert.equal(d.style(1).marks[0].mark, 'strong');
});

test('hidden markers take no columns until the paragraph is the typing one', () => {
  const t = 'A [[Very long note name|link]] here';
  const d = new Doc(t + '\nnext');
  assert.equal(d.line(0).endCol, 'A link here'.length);
  assert.equal(d.posOf(t.indexOf('link')).col, 2);
  d.setLive(0);
  assert.equal(d.line(0).endCol, t.length);
  d.setLive(1);
  assert.equal(d.line(0).endCol, 'A link here'.length);
});

test('a quote is indented on every line, a list item hangs under its text', () => {
  const d = new Doc('> ' + 'word '.repeat(20) + '\n- ' + 'item '.repeat(20));
  assert.equal(d.line(0).startCol, 5);
  assert.equal(d.line(1).startCol, 5);
  const li = d.posOf(d.paraStart(1)).line;
  assert.equal(d.line(li).startCol, 0);
  assert.equal(d.line(li + 1).startCol, 2);
});
