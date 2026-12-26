import { describe, expect, it } from 'vitest';
import { clampSplit, layoutGeometry } from '../layoutGeometry';

const even = { x: 0.5, y: 0.5 };

describe('layoutGeometry', () => {
  it('single layout fills the area with one placement and no dividers', () => {
    const g = layoutGeometry('1', even, false);
    expect(g.placements).toEqual([{ paneIndex: 0, column: '1', row: '1' }]);
    expect(g.dividers).toEqual([]);
  });

  it('side-by-side layout has one vertical divider between two columns', () => {
    const g = layoutGeometry('2H', { x: 0.4, y: 0.5 }, false);
    expect(g.placements.map((p) => p.column)).toEqual(['1', '3']);
    expect(g.dividers).toEqual([{ axis: 'x', column: '2', row: '1' }]);
    expect(g.columns).toContain('0.4fr');
  });

  it('stacked layout has one horizontal divider', () => {
    const g = layoutGeometry('2V', { x: 0.5, y: 0.6 }, false);
    expect(g.placements.map((p) => p.row)).toEqual(['1', '3']);
    expect(g.dividers).toEqual([{ axis: 'y', column: '1', row: '2' }]);
    expect(g.rows).toContain('0.6fr');
  });

  it('four-chart grid places all four panes and both dividers', () => {
    const g = layoutGeometry('4', even, false);
    expect(g.placements).toHaveLength(4);
    expect(g.placements.map((p) => `${p.column}/${p.row}`)).toEqual(['1/1', '3/1', '1/3', '3/3']);
    expect(g.dividers.map((d) => d.axis).sort()).toEqual(['x', 'y']);
  });

  it('narrow screens stack the panes in one column with a minimum height', () => {
    const g = layoutGeometry('4', even, true);
    expect(g.stacked).toBe(true);
    expect(g.dividers).toEqual([]);
    expect(g.placements.map((p) => p.row)).toEqual(['1', '2', '3', '4']);
    expect(g.rows).toContain('repeat(4');
    expect(g.rows).toContain('260px');
  });

  it('clamps split ratios', () => {
    expect(clampSplit(0)).toBe(0.15);
    expect(clampSplit(1)).toBe(0.85);
    expect(clampSplit(Number.NaN)).toBe(0.5);
    expect(clampSplit(0.3)).toBe(0.3);
  });
});
