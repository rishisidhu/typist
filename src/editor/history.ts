/**
 * Undo history. Each entry is one replacement; runs of typing or deleting that follow on from
 * each other within a second are merged, so undo takes back a phrase rather than a letter.
 */

export interface Change { from: number; removed: string; inserted: string }
export interface Selection { anchor: number; head: number }
/** 'type' and 'delete' runs merge; a paste typed out in pieces is one step; anything else stands alone. */
export type EditKind = 'type' | 'delete' | 'paste' | 'other';

export interface Entry { change: Change; before: Selection; after: Selection; kind: EditKind; time: number }

const MERGE_MS = 1000;
const LIMIT = 1000;

export class History {
  private done: Entry[] = [];
  private undone: Entry[] = [];
  private open = false;

  record(change: Change, before: Selection, after: Selection, kind: EditKind, time: number): void {
    this.undone = [];
    const last = this.open ? this.done[this.done.length - 1] : undefined;
    if (last && last.kind === kind && (kind === 'paste' || time - last.time < MERGE_MS) && merge(last.change, change, kind)) {
      last.after = after; last.time = time;
      return;
    }
    this.done.push({ change: { ...change }, before, after, kind, time });
    if (this.done.length > LIMIT) this.done.shift();
    this.open = kind !== 'other' && (kind === 'paste' || !change.inserted.includes('\n'));
  }

  /** The next edit starts a new entry (after the caret moves, for example). */
  seal(): void { this.open = false; }

  undo(): Entry | null {
    const e = this.done.pop();
    if (!e) return null;
    this.undone.push(e); this.open = false;
    return e;
  }
  redo(): Entry | null {
    const e = this.undone.pop();
    if (!e) return null;
    this.done.push(e); this.open = false;
    return e;
  }
  clear(): void { this.done = []; this.undone = []; this.open = false; }
}

/** Fold `next` into `last` if it continues it; returns false if it does not. */
function merge(last: Change, next: Change, kind: EditKind): boolean {
  if (kind === 'type' || kind === 'paste') {
    if (next.removed || (kind === 'type' && next.inserted.includes('\n')) || next.from !== last.from + last.inserted.length) return false;
    last.inserted += next.inserted;
    return true;
  }
  if (kind === 'delete' && !next.inserted && !last.inserted) {
    if (next.from + next.removed.length === last.from) { last.from = next.from; last.removed = next.removed + last.removed; return true; }
    if (next.from === last.from) { last.removed += next.removed; return true; }
  }
  return false;
}

/** The change that takes `c` back. */
export const inverse = (c: Change): Change => ({ from: c.from, removed: c.inserted, inserted: c.removed });
