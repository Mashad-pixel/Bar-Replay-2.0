import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api/client';
import { RiskAlert, RiskAlertsPayload, RiskAlertSeverity } from '../../../types/simulator';

interface Props {
  /** Replay clock position. Alerts re-evaluate (debounced) whenever it changes: this is the replay-driven risk monitor. */
  replayTs?: number;
}

const SEVERITY_STYLE: Record<RiskAlertSeverity, { label: string; text: string; bg: string }> = {
  critical: { label: 'CRITICAL', text: 'text-[#f23645]', bg: 'bg-[#f23645]/15' },
  warning: { label: 'WARNING', text: 'text-[#f5b942]', bg: 'bg-[#f5b942]/15' },
  info: { label: 'INFO', text: 'text-[#60a5fa]', bg: 'bg-[#2962ff]/15' },
};

const NO_DATA: Record<string, string> = {
  no_replay: 'Start a replay to monitor risk.',
  missing_history: 'Price history is missing for some open symbols.',
  insufficient_data: 'Not enough bars yet. Step the replay forward.',
};

export const RiskAlertsPanel: React.FC<Props> = ({ replayTs }) => {
  const [data, setData] = useState<RiskAlertsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = ++requestSeq.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.getRiskAlerts(200);
        if (seq === requestSeq.current) {
          setData(res);
          setError(null);
        }
      } catch (e) {
        if (seq === requestSeq.current) setError(e instanceof Error ? e.message : 'Alerts request failed');
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [replayTs]);

  const header = (
    <div className="flex items-center justify-between mb-1.5">
      <div className="text-[11px] font-semibold text-[#94a3b8]">Risk alerts</div>
      <div className="flex items-center gap-2 text-[10px]">
        {data && (
          <>
            <span className="text-[#f23645]">{data.counts.critical} critical</span>
            <span className="text-[#f5b942]">{data.counts.warning} warning</span>
          </>
        )}
        {loading && <span className="text-[#738299]">Updating…</span>}
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (error) {
    body = <div className="text-[11px] text-[#f23645]">{error}</div>;
  } else if (!data) {
    body = <div className="text-[11px] text-[#738299]">Checking risk…</div>;
  } else if (data.alerts.length === 0) {
    body = <div className="text-[11px] text-[#089981] py-1">No active alerts. Limits are within bounds.</div>;
  } else {
    body = (
      <div className="space-y-1.5 max-h-[170px] overflow-auto pr-1">
        {data.alerts.map((a: RiskAlert) => {
          const st = SEVERITY_STYLE[a.severity];
          return (
            <div key={a.id} className={`rounded border border-[#242b3a] p-1.5 ${st.bg}`}>
              <div className="flex items-center gap-2">
                <span className={`text-[9px] font-bold ${st.text}`}>{st.label}</span>
                <span className="text-[11px] font-semibold text-white">{a.title}</span>
              </div>
              <div className="text-[10px] text-[#cbd5e1] mt-0.5 leading-snug">{a.detail}</div>
            </div>
          );
        })}
      </div>
    );
  }

  const note = data && data.status !== 'ok' && data.status !== 'no_positions' && NO_DATA[data.status];

  return (
    <div>
      {header}
      {note && <div className="text-[10px] text-[#738299] mb-1">{note}</div>}
      {body}
    </div>
  );
};
