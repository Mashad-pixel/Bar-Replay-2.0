# Multi-Chart Workspace and Instrument Comparison

Phase 2 adds a multi-chart workspace (single, two side by side, two stacked, four in a grid), optional
synchronization between charts, saved and restorable layouts, and an instrument comparison panel.

## Behavior

**Layouts.** Pick `1`, `2H`, `2V` or `4` in the toolbar above the chart. The single-chart layout keeps the
original chart and its Bar Replay controls. Multi-chart layouts show one pane per chart. Dividers between panes
resize them. On screens narrower than 720 px the panes stack in one column and scroll.

**Independent charts.** Each pane has its own instrument, timeframe, chart type, indicators, drawings and replay
position. Changing one pane never resets another. Drawings belong to the pane that drew them, even when two panes
show the same instrument.

**Synchronization.** Four switches in the toolbar, all off-by-default except Crosshair and Replay sync:

| Switch | Effect |
| --- | --- |
| Crosshair | Hovering one chart shows a marker at the same time on the others. |
| Time axis | Zooming one chart gives the others the same time span. |
| Scroll | Panning one chart moves the others to the same time. |
| Replay sync | Panes that follow the replay clock move with it. |

Each pane also has a Synced / Frozen toggle. A frozen pane stops following the replay clock and keeps a UTC
cursor, which you can edit. Turning Replay sync off freezes every pane where it stands. Timestamps are matched by
time, not by bar index, so charts on different timeframes or instruments line up on the same moment. A chart with
no data at that moment shows the available history range and is not forced to a different time.

**No lookahead.** Nothing after the replay clock reaches any chart or comparison while a replay session is
active. A frozen cursor cannot be later than the clock. Rewinding the clock therefore clamps frozen panes back to
the clock; they do not move forward again on their own.

**Layouts and persistence.** Saved layouts are stored per signed-in user. The workspace autosaves about 1.2 s after
each change. On startup it restores the last workspace, then the user's default arrangement, then the built-in
single chart. "Restore previous" returns to the workspace before the most recent load, default reset or restore.
Named layouts are kept until deleted. Autosaved snapshots follow the existing retention window.

**Comparison.** The Compare panel takes 2 to 6 instruments, a bar size and a period (1 week to 3 years, or custom
dates). It shows normalized performance (first shared bar = 100), relative price movement (each instrument divided
by the first selected one), return, annualized volatility, maximum drawdown, best and worst bar, and the return
correlation for each pair that shares enough bars.

**Replay and trading.** Bar Replay and paper trading run on the replay instrument, shown in the toolbar. Order
tickets and Buy/Sell use that instrument, not the focused pane's.

## Backend

All endpoints require `x-auth-token` when auth is enforced. Without auth, all requests share the local user.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/charts/panes` | Candles and indicators for up to 4 panes in one call. Supports `since_ts` (delta), `before_ts` (older history), `cursor_ts`, `replay_sync`. |
| GET | `/api/workspaces/layouts` | List the user's saved layouts. |
| GET | `/api/workspaces/layouts/default` | The default arrangement, or null. |
| POST | `/api/workspaces/layouts` | Save a layout (name, workspace). Limit 50 per user. |
| GET | `/api/workspaces/layouts/{id}` | Read one layout. |
| PUT | `/api/workspaces/layouts/{id}` | Rename, overwrite the workspace, or set/clear default. |
| DELETE | `/api/workspaces/layouts/{id}` | Delete a layout. |
| GET | `/api/workspaces/snapshots/{last\|previous}` | Read an autosaved snapshot. |
| PUT | `/api/workspaces/snapshots/{last\|previous}` | Write an autosaved snapshot. |
| POST | `/api/compare` | Compare instruments over a common period, as of the replay clock. |

Workspace validation rejects unknown layouts, more panes than the layout holds, duplicate pane ids, unknown
timeframes or chart types, and split ratios outside 0.15 to 0.85. Other users' layouts return 404, not 403.

## Files

New backend: `app/schemas/workspace.py`, `app/database/repositories/layout_repo.py`,
`app/replay/chart_panes.py`, `app/analytics/comparison.py`, `app/api/routes/layouts.py`,
`app/api/routes/chart_panes.py`, `app/api/routes/compare.py`.

Changed backend: `app/main.py` (routers, snapshot retention), `app/api/dependencies.py` (market-data cache size
10, so four panes on different instruments do not reload parquet on every tick), `app/database/models.py`
(`workspace_layouts` table), `app/database/repository.py` (adds the layout repository).

New frontend: `src/types/workspace.ts`, `src/features/workspace/` (state reducer and sanitizer, sync bus, pane data
merge, layout geometry, store hook, and the components `MultiChartWorkspace`, `WorkspacePane`,
`WorkspaceToolbar`, `LayoutsMenu`, `ComparePanel`, `FloatingPanel`), `src/features/chart/utils/syncOverlay.ts`.

Changed frontend: `src/features/chart/components/CandlestickChart.tsx` (forwardRef controls and sync callbacks;
the single-chart behavior is unchanged), `src/services/api/client.ts` (new API calls), `src/app/App.tsx`
(workspace toolbar, layout switching, multi-chart rendering).

## Tests

Backend (`python -m pytest`, 166 passing, up from 118):

- `tests/workspace/test_layouts.py`: layout CRUD, drawings kept per pane, unique default, 50-layout limit,
  cross-user isolation for read, write and delete, validation, snapshots, retention purge.
- `tests/replay/test_chart_panes.py`: cursor rules, no candle after the clock for any pane and timeframe,
  unsynced panes stay still while the clock moves, timeframe buckets, indicators, delta equals a full reload,
  backward cursor forces full reload, older-history paging, batch isolation of a bad pane.
- `tests/analytics/test_comparison.py`: return, drawdown and volatility formulas, normalization, relative movement,
  common-period alignment, correlation with and without enough overlap, series decimation, and the endpoints
  (common period, replay cursor, exclusions, the chart pane batch).

Frontend (`npm test` in `frontend/`, 47 passing, up from 19):

- Reducer: layout capacity, independent pane controls, drawing ownership, replay freeze on sync off,
  sanitizing malformed saved layouts.
- Layout geometry for each layout, narrow stacking, split clamping.
- Sync bus delivery and unsubscribe.
- Pane response merge: delta, full reload, signature mismatch, older-history prepend.

Browser checks (Chromium, against the production build and the real market data): layout switching, saving and
reloading a named layout, the Compare panel, return to the single chart, crosshair sync, freezing a pane, the
indicators menu inside the viewport, Bar Replay in multi-chart mode, and frozen versus synced panes during replay
steps. No console or page errors were reported. Time-axis sync was confirmed visually, not with a pixel-exact test.

## Known limitations

- Trading and Bar Replay use the replay instrument, not the focused pane's instrument.
- Drawings on the single chart keep their per-instrument storage. Pane drawings are stored in the layout and are
  not included in saved replay sessions.
- Live mode runs through the same pane path, but it was not tested against a live feed.
- A four-pane request with 5,000 candles per pane is about 3 MB uncompressed. The UI uses that size for the first
  load, and a smaller initial window would be the next optimization.
- Time-axis and Scroll sync are implemented as separate switches that map time, but only Time-axis zoom was
  verified in the browser.
- Annualized volatility is estimated from the bars per day in the sample, so weekend gaps are averaged in.
- The floating drawing tool pill still overlays the chart area, as it did before.
- `frontend/dist` is generated. Run `npm run build` after pulling these changes so the served UI is current.
