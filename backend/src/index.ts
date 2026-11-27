import "dotenv/config";
import express from "express";
import cors from "cors";
import { z } from "zod";
import { db } from "./db.js";
import { getIngestionSummary, ingestTickets, type TicketRecord } from "./ingest.js";
import { roles, triageTicket, validateAction, type Role } from "./rbacAgent.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const startedAt = Date.now();
const roleSchema = z.enum(roles);
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") ?? true }));
app.use(express.json({ limit: "256kb" }));

const ticketById = db.prepare("SELECT * FROM tickets WHERE ticket_id = ?");
const auditInsert = db.prepare(`
  INSERT INTO audit_logs (event_type, ticket_id, actor_role, timestamp, status, payload)
  VALUES (?, ?, ?, ?, ?, ?)
`);

app.get("/api/health", (_req, res) => {
  let database = "healthy";
  try {
    db.prepare("SELECT 1").get();
  } catch {
    database = "unhealthy";
  }
  const ticketCount = (db.prepare("SELECT COUNT(*) AS count FROM tickets").get() as { count: number }).count;
  const auditCount = (db.prepare("SELECT COUNT(*) AS count FROM audit_logs").get() as { count: number }).count;
  const summary = getIngestionSummary();
  res.json({
    status: database === "healthy" ? "healthy" : "degraded",
    database,
    totalTicketsIngested: ticketCount,
    malformedRowsCaught: summary.malformedRows,
    duplicateRowsSkipped: summary.duplicates,
    piiFieldsMasked: summary.piiFieldsMasked,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    auditEvents: auditCount,
    openAiConfigured: Boolean(process.env.OPENAI_API_KEY)
  });
});

app.get("/api/tickets", (_req, res) => {
  const rows = db.prepare("SELECT * FROM tickets ORDER BY ticket_id").all() as Array<{
    ticket_id: string; raw_payload: string; normalized_payload: string; warnings: string;
    ingestion_status: string; ingested_at: string;
  }>;
  res.json(rows.map((row) => ({
    ticketId: row.ticket_id,
    raw: JSON.parse(row.raw_payload),
    normalized: JSON.parse(row.normalized_payload) as TicketRecord,
    warnings: JSON.parse(row.warnings) as string[],
    ingestionStatus: row.ingestion_status,
    ingestedAt: row.ingested_at
  })));
});

app.post("/api/ingest", (_req, res) => {
  try {
    res.json({ ok: true, ...ingestTickets() });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Ingestion failed." });
  }
});

app.post("/api/triage", async (req, res) => {
  const request = z.object({ ticketId: z.string().min(1), role: roleSchema }).safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: request.error.flatten() });
  const row = ticketById.get(request.data.ticketId) as { normalized_payload: string } | undefined;
  if (!row) return res.status(404).json({ error: "Ticket not found." });

  try {
    const ticket = JSON.parse(row.normalized_payload) as TicketRecord;
    const { result, actionId } = await triageTicket(ticket, request.data.role);
    db.prepare(`
      INSERT INTO pending_actions (action_id, ticket_id, action, role, status, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `).run(actionId, request.data.ticketId, JSON.stringify(result.action), request.data.role, new Date().toISOString());
    auditInsert.run("triage", request.data.ticketId, request.data.role, new Date().toISOString(), "recommended", JSON.stringify({
      recommendation: result.recommendation,
      citedPolicies: result.citedPolicies.map((policy) => policy.id),
      blockedPolicyIds: result.blockedPolicyIds,
      action: result.action
    }));
    return res.json({ actionId, ...result });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "Triage failed." });
  }
});

app.post("/api/actions/approve", async (req, res) => {
  const request = z.object({
    actionId: z.string().uuid(),
    role: roleSchema,
    approved: z.literal(true)
  }).safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: request.error.flatten() });
  const pending = db.prepare("SELECT * FROM pending_actions WHERE action_id = ?").get(request.data.actionId) as {
    action_id: string; ticket_id: string; action: string; role: Role; status: string;
  } | undefined;
  if (!pending) return res.status(404).json({ error: "Queued action not found." });
  if (pending.status !== "pending") return res.status(409).json({ error: "This action has already been processed." });

  const action = validateAction(JSON.parse(pending.action));
  let outcome: { status: "executed" | "simulated" | "failed"; detail: string };
  try {
    const webhookUrl = process.env.WEBHOOK_URL;
    if (!webhookUrl) {
      outcome = { status: "simulated", detail: "No WEBHOOK_URL configured; approval recorded without an external side effect." };
    } else {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, approvedBy: request.data.role, approvedAt: new Date().toISOString() }),
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error(`Webhook returned HTTP ${response.status}.`);
      outcome = { status: "executed", detail: "Webhook accepted the approved action." };
    }
  } catch (error) {
    outcome = { status: "failed", detail: error instanceof Error ? error.message : "Webhook execution failed." };
  }

  const timestamp = new Date().toISOString();
  const persist = db.transaction(() => {
    db.prepare("UPDATE pending_actions SET status = ? WHERE action_id = ?").run(outcome.status, pending.action_id);
    auditInsert.run("action_approval", pending.ticket_id, request.data.role, timestamp, outcome.status, JSON.stringify({
      actionId: pending.action_id, action, outcome
    }));
  });
  persist();
  return res.status(outcome.status === "failed" ? 502 : 200).json({ actionId: pending.action_id, ...outcome });
});

app.get("/api/audit-logs", (_req, res) => {
  const rows = db.prepare("SELECT * FROM audit_logs ORDER BY timestamp DESC, id DESC").all() as Array<{
    id: number; event_type: string; ticket_id: string; actor_role: Role;
    timestamp: string; status: string; payload: string;
  }>;
  res.json(rows.map((row) => ({
    id: row.id, eventType: row.event_type, ticketId: row.ticket_id, role: row.actor_role,
    timestamp: row.timestamp, status: row.status, payload: JSON.parse(row.payload)
  })));
});

const server = app.listen(port, () => {
  console.log(`Enterprise OpsBridge API listening on http://localhost:${port}`);
});

try {
  const summary = ingestTickets();
  console.log(`Ticket ingestion complete: ${summary.ingested} unique, ${summary.duplicates} duplicate rows skipped.`);
} catch (error) {
  server.close();
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => {
    db.close();
    process.exit(0);
  }));
}
