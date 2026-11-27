import { Activity, AlertTriangle, CheckCircle2, Database, RefreshCw } from "lucide-react";
import type { Health } from "../types";

export default function HealthBanner({ health, busy, onIngest }: {
  health: Health | null;
  busy: boolean;
  onIngest: () => void;
}) {
  const healthy = health?.status === "healthy";
  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-panel/80 px-5 py-4">
      <div className="flex items-center gap-3">
        <span className={`grid h-9 w-9 place-items-center rounded-lg ${healthy ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-400"}`}>
          {health ? healthy ? <CheckCircle2 size={19} /> : <AlertTriangle size={19} /> : <Activity size={19} />}
        </span>
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            {health ? (healthy ? "All systems operational" : "System needs attention") : "Connecting to OpsBridge…"}
            <span className={`h-1.5 w-1.5 rounded-full ${healthy ? "bg-emerald-400" : "bg-amber-400"}`} />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1"><Database size={13} />DB {health?.database ?? "checking"}</span>
            <span>{health?.totalTicketsIngested ?? "—"} tickets</span>
            <span>{health?.piiFieldsMasked ?? "—"} PII fields masked</span>
            <span className={health?.malformedRowsCaught ? "text-amber-300" : ""}>{health?.malformedRowsCaught ?? "—"} malformed rows</span>
            <span>{health?.duplicateRowsSkipped ?? "—"} duplicates skipped</span>
          </div>
        </div>
      </div>
      <button onClick={onIngest} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-line bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-blue-500/50 hover:bg-slate-700 disabled:opacity-50">
        <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> Re-run ingestion
      </button>
    </section>
  );
}
