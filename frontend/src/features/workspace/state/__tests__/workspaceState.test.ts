import { describe, expect, it } from 'vitest';
import { defaultWorkspace, sanitizeWorkspace, workspaceReducer } from '../workspaceState';
import type { ChartDrawing } from '../../../../types/simulator';

const drawing = (id: string): ChartDrawing => ({
  id, instrument: 'XAU/USD', tool_type: 'hline', p1: { time: 1, price: 2000 }, color: '#2962ff',
});

describe('layout changes', () => {
  it('grows to the layout capacity with distinct instruments and unique ids', () => {
    const s = workspaceReducer(defaultWorkspace('XAU/USD'), { type: 'set_layout', layout: '4' });
    expect(s.panes).toHaveLength(4);
    expect(new Set(s.panes.map((p) => p.id)).size).toBe(4);
    expect(new Set(s.panes.map((p) => p.symbol)).size).toBe(4);
    expect(s.panes[0].symbol).toBe('XAU/USD');
  });

  it('shrinking keeps the first panes and moves the active pane into range', () => {
    let s = workspaceReducer(defaultWorkspace(), { type: 'set_layout', layout: '4' });
    s = workspaceReducer(s, { type: 'set_active', paneId: 'pane-4' });
    s = workspaceReducer(s, { type: 'set_layout', layout: '1' });
    expect(s.panes.map((p) => p.id)).toEqual(['pane-1']);
    expect(s.active_pane_id).toBe('pane-1');
  });
});

describe('independent chart controls', () => {
  it('switching one pane timeframe does not touch the others', () => {
    let s = workspaceReducer(defaultWorkspace(), { type: 'set_layout', layout: '2H' });
    const before = s.panes[1];
    s = workspaceReducer(s, { type: 'update_pane', paneId: 'pane-1', patch: { timeframe: '1h' } });
    expect(s.panes[0].timeframe).toBe('1h');
    expect(s.panes[1]).toEqual(before);
  });

  it('drawings stay with the pane that owns them, even on the same instrument', () => {
    let s = workspaceReducer(defaultWorkspace('XAU/USD'), { type: 'set_layout', layout: '2H' });
    s = workspaceReducer(s, { type: 'update_pane', paneId: 'pane-2', patch: { symbol: 'XAU/USD' } });
    s = workspaceReducer(s, { type: 'add_drawing', paneId: 'pane-1', drawing: drawing('A') });
    expect(s.panes[0].drawings.map((d) => d.id)).toEqual(['A']);
    expect(s.panes[1].drawings).toEqual([]);
    s = workspaceReducer(s, { type: 'delete_drawing', paneId: 'pane-1', drawingId: 'A' });
    expect(s.panes[0].drawings).toEqual([]);
  });

  it('updates and deletes only the targeted drawing', () => {
    let s = workspaceReducer(defaultWorkspace(), { type: 'add_drawing', paneId: 'pane-1', drawing: drawing('A') });
    s = workspaceReducer(s, { type: 'add_drawing', paneId: 'pane-1', drawing: drawing('B') });
    s = workspaceReducer(s, { type: 'update_drawing', paneId: 'pane-1', drawing: { ...drawing('A'), color: '#f23645' } });
    expect(s.panes[0].drawings.find((d) => d.id === 'A')?.color).toBe('#f23645');
    expect(s.panes[0].drawings.find((d) => d.id === 'B')?.color).toBe('#2962ff');
  });
});

describe('replay synchronization', () => {
  it('turning replay sync off freezes every pane at the current replay position', () => {
    let s = workspaceReducer(defaultWorkspace(), { type: 'set_layout', layout: '2H' });
    s = workspaceReducer(s, { type: 'update_pane', paneId: 'pane-2', patch: { replay_sync: false, cursor_ts: 100 } });
    s = workspaceReducer(s, { type: 'set_sync', key: 'replay', value: false, frontierTs: 5000 });
    expect(s.panes[0].cursor_ts).toBe(5000);
    expect(s.panes[1].cursor_ts).toBe(100); // already independent: keeps its own cursor
    expect(s.sync.replay).toBe(false);
  });

  it('other sync switches never move the cursors', () => {
    let s = workspaceReducer(defaultWorkspace(), { type: 'set_layout', layout: '2H' });
    s = workspaceReducer(s, { type: 'set_sync', key: 'time_axis', value: true, frontierTs: 5000 });
    expect(s.panes.every((p) => p.cursor_ts === null)).toBe(true);
    expect(s.sync.time_axis).toBe(true);
  });

  it('splits are clamped so no chart can collapse to nothing', () => {
    const s = workspaceReducer(defaultWorkspace(), { type: 'set_splits', splits: { x: 0.01, y: 2 } });
    expect(s.splits).toEqual({ x: 0.15, y: 0.85 });
  });
});

describe('sanitizeWorkspace', () => {
  it('rejects non-objects and unknown layouts', () => {
    expect(sanitizeWorkspace(null)).toBeNull();
    expect(sanitizeWorkspace('x')).toBeNull();
    expect(sanitizeWorkspace({ layout: '3X', panes: [] })).toBeNull();
  });

  it('repairs malformed panes instead of failing the whole workspace', () => {
    const ws = sanitizeWorkspace({
      layout: '2H',
      panes: [{ id: 'a', symbol: 'EUR/USD', timeframe: '9x', chart_type: 'BOGUS', indicators: [{ name: 'SMA', params: { period: 'x' } }, 'junk'] }],
      splits: { x: 9, y: 'bad' },
      sync: { crosshair: false },
      active_pane_id: 'missing',
    });
    expect(ws).not.toBeNull();
    expect(ws!.panes).toHaveLength(2); // filled up to the layout capacity
    expect(ws!.panes[0].timeframe).toBe('15m');
    expect(ws!.panes[0].chart_type).toBe('CANDLES');
    expect(ws!.panes[0].indicators[0].params).toEqual({});
    expect(ws!.splits).toEqual({ x: 0.85, y: 0.5 });
    expect(ws!.sync).toMatchObject({ crosshair: false, replay: true });
    expect(ws!.active_pane_id).toBe('a');
  });

  it('keeps unique pane ids', () => {
    const ws = sanitizeWorkspace({ layout: '2V', panes: [{ id: 'p' }, { id: 'p' }] });
    expect(new Set(ws!.panes.map((p) => p.id)).size).toBe(2);
  });
});
