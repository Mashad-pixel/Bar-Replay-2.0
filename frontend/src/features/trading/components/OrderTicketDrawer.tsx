import React, { useState } from 'react';
import { X } from 'lucide-react';

interface Props {
  open: boolean;
  symbol: string;
  currentPrice: number | null;
  precision: number;
  availableMargin: number;
  margin: string;
  leverage: string;
  maintenanceMarginRate: number;
  commissionRate: number;
  onChangeMargin: (v: string) => void;
  onChangeLeverage: (v: string) => void;
  onClose: () => void;
  onSubmit: (payload: {
    symbol: string;
    direction: 'LONG' | 'SHORT';
    order_type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
    sizing_mode: 'MARGIN' | 'LOTS' | 'UNITS' | 'NOTIONAL';
    size_value: number;
    leverage: number;
    margin_mode: 'ISOLATED' | 'CROSS';
    trigger_price?: number;
    limit_price?: number;
    stop_loss?: number | null;
    take_profit?: number | null;
    trailing_stop_distance?: number | null;
  }) => Promise<void>;
}

const LEV_PRESETS = [25, 50, 100, 500, 1000];

export const OrderTicketDrawer: React.FC<Props> = ({
  open,
  symbol,
  currentPrice,
  precision,
  availableMargin,
  margin,
  leverage,
  maintenanceMarginRate,
  commissionRate,
  onChangeMargin,
  onChangeLeverage,
  onClose,
  onSubmit,
}) => {
  const [direction, setDirection] = useState<'LONG' | 'SHORT'>('LONG');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT'>('MARKET');
  const [sizingMode, setSizingMode] = useState<'MARGIN' | 'LOTS' | 'UNITS' | 'NOTIONAL'>('MARGIN');
  const [marginMode, setMarginMode] = useState<'ISOLATED' | 'CROSS'>('ISOLATED');
  const [triggerPrice, setTriggerPrice] = useState('');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [trailingStop, setTrailingStop] = useState('');
  const [customRatio, setCustomRatio] = useState('2.0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const sizeNum = Math.max(0, Number(margin) || 0);
  const levNum = Math.min(1000, Math.max(1, Number(leverage) || 100));
  const estNotional = sizingMode === 'MARGIN' ? sizeNum * levNum : sizingMode === 'NOTIONAL' ? sizeNum : sizeNum * (currentPrice || 0);
  const estPrice = orderType === 'MARKET' ? currentPrice || 0 : Number(triggerPrice) || currentPrice || 0;
  // Same formula as the backend's isolated-margin liquidation: buffer = 1/leverage - (maintenance + fee)
  const liqBuffer = Math.max(0.0001, 1 / levNum - (maintenanceMarginRate + commissionRate));
  const estLiq = estPrice > 0 ? (direction === 'LONG' ? estPrice * (1 - liqBuffer) : estPrice * (1 + liqBuffer)) : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        symbol,
        direction,
        order_type: orderType,
        sizing_mode: sizingMode,
        size_value: sizeNum,
        leverage: levNum,
        margin_mode: marginMode,
        trigger_price: orderType !== 'MARKET' ? Number(triggerPrice) : undefined,
        limit_price: orderType === 'STOP_LIMIT' ? Number(limitPrice) : undefined,
        stop_loss: stopLoss ? Number(stopLoss) : null,
        take_profit: takeProfit ? Number(takeProfit) : null,
        trailing_stop_distance: trailingStop ? Number(trailingStop) : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order was rejected');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="absolute top-2 left-2 z-40 w-[296px] max-h-[calc(100%-16px)] bg-[#131823]/98 border border-[#2c3548] rounded-lg shadow-2xl overflow-y-auto p-3 text-xs">
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#242b3a]">
        <div>
          <div className="font-bold text-white tracking-tight">Paper Order Ticket</div>
          <div className="text-[11px] text-[#8b9bb4] font-mono">
            {symbol} · {currentPrice !== null ? currentPrice.toFixed(precision) : '--'}
          </div>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-[#232b3b] text-[#94a3b8] hover:text-white" title="Close">
          <X size={14} />
        </button>
      </div>

      <form onSubmit={submit} className="space-y-2.5">
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => setDirection('LONG')} className={`py-1.5 rounded font-bold ${direction === 'LONG' ? 'bg-[#089981] text-white' : 'bg-[#0c1018] text-[#8b9bb4]'}`}>
            BUY / LONG
          </button>
          <button type="button" onClick={() => setDirection('SHORT')} className={`py-1.5 rounded font-bold ${direction === 'SHORT' ? 'bg-[#f23645] text-white' : 'bg-[#0c1018] text-[#8b9bb4]'}`}>
            SELL / SHORT
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1 bg-[#0c1018] p-0.5 rounded border border-[#242b3a]">
          {(['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'] as const).map((ot) => (
            <button key={ot} type="button" onClick={() => setOrderType(ot)} className={`py-1 rounded text-[10px] font-semibold ${orderType === ot ? 'bg-[#2962ff] text-white' : 'text-[#8b9bb4]'}`}>
              {ot === 'STOP_LIMIT' ? 'STP-LMT' : ot}
            </button>
          ))}
        </div>

        {orderType !== 'MARKET' && (
          <div className="grid grid-cols-2 gap-1.5">
            <input type="number" step="any" required placeholder="Trigger Price" value={triggerPrice} onChange={(e) => setTriggerPrice(e.target.value)} className="bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1.5 text-white font-mono" />
            {orderType === 'STOP_LIMIT' && (
              <input type="number" step="any" required placeholder="Limit Price" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} className="bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1.5 text-white font-mono" />
            )}
          </div>
        )}

        <div>
          <div className="flex justify-between text-[11px] text-[#8b9bb4] mb-1">
            <span>Size ({sizingMode})</span>
            <span>Avail: ${availableMargin.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex gap-1.5">
            <input type="number" min="0.01" step="any" required value={margin} onChange={(e) => onChangeMargin(e.target.value)} className="flex-1 bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1.5 text-white font-mono" />
            <select value={sizingMode} onChange={(e) => setSizingMode(e.target.value as any)} className="bg-[#0c1018] border border-[#2c3548] rounded px-1.5 text-white text-[11px]">
              <option value="MARGIN">Margin $</option>
              <option value="LOTS">Lots</option>
              <option value="UNITS">Units</option>
              <option value="NOTIONAL">Notional $</option>
            </select>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-[#8b9bb4] mb-1">
            <span>Leverage (1x - 1000x)</span>
            <span className="text-white font-mono font-semibold">{levNum}x</span>
          </div>
          <input type="number" min="1" max="1000" value={leverage} onChange={(e) => onChangeLeverage(e.target.value)} className="w-full bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1 text-white font-mono mb-1" />
          <div className="grid grid-cols-5 gap-1">
            {LEV_PRESETS.map((lv) => (
              <button key={lv} type="button" onClick={() => onChangeLeverage(String(lv))} className={`py-0.5 rounded text-[10px] font-semibold ${levNum === lv ? 'bg-[#2962ff] text-white' : 'bg-[#0c1018] border border-[#242b3a] text-[#8b9bb4]'}`}>
                {lv}x
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-[#0c1018] p-0.5 rounded border border-[#242b3a]">
          {(['ISOLATED', 'CROSS'] as const).map((mm) => (
            <button key={mm} type="button" onClick={() => setMarginMode(mm)} className={`py-1 rounded text-[11px] font-semibold ${marginMode === mm ? 'bg-[#232b3b] text-white' : 'text-[#8b9bb4]'}`}>
              {mm} MARGIN
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] text-[#f23645] mb-0.5">Stop-Loss</label>
            <input type="number" step="any" placeholder="Price" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} className="w-full bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1 text-white font-mono" />
          </div>
          <div>
            <label className="block text-[10px] text-[#089981] mb-0.5">Take-Profit</label>
            <input type="number" step="any" placeholder="Price" value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} className="w-full bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1 text-white font-mono" />
          </div>
        </div>

        <div className="bg-[#0c1018] border border-[#242b3a] rounded p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-[#8b9bb4]">
            <span>Custom Order Ratio (R:R)</span>
            <span className="font-mono text-white font-semibold">1 : {customRatio}</span>
          </div>
          <div className="flex items-center gap-1">
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={customRatio}
              onChange={(e) => {
                setCustomRatio(e.target.value);
                const r = Number(e.target.value);
                const sl = Number(stopLoss);
                if (!isNaN(r) && r > 0 && estPrice > 0 && sl > 0) {
                  const risk = Math.abs(estPrice - sl);
                  setTakeProfit((direction === 'LONG' ? estPrice + risk * r : estPrice - risk * r).toFixed(precision));
                }
              }}
              className="w-16 bg-[#131823] border border-[#2c3548] rounded px-1.5 py-0.5 text-white font-mono"
            />
            {[1, 1.5, 2, 3, 5].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setCustomRatio(String(r));
                  const base = estPrice;
                  if (base > 0) {
                    const sl = Number(stopLoss) || Number((direction === 'LONG' ? base * 0.996 : base * 1.004).toFixed(precision));
                    const risk = Math.abs(base - sl);
                    setStopLoss(sl.toFixed(precision));
                    setTakeProfit((direction === 'LONG' ? base + risk * r : base - risk * r).toFixed(precision));
                  }
                }}
                className="flex-1 py-0.5 rounded bg-[#131823] border border-[#242b3a] hover:border-[#2962ff] text-[10px] text-[#cbd5e1]"
              >
                1:{r}
              </button>
            ))}
          </div>
        </div>

        <input type="number" step="any" placeholder="Trailing Stop Distance (Optional)" value={trailingStop} onChange={(e) => setTrailingStop(e.target.value)} className="w-full bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1 text-white font-mono" />

        <div className="bg-[#0c1018] border border-[#242b3a] rounded p-2 text-[11px] space-y-0.5 font-mono">
          <div className="flex justify-between"><span className="text-[#8b9bb4]">Est. Notional</span><span className="text-white">${estNotional.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span></div>
          <div className="flex justify-between"><span className="text-[#8b9bb4]">Est. Sim. Liq</span><span className="text-[#f59e0b]">{estLiq > 0 ? estLiq.toFixed(precision) : '--'}</span></div>
        </div>

        {error && (
          <div className="rounded border border-[#f23645]/40 bg-[#f23645]/10 px-2 py-1.5 text-[11px] text-[#ff8a93]">
            {error}
          </div>
        )}

        <button type="submit" disabled={busy || currentPrice === null} className={`w-full py-2 rounded font-bold text-white ${direction === 'LONG' ? 'bg-[#089981] hover:bg-[#078570]' : 'bg-[#f23645] hover:bg-[#d92d3b]'}`}>
          {busy ? 'Submitting...' : `Submit ${direction} ${orderType}`}
        </button>
      </form>
    </aside>
  );
};
