import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clampDrag, move, reorderActions, shiftFor, slotOffset, targetIndex, actionTarget } from './sortableMath';

const even = [50, 50, 50, 50];
const mixed = [40, 100, 60];

describe('targetIndex', () => {
  it.each<[string, number, number[], number, number, number]>([
    ['no movement', 0, even, 1, 0, 1],
    ['just short of half the next row', 25, even, 1, 0, 1],
    ['past half the next row', 26, even, 1, 0, 2],
    ['past half the row above', -26, even, 1, 0, 0],
    ['two rows down', 80, even, 0, 0, 2],
    ['far beyond the end', 999, even, 0, 0, 3],
    ['far beyond the start', -999, even, 3, 0, 0],
    ['a tall neighbour needs half of its own height', 50, mixed, 0, 0, 0],
    ['and gives way past it', 51, mixed, 0, 0, 1],
    ['then half of the one after', 131, mixed, 0, 0, 2],
    ['upwards past a tall row', -51, mixed, 2, 0, 1],
    ['the gap between rows counts', 30, even, 0, 8, 0],
    ['the gap between rows counts, passed', 34, even, 0, 8, 1],
    ['one row alone', 400, [50], 0, 0, 0],
    ['rows not measured yet stay put', 400, [], 2, 0, 2],
  ])('%s', (_, dy, heights, from, gap, to) => {
    expect(targetIndex(dy, heights, from, gap)).toBe(to);
  });
});

describe('where rows sit during a drag', () => {
  it('the dragged row settles over the rows it passed', () => {
    expect([slotOffset(0, 0, mixed, 8), slotOffset(0, 2, mixed, 8), slotOffset(2, 0, mixed, 8)]).toEqual([0, 176, -156]);
  });
  it('rows passed move out of the way by the dragged row and one gap', () => {
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 0, 2, even, 8))).toEqual([0, -58, -58, 0]);
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 3, 1, even, 8))).toEqual([0, 58, 58, 0]);
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 1, 1, even, 8))).toEqual([0, 0, 0, 0]);
  });
  it('the drag stops at the ends of the list', () => {
    expect([clampDrag(-500, even, 1, 8), clampDrag(500, even, 1, 8), clampDrag(10, even, 1, 8)]).toEqual([-58, 116, 10]);
  });
});

describe('moving', () => {
  it('move puts one item in a new place without touching the list given', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect([move(list, 0, 2), move(list, 3, 0), move(list, 1, 1)]).toEqual([['b', 'c', 'a', 'd'], ['d', 'a', 'b', 'c'], list]);
    expect([move(list, 9, 0), move(list, 0, -1)]).toEqual([list, list]);
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });
  it('offers a screen reader only the moves that exist, named for the row', () => {
    expect(reorderActions('Coorg', 0, 3)).toEqual([{ name: 'moveDown', label: 'Move Coorg down' }]);
    expect(reorderActions('Coorg', 1, 3)).toEqual([{ name: 'moveUp', label: 'Move Coorg up' }, { name: 'moveDown', label: 'Move Coorg down' }]);
    expect(reorderActions('Coorg', 2, 3)).toEqual([{ name: 'moveUp', label: 'Move Coorg up' }]);
    expect(reorderActions('Coorg', 0, 1)).toEqual([]);
  });
  it('turns an action into the new index, or nothing', () => {
    expect([actionTarget('moveUp', 1, 3), actionTarget('moveDown', 1, 3), actionTarget('moveUp', 0, 3), actionTarget('moveDown', 2, 3), actionTarget('activate', 1, 3)]).toEqual([0, 2, null, null, null]);
  });
});

// The list cannot be rendered here, so this keeps its reachability from being dropped by a later edit.
describe('SortableList without a drag', () => {
  const src = readFileSync(join(__dirname, 'SortableList.tsx'), 'utf8');
  it('gives every handle the move actions, for screen reader and switch users', () => {
    expect(src).toMatch(/accessibilityActions=\{reorderActions\(/);
    expect(src).toMatch(/onAccessibilityAction=/);
    expect(src).toMatch(/accessibilityLabel=\{`Reorder \$\{/);
  });
  it('waits for a long press, so a swipe over the handle still scrolls the sheet', () => {
    expect(src).toMatch(/activateAfterLongPress\(sortable\.holdMs\)/);
  });
});
