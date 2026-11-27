import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowUpRight, Boxes, CircleHelp, ShieldCheck } from "lucide-react";
import AuditLogTable from "./components/AuditLogTable";
import HealthBanner from "./components/HealthBanner";
import RoleSwitcher from "./components/RoleSwitcher";
import TicketTriagePanel from "./components/TicketTriagePanel";
import type { AuditLog, Health, Role, Ticket, Triage } from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    const detail = typeof body.error === "string" ? body.error : `Request failed (${response.status})`;
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export default function App() {
  const [role, setRole] = useState<Role>("Support_Agent");
  const [health, setHealth] = useState<Health | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [triage, setTriage] = useState<Triage | null>(null);
  const [triaging, setTriaging] = useState(false);
  const [approving, setApproving] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [actionOutcome, setActionOutcome] = useState("");
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [nextHealth, nextTickets, nextLogs] = await Promise.all([
        request<Health>("/api/health"),
        request<Ticket[]>("/api/tickets"),
        request<AuditLog[]>("/api/audit-logs")
      ]);
      setHealth(nextHealth);
      setTickets(nextTickets);
      setLogs(nextLogs);
      setSelectedId((current) => current && nextTickets.some((ticket) => ticket.ticketId === current) ? current : nextTickets[0]?.ticketId ?? null);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to connect to the OpsBridge API.");
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => { void loadData(); }, 5000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  const selected = tickets.find((ticket) => ticket.ticketId === selectedId) ?? null;

  async function rerunIngestion() {
    setIngesting(true);
    setError("");
    try {
      await request("/api/ingest", { method: "POST" });
      await loadData();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Ingestion failed.");
    } finally {
      setIngesting(false);
    }
  }

  async function runTriage() {
    if (!selected) return;
    setTriaging(true);
    setError("");
    setActionOutcome("");
    try {
      const result = await request<Triage>("/api/triage", {
        method: "POST",
        body: JSON.stringify({ ticketId: selected.ticketId, role })
      });
      setTriage(result);
      await loadData();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Triage failed.");
    } finally {
      setTriaging(false);
    }
  }

  async function approveAction() {
    if (!triage) return;
    setApproving(true);
    setError("");
    try {
      const outcome = await request<{ status: string; detail: string }>("/api/actions/approve", {
        method: "POST",
        body: JSON.stringify({ actionId: triage.actionId, role, approved: true })
      });
      setActionOutcome(`${outcome.status}: ${outcome.detail}`);
      setTriage(null);
      await loadData();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Action approval failed.");
    } finally {
      setApproving(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink">
      <header className="border-b border-line/80 bg-[#0d1525]">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4 px-5 py-4 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-950/50"><Boxes size={21} /></div>
            <div><div className="flex items-center gap-2"><h1 className="text-base font-bold tracking-tight text-white">Enterprise <span className="text-blue-400">OpsBridge</span></h1><span className="rounded border border-slate-700 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-400">FDE console</span></div><p className="mt-0.5 text-[11px] text-slate-500">Human-supervised enterprise support operations</p></div>
          </div>
          <RoleSwitcher role={role} onChange={(nextRole) => { setRole(nextRole); setTriage(null); setActionOutcome(""); }} />
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] px-5 py-7 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div><div className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-400"><Activity size={12} />Operations workspace</div><h2 className="text-2xl font-bold tracking-tight text-white">Ticket intelligence &amp; control</h2><p className="mt-1.5 max-w-2xl text-sm text-slate-400">Turn inconsistent customer reports into privacy-safe, policy-grounded actions—with an operator in control.</p></div>
          <div className="hidden items-center gap-2 text-[11px] text-slate-500 sm:flex"><ShieldCheck size={14} className="text-emerald-400" />RBAC enforced before policy context</div>
        </div>

        <HealthBanner health={health} busy={ingesting} onIngest={rerunIngestion} />
        {error && <div role="alert" className="mb-5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}
        <TicketTriagePanel tickets={tickets} role={role} selected={selected} onSelect={(ticket) => { setSelectedId(ticket.ticketId); setTriage(null); setActionOutcome(""); }} triage={triage} triaging={triaging} onTriage={runTriage} onApprove={approveAction} approving={approving} actionOutcome={actionOutcome} />
        <div className="mt-6"><AuditLogTable logs={logs} /></div>
        <footer className="flex flex-wrap items-center justify-between gap-3 py-6 text-[10px] text-slate-600"><span>OpsBridge demo · synthetic sample records · approvals are audited</span><span className="inline-flex items-center gap-1"><CircleHelp size={12} />Local API diagnostics <ArrowUpRight size={11} /></span></footer>
      </main>
    </div>
  );
}
