import { ChevronDown, ChevronRight, ClipboardList } from "lucide-react";
import { useState } from "react";
import type { AuditLog } from "../types";

export default function AuditLogTable({ logs }: { logs: AuditLog[] }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div className="flex items-center gap-2">
          <ClipboardList size={17} className="text-blue-400" />
          <h2 className="text-sm font-semibold text-slate-100">Operator audit trail</h2>
        </div>
        <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-400">{logs.length} events</span>
      </div>
      {!logs.length ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">Triage and approval events will appear here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="bg-slate-900/50 text-[10px] uppercase tracking-wider text-slate-500">
              <tr><th className="w-8 px-4 py-3" /><th className="px-3 py-3">Event</th><th className="px-3 py-3">Ticket</th><th className="px-3 py-3">Operator role</th><th className="px-3 py-3">Timestamp</th><th className="px-3 py-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {logs.map((log) => (
                <FragmentRow key={log.id} log={log} open={expanded === log.id} onToggle={() => setExpanded(expanded === log.id ? null : log.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function FragmentRow({ log, open, onToggle }: { log: AuditLog; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr onClick={onToggle} className="cursor-pointer text-slate-300 hover:bg-slate-800/40">
        <td className="px-4 py-3 text-slate-500">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
        <td className="px-3 py-3 capitalize">{log.eventType.replace("_", " ")}</td>
        <td className="px-3 py-3 font-mono text-blue-300">{log.ticketId}</td>
        <td className="px-3 py-3">{log.role.replace("_", " ")}</td>
        <td className="px-3 py-3 text-slate-400">{new Date(log.timestamp).toLocaleString()}</td>
        <td className="px-3 py-3"><span className="rounded-full bg-slate-700/70 px-2 py-1">{log.status}</span></td>
      </tr>
      {open && <tr><td colSpan={6} className="bg-slate-950/50 px-6 py-4">
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-slate-400">{JSON.stringify(log.payload, null, 2)}</pre>
      </td></tr>}
    </>
  );
}
