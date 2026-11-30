import { isValidElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Columns } from './Columns';

const layout = vi.hoisted(() => ({ landscape: false }));
vi.mock('react-native', () => ({ View: 'View' }));
vi.mock('./useLayout', () => ({ useLayout: () => layout }));

/** Where React would hold `marker`: the type and key (or place) of everything above it. A different answer means React throws the block away and builds it again. */
function pathTo(node: ReactNode, marker: string, at = 0): string[] | undefined {
  if (node === marker) return [];
  if (Array.isArray(node)) {
    for (const [i, child] of node.entries()) { const found = pathTo(child, marker, i); if (found) return found; }
    return undefined;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  const { type, key, props } = node;
  const found = pathTo(typeof type === 'function' ? (type as (p: unknown) => ReactNode)(props) : props.children, marker);
  const name = typeof type === 'function' ? type.name : String(type);
  return found && [`${name}:${key ?? at}`, ...found];
}

describe('Columns when the phone turns', () => {
  beforeEach(() => { layout.landscape = false; });

  // Bug: turning the phone left the old orientation's layout stretched across the screen for seconds. Portrait and landscape
  // were different trees, so every map and card in both columns was destroyed and built again before the screen could redraw.
  it.each(['left', 'right'])('keeps the %s column mounted', (marker) => {
    const draw = () => pathTo(Columns({ left: 'left', right: 'right' }), marker);
    const upright = draw();
    layout.landscape = true;
    expect(upright).toBeDefined();
    expect(draw()).toEqual(upright);
  });

  // Bug: Android turns the screen before the app can redraw, so any style that waited for the redraw showed the old columns for a
  // moment. The styles must be right for both ways up as they are: the native layout alone decides whether the columns fit side by side.
  it('needs no new styles when the phone turns', () => {
    const styled = (node: ReactNode): object[] => {
      if (!isValidElement<{ children?: ReactNode; style?: object }>(node)) return Array.isArray(node) ? node.flatMap(styled) : [];
      const { type, props } = node;
      if (typeof type === 'function') return styled((type as (p: unknown) => ReactNode)(props));
      return [props.style ?? {}, ...styled(props.children)];
    };
    const draw = () => styled(Columns({ left: 'left', right: 'right' }));
    const upright = draw();
    layout.landscape = true;
    expect(draw()).toEqual(upright);
  });
});
