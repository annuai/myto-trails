// The arithmetic of dragging a row to a new place in a list whose rows differ in height. The `worklet` functions also run on
// the UI thread (ui/SortableList), where one may only call another declared above it.

/** The list with the item at `from` moved to `to`. As it was for an index outside the list. */
export function move<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/**
 * Where the row picked up at `from` and dragged `dy` points would land: it takes a neighbour's place once its leading edge is past
 * that neighbour's middle. `heights` are the rows' heights in order, `gap` the space between rows.
 */
export function targetIndex(dy: number, heights: number[], from: number, gap = 0): number {
  'worklet';
  const dir = dy > 0 ? 1 : -1;
  let to = from;
  let passed = 0;
  for (let i = from + dir; i >= 0 && i < heights.length; i += dir) {
    if (Math.abs(dy) <= passed + gap + heights[i]! / 2) break;
    passed += gap + heights[i]!;
    to = i;
  }
  return to;
}

/** How far the dragged row must move from `from` to sit in place `to`. */
export function slotOffset(from: number, to: number, heights: number[], gap = 0): number {
  'worklet';
  let d = 0;
  for (let i = from + 1; i <= to; i++) d += (heights[i] ?? 0) + gap;
  for (let i = to; i < from; i++) d -= (heights[i] ?? 0) + gap;
  return d;
}

/** How far row `i` steps aside while the row from `from` hovers over place `to`. */
export function shiftFor(i: number, from: number, to: number, heights: number[], gap = 0): number {
  'worklet';
  const room = (heights[from] ?? 0) + gap;
  if (i > from && i <= to) return -room;
  if (i >= to && i < from) return room;
  return 0;
}

/** The drag held within the list: no further than its first and last places. */
export function clampDrag(dy: number, heights: number[], from: number, gap = 0): number {
  'worklet';
  return Math.min(slotOffset(from, heights.length - 1, heights, gap), Math.max(slotOffset(from, 0, heights, gap), dy));
}

/** The screen reader's actions for a row: only the moves that exist, named for the row. */
export const reorderActions = (name: string, index: number, count: number): { name: 'moveUp' | 'moveDown'; label: string }[] => [
  ...(index > 0 ? [{ name: 'moveUp' as const, label: `Move ${name} up` }] : []),
  ...(index < count - 1 ? [{ name: 'moveDown' as const, label: `Move ${name} down` }] : []),
];

/** The place an action moves a row to; null when it moves nothing. */
export function actionTarget(action: string, index: number, count: number): number | null {
  const to = action === 'moveUp' ? index - 1 : action === 'moveDown' ? index + 1 : -1;
  return to >= 0 && to < count ? to : null;
}
