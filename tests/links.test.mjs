import test from 'node:test';
import assert from 'node:assert/strict';
import { linkQuery } from '../src/editor/links.ts';

/** `|` marks the caret as "^" so labels can use the real character. */
const at = (s) => linkQuery(s.replace('^', ''), s.indexOf('^'));

test('a link being typed', () => {
  assert.deepEqual(at('See [[^'), { from: 6, to: 6, query: '', next: 'none' });
  assert.deepEqual(at('See [[Chap^ and on'), { from: 6, to: 10, query: 'Chap', next: 'none' });
  assert.equal(at('See [[Note#He^').query, 'Note#He');
});

test('editing an existing link covers the rest of its target', () => {
  assert.deepEqual(at('[[Cha^pter 2]] x'), { from: 2, to: 11, query: 'Cha', next: 'close' });
  assert.deepEqual(at('[[Cha^pter 2|the storm]]'), { from: 2, to: 11, query: 'Cha', next: 'label' });
});

test('a later link is left alone', () => {
  assert.deepEqual(at('[[Cha^ then [[Other]]'), { from: 2, to: 5, query: 'Cha', next: 'none' });
});

test('not in a link target', () => {
  for (const s of ['^[[', '[^[a', '[[a]]^', '[[a|la^', 'plain^', '`[[a^`', '`x [[a^']) assert.equal(at(s), null, s);
  assert.equal(at('`x` [[a^').query, 'a');
});
