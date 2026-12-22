import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../../services/api/client';
import { OrderPreviewPayload } from '../../../types/simulator';

export type TicketSizingMode = 'LOTS' | 'UNITS';

interface OrderSubmitPayload {
  symbol: string;
  direction: 'LONG' | 'SHORT';
  order_type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  sizing_mode: TicketSizingMode;
  size_value: number;
  leverage: number;
  margin_mode: 'ISOLATED' | 'CROSS';
  trigger_price?: number;
  limit_price?: number;
  stop_loss?: number | null;
  take_profit?: number | null;
  trailing_stop_distance?: number | null;
}

interface Props {
  open: boolean;
  symbol: string;
  currentPrice: number | null;
  precision: number;
  sizeValue: string;
  sizingMode: TicketSizingMode;
  leverage: string;
  onChangeSizeValue: (v: string) => void;
  onChangeSizingMode: (m: TicketSizingMode) => void;
  onChangeLeverage: (v: string) => void;
  onClose: () => void;
  onSubmit: (payload: OrderSubmitPayload) => Promise<void>;
}

const LEV_PRESETS = [25, 50, 100, 500, 1000];

export const OrderTicketDrawer: React.FC<Props> = ({
  open,
  symbol,
  currentPrice,
  precision,
  sizeValue,
  sizingMode,
  leverage,
  onChangeSizeValue,
  onChangeSizingMode,
  onChangeLeverage,
  onClose,
  onSubmit,
}) => {
  const [direction, setDirection] = useState<'LONG' | 'SHORT'>('LONG');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT'>('MARKET');
  const [marginMode, setMarginMode] = useState<'ISOLATED' | 'CROSS'>('ISOLATED');
  const [triggerPrice, setTriggerPrice] = useState('');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [trailingStop, setTrailingStop] = useState('');
  const [customRatio, setCustomRatio] = useState('2.0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderPreviewPayload | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const rawSize = sizeValue.trim();
  const parsedSize = rawSize === '' ? NaN : Number(rawSize);
  const sizeValid = Number.isFinite(parsedSize) && parsedSize > 0;
  const sizeNum = sizeValid ? parsedSize : 0;

  const rawLev = leverage.trim();
  const parsedLev = rawLev === '' ? NaN : Number(rawLev);
  const levValid = Number.isFinite(parsedLev) && parsedLev >= 1 && parsedLev <= 1000;
  const levNum = levValid ? parsedLev : 0;

  const inputError = !sizeValid
    ? `Enter a valid ${sizingMode === 'LOTS' ? 'lot' : 'unit'} size greater than 0.`
    : !levValid
    ? 'Leverage must be between 1x and 1000x (cannot be 0 or empty).'
    : null;

  const estPrice = orderType === 'MARKET' ? currentPrice || 0 : Number(triggerPrice) || currentPrice || 0;

  useEffect(() => {
    if (!open || currentPrice === null || !sizeValid || !levValid) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    if (orderType !== 'MARKET' && !(Number(triggerPrice) > 0)) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    if (orderType === 'STOP_LIMIT' && !(Number(limitPrice) > 0)) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .previewOrder(
          {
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
          },
          ctrl.signal
        )
        .then((res) => {
          if (!ctrl.signal.aborted) {
            setPreview(res);
            setPreviewError(null);
          }
        })
        .catch((err) => {
          if (!ctrl.signal.aborted) {
            setPreview(null);
            setPreviewError(err instanceof Error ? err.message : 'Invalid order parameters');
          }
        });
    }, 90);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [
    open,
    symbol,
    currentPrice,
    direction,
    orderType,
    sizingMode,
    sizeValid,
    levValid,
    sizeNum,
    levNum,
    marginMode,
    triggerPrice,
    limitPrice,
    stopLoss,
    takeProfit,
    trailingStop,
  ]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inputError) {
      setError(inputError);
      return;
    }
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
    <aside className="absolute bottom-2 right-20 z-40 w-[272px] max-h-[calc(100%-24px)] bg-[#11151e]/95 backdrop-blur border border-[#242c3d] rounded-lg shadow-2xl overflow-y-auto p-2.5 text-[11px]">
      <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[#1f2636]">
        <div className="flex items-center gap-1.5">
          <span className="font-bold text-white">{symbol}</span>
          <span className="text-[#8b9bb4] font-mono">
            {currentPrice !== null ? currentPrice.toFixed(precision) : '--'}
          </span>
        </div>
        <button onClick={onClose} className="p-0.5 rounded hover:bg-[#232b3b] text-[#94a3b8] hover:text-white" title="Close">
          <X size={13} />
        </button>
      </div>

      <form onSubmit={submit} className="space-y-2">
        <div className="grid grid-cols-2 gap-1">
          <button type="button" onClick={() => setDirection('LONG')} className={`py-1 rounded font-bold text-[11px] ${direction === 'LONG' ? 'bg-[#089981] text-white' : 'bg-[#0c1018] text-[#8b9bb4]'}`}>
            Buy / Long
          </button>
          <button type="button" onClick={() => setDirection('SHORT')} className={`py-1 rounded font-bold text-[11px] ${direction === 'SHORT' ? 'bg-[#f23645] text-white' : 'bg-[#0c1018] text-[#8b9bb4]'}`}>
            Sell / Short
          </button>
        </div>

        <div className="grid grid-cols-4 gap-0.5 bg-[#0c1018] p-0.5 rounded border border-[#1f2636]">
          {(['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'] as const).map((ot) => (
            <button key={ot} type="button" onClick={() => setOrderType(ot)} className={`py-0.5 rounded text-[9.5px] font-semibold ${orderType === ot ? 'bg-[#2962ff] text-white' : 'text-[#8b9bb4]'}`}>
              {ot === 'STOP_LIMIT' ? 'STP-LMT' : ot}
            </button>
          ))}
        </div>

        {orderType !== 'MARKET' && (
          <div className="grid grid-cols-2 gap-1">
            <input type="number" step="any" required placeholder="Trigger Px" value={triggerPrice} onChange={(e) => setTriggerPrice(e.target.value)} className="bg-[#0c1018] border border-[#242c3d] rounded px-2 py-1 text-white font-mono" />
            {orderType === 'STOP_LIMIT' && (
              <input type="number" step="any" required placeholder="Limit Px" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} className="bg-[#0c1018] border border-[#242c3d] rounded px-2 py-1 text-white font-mono" />
            )}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between text-[10px] text-[#8b9bb4] mb-1">
            <span>Quantity ({sizingMode === 'LOTS' ? 'Lots' : 'Units'})</span>
            <div className="inline-flex rounded bg-[#0c1018] border border-[#242c3d] p-0.5">
              {(['LOTS', 'UNITS'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    if (m !== sizingMode) {
                      onChangeSizingMode(m);
                      onChangeSizeValue(m === 'LOTS' ? '0.10' : '10');
                    }
                  }}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold ${sizingMode === m ? 'bg-[#2962ff] text-white' : 'text-[#8b9bb4]'}`}
                >
                  {m === 'LOTS' ? 'Lots' : 'Units'}
                </button>
              ))}
            </div>
          </div>
          <input
            type="number"
            min="0.01"
            step="any"
            required
            value={sizeValue}
            onChange={(e) => onChangeSizeValue(e.target.value)}
            className="w-full bg-[#0c1018] border border-[#242c3d] rounded px-2 py-1 text-white font-mono"
          />
        </div>

        <div>
          <div className="flex justify-between text-[10px] text-[#8b9bb4] mb-0.5">
            <span>Leverage</span>
            <span className={`font-mono font-semibold ${levValid ? 'text-white' : 'text-[#f23645]'}`}>
              {levValid ? `${levNum}x` : 'Invalid'}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="1"
              max="1000"
              step="any"
              value={leverage}
              onChange={(e) => {
                setError(null);
                onChangeLeverage(e.target.value);
              }}
              className={`w-16 bg-[#0c1018] border rounded px-1.5 py-0.5 text-white font-mono outline-none ${
                levValid ? 'border-[#242c3d]' : 'border-[#f23645]'
              }`}
            />
            <div className="flex-1 grid grid-cols-5 gap-0.5">
              {LEV_PRESETS.map((lv) => (
                <button
                  key={lv}
                  type="button"
                  onClick={() => {
                    setError(null);
                    onChangeLeverage(String(lv));
                  }}
                  className={`py-0.5 rounded text-[9.5px] font-semibold ${
                    levValid && levNum === lv ? 'bg-[#2962ff] text-white' : 'bg-[#0c1018] border border-[#1f2636] text-[#8b9bb4]'
                  }`}
                >
                  {lv}x
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-0.5 bg-[#0c1018] p-0.5 rounded border border-[#1f2636]">
          {(['ISOLATED', 'CROSS'] as const).map((mm) => (
            <button key={mm} type="button" onClick={() => setMarginMode(mm)} className={`py-0.5 rounded text-[10px] font-semibold ${marginMode === mm ? 'bg-[#232b3b] text-white' : 'text-[#8b9bb4]'}`}>
              {mm}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1">
          <div>
            <label className="block text-[9.5px] text-[#f23645] mb-0.5">Stop-Loss</label>
            <input type="number" step="any" placeholder="Price" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} className="w-full bg-[#0c1018] border border-[#242c3d] rounded px-2 py-1 text-white font-mono" />
          </div>
          <div>
            <label className="block text-[9.5px] text-[#089981] mb-0.5">Take-Profit</label>
            <input type="number" step="any" placeholder="Price" value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} className="w-full bg-[#0c1018] border border-[#242c3d] rounded px-2 py-1 text-white font-mono" />
          </div>
        </div>

        <div className="flex items-center gap-1 bg-[#0c1018] border border-[#1f2636] rounded px-1.5 py-1">
          <span className="text-[9.5px] text-[#8b9bb4] shrink-0">R:R</span>
          <input
            type="number"
            step="0.1"
            min="0.1"
            value={customRatio}
            onChange={(e) => {
              setCustomRatio(e.target.value);
              const r = Number(e.target.value);
              const sl = Number(stopLoss);
              const base = preview?.fill_price || estPrice;
              if (!isNaN(r) && r > 0 && base > 0 && sl > 0) {
                const risk = Math.abs(base - sl);
                setTakeProfit((direction === 'LONG' ? base + risk * r : base - risk * r).toFixed(precision));
              }
            }}
            className="w-11 bg-[#131823] border border-[#242c3d] rounded px-1 py-0.5 text-white font-mono"
          />
          {[1, 2, 3, 5].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setCustomRatio(String(r));
                const base = preview?.fill_price || estPrice;
                if (base > 0) {
                  const sl = Number(stopLoss) || Number((direction === 'LONG' ? base * 0.996 : base * 1.004).toFixed(precision));
                  const risk = Math.abs(base - sl);
                  setStopLoss(sl.toFixed(precision));
                  setTakeProfit((direction === 'LONG' ? base + risk * r : base - risk * r).toFixed(precision));
                }
              }}
              className="flex-1 py-0.5 rounded bg-[#131823] border border-[#1f2636] hover:border-[#2962ff] text-[9.5px] text-[#cbd5e1]"
            >
              1:{r}
            </button>
          ))}
        </div>

        <input type="number" step="any" placeholder="Trailing Stop Dist (Optional)" value={trailingStop} onChange={(e) => setTrailingStop(e.target.value)} className="w-full bg-[#0c1018] border border-[#242c3d] rounded px-2 py-1 text-white font-mono" />

        <div className="bg-[#0c1018] border border-[#1f2636] rounded p-1.5 text-[10.5px] space-y-0.5 font-mono">
          <div className="flex justify-between">
            <span className="text-[#8b9bb4]">Fill Price</span>
            <span className="text-white">{preview ? preview.fill_price.toFixed(precision) : '--'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8b9bb4]">Lots / Units</span>
            <span className="text-white">{preview ? `${preview.lots} lots · ${preview.base_units.toFixed(2)} u` : '--'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8b9bb4]">Notional</span>
            <span className="text-white">{preview ? `$${preview.notional_usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '--'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8b9bb4]">Margin / Fee</span>
            <span className="text-white">{preview ? `$${preview.margin_usd.toFixed(2)} / $${preview.opening_fee.toFixed(2)}` : '--'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8b9bb4]">Avail After Order</span>
            <span className="text-[#089981]">{preview ? `$${preview.available_margin_after.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '--'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8b9bb4]">Sim. Liq</span>
            <span className="text-[#f59e0b]">
              {preview ? (preview.liquidation_price !== null ? preview.liquidation_price.toFixed(precision) : 'n/a (not reachable)') : '--'}
            </span>
          </div>
          {preview?.merges_existing && (
            <div className="pt-1 mt-0.5 border-t border-[#1f2636] text-[10px] text-[#60a5fa] font-sans">
              Adds to {direction} → <b>{preview.resulting_lots} lots</b> ({preview.resulting_base_units.toFixed(2)} u, margin ${preview.resulting_margin_usd.toFixed(2)}) @{' '}
              <b>{preview.resulting_entry_price.toFixed(precision)}</b>
            </div>
          )}
        </div>

        {(inputError || error || previewError) && (
          <div className="rounded border border-[#f23645]/40 bg-[#f23645]/10 px-2 py-1 text-[10.5px] text-[#ff8a93]">
            {inputError || error || previewError}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || currentPrice === null || !!inputError || !!previewError}
          className={`w-full py-1.5 rounded font-bold text-white disabled:opacity-40 ${direction === 'LONG' ? 'bg-[#089981] hover:bg-[#078570]' : 'bg-[#f23645] hover:bg-[#d92d3b]'}`}
        >
          {busy ? 'Submitting...' : preview?.merges_existing ? `Add ${direction} (${orderType})` : `${direction} ${orderType}`}
        </button>
      </form>
    </aside>
  );
};
