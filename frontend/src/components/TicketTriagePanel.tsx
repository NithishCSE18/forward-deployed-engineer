import { AlertOctagon, ArrowRight, Bot, Check, CircleDollarSign, Clock3, FileText, LockKeyhole, ShieldAlert, Sparkles } from "lucide-react";
import { useState } from "react";
import type { Role, Ticket, Triage } from "../types";

function severityClass(value: string) {
  if (value === "critical" || value === "high") return "border-rose-500/20 bg-rose-500/10 text-rose-300";
  if (value === "medium") return "border-amber-500/20 bg-amber-500/10 text-amber-300";
  return "border-slate-600 bg-slate-700/40 text-slate-300";
}

export default function TicketTriagePanel({ tickets, role, selected, onSelect, triage, triaging, onTriage, onApprove, approving, actionOutcome }: {
  tickets: Ticket[];
  role: Role;
  selected: Ticket | null;
  onSelect: (ticket: Ticket) => void;
  triage: Triage | null;
  triaging: boolean;
  onTriage: () => void;
  onApprove: () => void;
  approving: boolean;
  actionOutcome: string;
}) {
  const [rawOpen, setRawOpen] = useState(false);
  return (
    <div className="grid min-h-[610px] gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
      <aside className="overflow-hidden rounded-xl border border-line bg-panel">
        <div className="flex items-center justify-between border-b border-line px-4 py-4">
          <div><h2 className="text-sm font-semibold text-slate-100">Incoming tickets</h2><p className="mt-1 text-xs text-slate-500">Normalized support queue</p></div>
          <span className="rounded-full bg-slate-800 px-2 py-1 text-xs text-slate-400">{tickets.length}</span>
        </div>
        <div className="max-h-[560px] overflow-y-auto p-2">
          {tickets.map((ticket) => (
            <button key={ticket.ticketId} onClick={() => onSelect(ticket)} className={`mb-1 w-full rounded-lg border p-3 text-left transition ${selected?.ticketId === ticket.ticketId ? "border-blue-500/50 bg-blue-500/10" : "border-transparent hover:bg-slate-800/70"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-slate-200">{ticket.ticketId}</span>
                <span className={`rounded-full border px-1.5 py-0.5 text-[9px] uppercase ${severityClass(ticket.normalized.severity)}`}>{ticket.normalized.severity}</span>
              </div>
              <p className="mt-2 truncate text-xs text-slate-300">{ticket.normalized.description}</p>
              <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                <span className="capitalize">{ticket.normalized.category}</span>
                <span className="inline-flex items-center gap-1">{ticket.ingestionStatus === "NEEDS_REVIEW" ? <AlertOctagon size={11} className="text-amber-400" /> : <Clock3 size={11} />}{ticket.ingestionStatus === "NEEDS_REVIEW" ? "Review" : ticket.normalized.created_at?.slice(0, 10)}</span>
              </div>
            </button>
          ))}
          {!tickets.length && <p className="p-5 text-center text-xs text-slate-500">No tickets loaded. Check the API connection.</p>}
        </div>
      </aside>

      <section className="min-w-0 space-y-4">
        {!selected ? (
          <div className="grid h-full min-h-[400px] place-items-center rounded-xl border border-dashed border-line bg-panel/50 text-center">
            <div><FileText size={30} className="mx-auto text-slate-600" /><p className="mt-3 text-sm text-slate-400">Select a ticket to review its normalized record.</p></div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-panel px-5 py-4">
              <div>
                <div className="flex items-center gap-2"><h2 className="font-mono text-sm font-semibold text-slate-100">{selected.ticketId}</h2><span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${severityClass(selected.normalized.severity)}`}>{selected.normalized.severity}</span></div>
                <p className="mt-1.5 text-xs text-slate-400">{selected.normalized.category} · {selected.normalized.created_at ? new Date(selected.normalized.created_at).toLocaleString() : "Timestamp unavailable"}</p>
              </div>
              <button onClick={onTriage} disabled={triaging} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-950/40 transition hover:bg-blue-500 disabled:opacity-50">
                <Sparkles size={15} />{triaging ? "Analyzing…" : "Run RBAC AI triage"}<ArrowRight size={14} />
              </button>
            </div>

            {selected.warnings.length > 0 && <div className="flex gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"><AlertOctagon size={15} className="mt-0.5 shrink-0" /><span><b>Ingestion needs review:</b> {selected.warnings.join(" ")}</span></div>}

            <div className="grid gap-4 xl:grid-cols-2">
              <div className="overflow-hidden rounded-xl border border-line bg-panel">
                <div className="flex items-center justify-between border-b border-line px-4 py-3"><h3 className="text-xs font-semibold text-slate-200">Raw messy input</h3><span className="rounded bg-rose-500/10 px-2 py-1 text-[9px] uppercase tracking-wider text-rose-300">Unmasked · restricted</span></div>
                <button onClick={() => setRawOpen(!rawOpen)} className="flex w-full items-center justify-between px-4 py-3 text-left text-xs text-slate-500">
                  {rawOpen ? "Hide raw PII record" : "Reveal raw input for authorized review"}<LockKeyhole size={13} />
                </button>
                {rawOpen && <pre className="max-h-64 overflow-auto border-t border-line bg-slate-950/50 p-4 text-[10px] leading-relaxed text-slate-400">{JSON.stringify(selected.raw, null, 2)}</pre>}
                {!rawOpen && <p className="px-4 pb-4 text-xs text-slate-500">Raw values stay in the local database. Expand only when required for review.</p>}
              </div>
              <div className="overflow-hidden rounded-xl border border-emerald-500/15 bg-panel">
                <div className="flex items-center justify-between border-b border-line px-4 py-3"><h3 className="text-xs font-semibold text-slate-200">Normalized &amp; PII-masked</h3><span className="rounded bg-emerald-500/10 px-2 py-1 text-[9px] uppercase tracking-wider text-emerald-300">Safe for triage</span></div>
                <pre className="max-h-[330px] overflow-auto p-4 text-[10px] leading-relaxed text-emerald-100/80">{JSON.stringify(selected.normalized, null, 2)}</pre>
              </div>
            </div>

            {triage && triage.action.ticketId === selected.ticketId && (
              <div className="space-y-4 rounded-xl border border-blue-500/20 bg-panel p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-500/10 text-blue-300"><Bot size={17} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-100">Triage recommendation</h3><span className="text-[10px] text-slate-500">Confidence {(triage.confidence * 100).toFixed(0)}%</span></div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-300">{triage.recommendation}</p>
                  </div>
                </div>
                {triage.blockedPolicyIds.length > 0 && <div className="flex gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-200"><ShieldAlert size={15} className="mt-0.5 shrink-0" /><div><b>Restricted policies withheld by RBAC.</b><p className="mt-1 text-amber-100/75">Your {role.replace("_", " ")} clearance cannot access: {triage.blockedPolicyIds.join(", ")}. These documents were excluded before triage.</p></div></div>}
                <div className="grid gap-4 md:grid-cols-2">
                  <div><h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Permitted policy citations</h4>
                    {triage.citedPolicies.length ? <ul className="space-y-1.5">{triage.citedPolicies.map((policy) => <li key={policy.id} className="flex items-center gap-2 text-xs text-slate-300"><FileText size={13} className="text-blue-400" /><span className="font-mono text-blue-300">{policy.id}</span><span>{policy.title}</span></li>)}</ul> : <p className="text-xs text-slate-500">No applicable permitted policy cited.</p>}
                  </div>
                  <div><h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Proposed webhook action · {triage.action.type}</h4>
                    <p className="text-xs leading-relaxed text-slate-300">{triage.action.reason}</p><p className="mt-1 text-[10px] text-slate-500">Target: {triage.action.target}{triage.action.amount !== undefined ? ` · $${triage.action.amount.toFixed(2)}` : ""}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <p className="flex items-center gap-1.5 text-[10px] text-slate-500"><CircleDollarSign size={13} />No external action runs until you approve.</p>
                  <div className="flex items-center gap-3">
                    {actionOutcome && <span className="text-xs text-slate-300">{actionOutcome}</span>}
                    <button onClick={onApprove} disabled={approving} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50">
                      {approving ? <Clock3 size={14} /> : <Check size={14} />}{approving ? "Approving…" : "Approve & fire webhook"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
