/** The unfinished (or being edited) wikilink around a caret, as offsets within its paragraph. */
export interface LinkQuery {
  /** Where the link's target starts, just after "[[". */
  from: number;
  /** Where the target ends: past any target text after the caret that belongs to the same link. */
  to: number;
  /** What has been typed between "[[" and the caret. */
  query: string;
  /** What already follows the target: the closing brackets, a |label, or nothing. */
  next: 'close' | 'label' | 'none';
}

/** The link target being typed at `caret`, or null if the caret is not in one. */
export function linkQuery(para: string, caret: number): LinkQuery | null {
  const before = para.slice(0, caret);
  const m = /\[\[([^[\]|]*)$/.exec(before);
  if (!m) return null;
  // Inside `code` brackets are only brackets.
  if ((before.slice(0, m.index).match(/`/g)?.length ?? 0) % 2) return null;
  const from = m.index + 2;
  const rest = /^([^[\]|]*)(\]\]|\|[^[\]]*\]\])/.exec(para.slice(caret));
  if (!rest) return { from, to: caret, query: m[1], next: 'none' };
  return { from, to: caret + rest[1].length, query: m[1], next: rest[2] === ']]' ? 'close' : 'label' };
}
