// Markdown round trip for the document module. Run with `node --test tests/`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, serializeNote, BREAK_MD } from '../src/document.ts';

const roundTrip = (md) => serializeNote(parseNote(md).text, parseNote(md).meta);

test('plain text is unchanged', () => {
  const md = 'One line.\n\nAnother paragraph with *emphasis* and [[a link]].\n';
  assert.equal(parseNote(md).text, md);
  assert.equal(roundTrip(md), md);
});

test('page breaks become form feeds and come back', () => {
  const md = `Page one.\n${BREAK_MD}\nPage two.`;
  assert.equal(parseNote(md).text, 'Page one.\n\f\nPage two.');
  assert.equal(roundTrip(md), md);
});

test('existing break markup is written back unchanged', () => {
  const md = 'A\n<div style="page-break-after:always"></div>\nB\n  <div class="x" style="break-after: page"></div>\nC';
  const { text } = parseNote(md);
  assert.equal(text, 'A\n\f\nB\n\f\nC');
  assert.equal(roundTrip(md), md);
});

test('a new break uses the standard markup', () => {
  const { meta } = parseNote('A');
  assert.equal(serializeNote('A\n\f\nB', meta), `A\n${BREAK_MD}\nB`);
});

test('frontmatter stays off the paper and is restored', () => {
  const md = '---\ntags: [draft]\ntypist: true\n---\nChapter one.\n';
  const { text, meta } = parseNote(md);
  assert.equal(text, 'Chapter one.\n');
  assert.equal(serializeNote(text + 'More.', meta), md + 'More.');
});

test('a horizontal rule later in the note is not mistaken for frontmatter', () => {
  const md = 'Intro\n---\nNot properties\n---\n';
  assert.equal(parseNote(md).text, md);
});

test('Windows line endings survive', () => {
  const md = '---\r\na: 1\r\n---\r\nLine one\r\nLine two\r\n';
  const { text } = parseNote(md);
  assert.equal(text, 'Line one\nLine two\n');
  assert.equal(roundTrip(md), md);
});

test('empty note', () => {
  assert.equal(parseNote('').text, '');
  assert.equal(roundTrip(''), '');
});
