# ReplayDesk (Bar Replay)

A historical **Bar Replay** and paper-trading simulator. Pick any candle on a chart, and the chart hides everything after it. Advance the replay one bar at a time, trade the revealed price action, and review the results. Nothing after the replay cursor is visible to the chart, the indicators, or the trading engine.

Stack: FastAPI backend (Python), React + TypeScript + Vite frontend with a canvas chart. No TradingView dependency.

---

## Features

- **Bar Replay**: click **Bar Replay** in the bottom bar. A single toolbar row appears above the chart: **Select Bar**, **First Day**, **Full History**, random bar, date, history window, step back, **Play**, step forward, restart, step interval, speed, and save. Click **Select Bar**, then a candle. Candles to the right of it are hidden. Candles to the left stay exactly as they were. **X** at the right end exits.
- **Cut preview**: while selecting, a blue cut line with a scissors marker follows the cursor, snaps to the candle under it, and dims the future candles.
- **Phone layout**: on screens narrower than 640px the replay row keeps Select Bar, Full History, step back, Play, step forward, speed and exit. First Day, random bar, date, history window, restart, step interval, save and the bar count are shown on larger screens.
- **Drawings**: a Long/Short Position tool shows one TP chip, one SL chip and one header (for example `LONG · 1:2.00`). Selecting it opens a dark bar with the R:R field and Place Order.
- **Mode badge**: REPLAY MODE while replaying, REPLAY COMPLETED when playback reaches the end of the data.
- **Continue or Start new**: exiting saves your place in the browser. Reopening Bar Replay offers to resume from that bar or start fresh.
- **Paper trading** during replay: market, limit, stop and stop-limit orders, stop-loss and take-profit (on-chart and in the order ticket), trailing stops, partial close, reverse, and isolated or cross margin with simulated liquidation.
- **Indicators**: 21 indicators (SMA, EMA, WMA, VWAP, Bollinger, RSI, MACD, Stochastic, StochRSI, ATR, ADX, CCI, ROC, Momentum, OBV, Volume, Parabolic SAR, Ichimoku, Fibonacci, Donchian, Supertrend). They are computed only from revealed bars.
- **Drawings**: horizontal and vertical lines, trendlines, text, and long/short position tools with on-chart R:R. Drawings are saved per instrument.
- **Journal, analytics, sessions**: trade journal with CSV export, performance analytics, saved replay sessions, and notes.

## How the replay behaves

- Replay cursor = the timestamp of the bar you chose. Bars at or before it are visible. Bars after it are not sent to the browser.
- Chart timeframe and replay step are independent. Switching timeframe keeps the same cursor.
- **Jumping to a different bar starts a new timeline.** Open positions and pending orders from the old timeline are cleared, because the bars between them were never evaluated. Trades that closed before the new bar are kept, and the balance is rebuilt from them. Trades that closed after it are removed. The app shows a notice when this happens.
- Leaving replay (Exit or Real-time) closes open positions at the replayed price and cancels pending orders, after a confirmation.
- Changing the history window at the same bar keeps open positions.
- Stop-loss must be below entry for a long and above entry for a short. Take-profit is the reverse. Invalid levels are rejected with a message.

### History limits

| Timeframe | Available history |
| --- | --- |
| 1m, 5m | Most recent 6 months |
| 15m, 30m, 45m, 1h, 2h, 4h, 1W | Most recent 3 years |

The date picker's limits come from the loaded data.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Shift + ↓ | Play / pause |
| Shift + → | Step forward one update |
| Shift + ← | Step backward |
| Home | Restart replay (also resets the account) |
| Esc | Cancel drawing tool, cut mode, or open menus |

---

## Quick start (single server, built UI)

```powershell
pip install -r requirements.txt
cd frontend
npm install
npm run build
cd ..
python run_backend.py
```

Open **http://127.0.0.1:8000**. API docs are at **http://127.0.0.1:8000/docs**.

## Frontend development (hot reload)

Terminal 1, backend on port 8000:

```powershell
python run_backend.py
```

Terminal 2, Vite dev server on port 5173 (it proxies `/api` to the backend):

```powershell
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**.

## Run tests

```powershell
python -m pytest -v
```

The suite covers the indicators, the trading engine, replay clock and no-lookahead rules, account and auth, and the replay regression tests (jumps, delta playback, stop/target validation, and the 10-candle Bar Replay case).

## Market data

The app reads historical bars from `data/`:

- `<SYMBOL>_1m_6m.parquet`: 1-minute bars, last 6 months.
- `<SYMBOL>_15m_3y.parquet`: 15-minute bars, last 3 years.
- `<SYMBOL>_meta.json`: source and quality information.

Instruments with data: XAU/USD, XAG/USD, USOIL, EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, NZD/USD, USD/INR.

To import your own data, use the **Historical Data** panel in the app (CSV or Parquet with `time, open, high, low, close, volume`), or the scripts:

```powershell
scripts\download_dukascopy.bat
python scripts\process_historical_data.py
```

## Configuration (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `8000` | Server address (used by `run_backend.py`) |
| `REPLAYDESK_DATA_DIR` | `data/` | Market data folder |
| `REPLAYDESK_DB_PATH` | `replaydesk_master.db` | SQLite database file |
| `DATABASE_URL` | empty | Postgres URL (`postgresql://...`), used instead of SQLite when set |
| `REQUIRE_AUTH` | `false` | Require sign-in for API calls |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | CORS origins |
| `VITE_API_TARGET` | `http://127.0.0.1:8000` | Backend the Vite dev server proxies to |

## Project layout

```
app/
  api/          FastAPI routes (replay, trading, market data, auth, workspace)
  replay/       replay clock, cursor, candle aggregation, replay engine
  trading/      paper trading engine, orders, positions, margin, liquidation, P&L
  market_data/  data provider (no-lookahead access), validation, instruments
  indicators/   the 21 indicators
  accounts/     account ledger
  analytics/    performance metrics
frontend/src/
  app/          App shell, replay wiring
  features/chart/        canvas chart, cut preview, renderers
  features/replay/       floating replay control pill
  features/trading/      order ticket
  components/panels/     bottom dock (positions, orders, journal, analytics, data, sessions, notes)
tests/          pytest suite
scripts/        data download and processing
```

## Phase 3: Alerts, volume analysis, calendar, custom indicators

### Price alerts
Create alerts on a symbol and timeframe. Supported conditions: price crosses above or below a level, price reaches a level, percentage move from the reference price, RSI crosses a level, EMA or SMA crossover, MACD crosses its signal line, and close outside a Bollinger band.

- **Closed bars only.** A bar that is still forming never triggers an alert, which keeps replay and live behaviour identical.
- **Edge-triggered.** An alert fires when its condition becomes true, not on every bar where it stays true.
- **Once per bar.** Rewinding the replay cursor and stepping forward again never re-notifies. Restarting the server does not re-notify either.
- **Cooldown** blocks repeat triggers for a set time after each one. A crossing inside the cooldown is dropped, not delayed.
- **Expiry and cooldown use the chart's timeline**: the replay cursor during replay, the wall clock when live.
- **Duplicates are rejected**: an active or paused alert with the same instrument, timeframe and condition cannot be created twice.
- **Monitoring is reported honestly.** Each alert shows one of: Live (checked against live data while the live chart is open in this browser), Replay only, Not monitored (no session is running), No data, Paused, Triggered or Expired. The app never shows an alert as running when nothing is evaluating it.

### Volume analysis
Volume profile over the last N closed bars up to the replay cursor, or over a fixed UTC range that is cut off at the cursor. It reports Point of Control, Value Area High and Low (70 percent of volume), volume by price, relative volume against the prior 20 bars, volume spikes, UTC session totals, and a bullish versus bearish split based only on candle direction.

Every result is labelled as tick volume. If every bar reports zero or no volume, the result is marked unavailable and no volume is estimated.

### Trading calendar
Daily and monthly realized P&L, trade counts, wins, losses, break-even trades, win rate, daily return and daily drawdown. Days are UTC. Open positions are never counted.

- Return % = the day's filtered P&L divided by the account's equity at the start of that day. Filters change which trades are counted, not the denominator.
- Drawdown = the largest fall from the day's running peak of cumulative P&L, starting from zero, as a percentage of start-of-day equity.
- Strategy comes from the strategy name in the journal note linked to a trade. Trades without one appear as Unassigned.
- Only the current paper account's closed trades are included. Backtest results are not.

### Custom indicators
Build a signal from up to six conditions combined with AND or OR. Each side of a condition is price, a constant (right side only), or an output of EMA, SMA, RSI, MACD, Bollinger Bands or ATR, with bounded parameters. The configuration is validated field by field. No user code is ever executed.

An applied signal is drawn as an oscillator line: 1 while the rule holds, 0 otherwise, empty during indicator warm-up.

### API
| Method and path | Purpose |
|---|---|
| `GET/POST /api/alerts`, `PATCH/DELETE /api/alerts/{id}` | Manage alerts |
| `POST /api/alerts/{id}/pause`, `/resume` | Pause and resume |
| `GET /api/alerts/events/list`, `POST /api/alerts/events/read` | Notification center |
| `POST /api/analysis/volume` | Volume analysis |
| `GET /api/calendar/month`, `/day`, `/filters` | Trading calendar |
| `GET/POST /api/custom-indicators`, `PUT/DELETE /{id}`, `POST /preview` | Custom indicators |

Replay step and live poll responses also carry `alert_events`.

### Tests
```
python -m unittest discover -s tests/phase3 -t .
python -m unittest discover -s tests -t .
```
The phase 3 suite needs only numpy and pandas. Frontend pure-logic tests live in `frontend/src/features/phase3/utils/__tests__` and run with `npm test`.

### Phase 3 limitations
- Alerts are not monitored in the background. An alert on a chart that is not stepping or polling will not fire.
- The visible-range volume profile uses the last N bars, not the chart's exact on-screen range.
- Custom indicators applied to the chart are restored from the saved workspace; they are not re-applied on a fresh start with no saved state.
- The calendar covers the current paper account only.

## Limitations

- Live mode polls Swissquote (spot BBO) and Yahoo Finance (1-minute bars) from the browser session. There is no server-side market stream, so a live chart only advances while the app is polling.
- Price alerts are evaluated only during a replay step or a live poll. Nothing runs in the background (see Phase 3).
- Volume in this app is tick volume, not exchange-reported traded volume.
- Fills use the bar's OHLC with a documented conservative intrabar policy. Use finer data for more precise stop/target ordering.
- Liquidation and fees are simulated with the per-instrument settings in `app/market_data/instruments.py`.
- Cross-margin liquidation estimates in the order ticket are approximate.
