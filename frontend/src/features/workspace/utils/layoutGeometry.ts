import { LAYOUT_CAPACITY, LayoutId } from '../../../types/workspace';

export const DIVIDER_PX = 6;
export const NARROW_BREAKPOINT_PX = 720;
export const STACK_MIN_ROW_PX = 260;
export const SPLIT_MIN = 0.15;
export const SPLIT_MAX = 0.85;

export interface Placement {
  paneIndex: number;
  column: string;
  row: string;
}

export interface Divider {
  axis: 'x' | 'y';
  column: string;
  row: string;
}

export interface Geometry {
  columns: string;
  rows: string;
  placements: Placement[];
  dividers: Divider[];
  /** True when panes are stacked in one column and scroll instead of sharing the viewport. */
  stacked: boolean;
}

export function clampSplit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value));
}

/** CSS grid geometry for a layout. Narrow screens stack the panes in one column instead of squeezing them. */
export function layoutGeometry(layout: LayoutId, splits: { x: number; y: number }, narrow: boolean): Geometry {
  const count = LAYOUT_CAPACITY[layout];
  if (narrow || layout === '1') {
    if (layout === '1' || count === 1) {
      return { columns: '1fr', rows: '1fr', placements: [{ paneIndex: 0, column: '1', row: '1' }], dividers: [], stacked: false };
    }
    const placements = Array.from({ length: count }, (_, i) => ({ paneIndex: i, column: '1', row: String(i + 1) }));
    return {
      columns: '1fr',
      rows: `repeat(${count}, minmax(${STACK_MIN_ROW_PX}px, 1fr))`,
      placements,
      dividers: [],
      stacked: true,
    };
  }
  const x = clampSplit(splits.x);
  const y = clampSplit(splits.y);
  const colsX = `${x}fr ${DIVIDER_PX}px ${1 - x}fr`;
  const rowsY = `${y}fr ${DIVIDER_PX}px ${1 - y}fr`;
  if (layout === '2H') {
    return {
      columns: colsX,
      rows: '1fr',
      placements: [
        { paneIndex: 0, column: '1', row: '1' },
        { paneIndex: 1, column: '3', row: '1' },
      ],
      dividers: [{ axis: 'x', column: '2', row: '1' }],
      stacked: false,
    };
  }
  if (layout === '2V') {
    return {
      columns: '1fr',
      rows: rowsY,
      placements: [
        { paneIndex: 0, column: '1', row: '1' },
        { paneIndex: 1, column: '1', row: '3' },
      ],
      dividers: [{ axis: 'y', column: '1', row: '2' }],
      stacked: false,
    };
  }
  // Four charts: a vertical divider spans both rows, a horizontal divider spans both columns.
  return {
    columns: colsX,
    rows: rowsY,
    placements: [
      { paneIndex: 0, column: '1', row: '1' },
      { paneIndex: 1, column: '3', row: '1' },
      { paneIndex: 2, column: '1', row: '3' },
      { paneIndex: 3, column: '3', row: '3' },
    ],
    dividers: [
      { axis: 'x', column: '2', row: '1 / 4' },
      { axis: 'y', column: '1 / 4', row: '2' },
    ],
    stacked: false,
  };
}
