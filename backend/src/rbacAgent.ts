import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { TicketRecord } from "./ingest.js";

export const roles = ["Support_Agent", "Billing_Manager", "Admin"] as const;
export type Role = (typeof roles)[number];

type PolicyDocument = { id: string; title: string; clearance: Role; content: string };
const policyPath = process.env.POLICY_DOCS_PATH ?? path.resolve("../sample_data/policy_docs.json");
const roleLevel: Record<Role, number> = { Support_Agent: 1, Billing_Manager: 2, Admin: 3 };

const webhookActionSchema = z.object({
  type: z.enum(["issue_refund", "escalate_soc2", "escalate_billing", "update_account"]),
  ticketId: z.string().min(1),
  reason: z.string().min(1),
  amount: z.number().nonnegative().optional(),
  target: z.string().min(1)
}).strict();
export type WebhookAction = z.infer<typeof webhookActionSchema>;

export type TriageResult = {
  recommendation: string;
  confidence: number;
  citedPolicies: Array<Pick<PolicyDocument, "id" | "title">>;
  blockedPolicyIds: string[];
  action: WebhookAction;
};

function loadPolicies(): PolicyDocument[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(policyPath, "utf8"));
  const schema = z.array(z.object({
    id: z.string(), title: z.string(), clearance: z.enum(roles), content: z.string()
  }));
  return schema.parse(parsed);
}

function selectPolicies(role: Role) {
  const documents = loadPolicies();
  return {
    permitted: documents.filter((doc) => roleLevel[doc.clearance] <= roleLevel[role]),
    blocked: documents.filter((doc) => roleLevel[doc.clearance] > roleLevel[role]).map(({ id }) => id)
  };
}

function fallbackTriage(ticket: TicketRecord, role: Role, permitted: PolicyDocument[], blockedPolicyIds: string[]): TriageResult {
  const text = `${ticket.category} ${ticket.severity} ${ticket.description}`.toLowerCase();
  const citedPolicies: TriageResult["citedPolicies"] = [];
  let type: WebhookAction["type"];
  let target: string;
  let reason: string;
  let recommendation: string;
  let amount: number | undefined;

  const addCitation = (hint: string) => {
    const match = permitted.find((policy) => `${policy.id} ${policy.title} ${policy.content}`.toLowerCase().includes(hint));
    if (match) citedPolicies.push({ id: match.id, title: match.title });
  };

  if (/\b(security|soc2|breach|unauthorized|incident|exposed)\b/.test(text)) {
    type = "escalate_soc2";
    target = "security-incident-response";
    reason = "Potential security or SOC 2 incident requires prompt escalation.";
    recommendation = "Escalate this ticket to the security incident response owner and preserve the incident timeline.";
    addCitation("soc2");
    addCitation("incident");
  } else if (/\b(billing|refund|charge|invoice|payment)\b/.test(text)) {
    const amountMatch = ticket.description.match(/\$\s*(\d+(?:\.\d{1,2})?)/);
    amount = amountMatch ? Number(amountMatch[1]) : undefined;
    const refundPolicy = permitted.find((policy) => /refund/i.test(`${policy.title} ${policy.content}`));
    addCitation("refund");
    if (role === "Support_Agent" || !refundPolicy) {
      type = "escalate_billing";
      target = "billing-manager-queue";
      reason = "A billing specialist must review this request; refund policy is not available at this clearance.";
      recommendation = "Route the billing request to a Billing Manager; do not promise or issue a refund at this clearance.";
    } else if (amount !== undefined && amount <= 100) {
      type = "issue_refund";
      target = "billing-refunds";
      reason = `Refund request is within the policy limit for this operator (${amount.toFixed(2)} USD).`;
      recommendation = "The requested refund is within the documented approval limit; queue it for explicit human approval.";
    } else {
      type = "escalate_billing";
      target = "billing-manager-queue";
      reason = amount === undefined ? "Refund amount is unclear and needs review." : "Refund exceeds the documented self-service approval limit.";
      recommendation = "Escalate the billing request for review before any refund is issued.";
    }
  } else {
    type = "update_account";
    target = "customer-operations";
    reason = "General support request requires an account follow-up.";
    recommendation = "Review the masked customer details and make the requested account follow-up.";
    addCitation("account");
    addCitation("support");
  }

  const action = webhookActionSchema.parse({ type, ticketId: ticket.ticket_id, reason, target, ...(amount !== undefined ? { amount } : {}) });
  return { recommendation, confidence: 0.82, citedPolicies, blockedPolicyIds, action };
}

async function openAiTriage(ticket: TicketRecord, role: Role, permitted: PolicyDocument[], blockedPolicyIds: string[]): Promise<TriageResult> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: `You are a cautious enterprise support triage assistant. Use only the supplied permitted policies and the masked ticket. Never infer or reveal withheld policy content. Cite only supplied policy IDs. Propose a reversible, human-approved action. Operator role: ${role}.`
        },
        { role: "user", content: JSON.stringify({ ticket, permittedPolicies: permitted }) }
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "opsbridge_triage",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              recommendation: { type: "string" },
              confidence: { type: "number" },
              citedPolicyIds: { type: "array", items: { type: "string" } },
              action: {
                type: "object",
                additionalProperties: false,
                properties: {
                  type: { type: "string", enum: ["issue_refund", "escalate_soc2", "escalate_billing", "update_account"] },
                  ticketId: { type: "string" },
                  reason: { type: "string" },
                  amount: { type: ["number", "null"] },
                  target: { type: "string" }
                },
                required: ["type", "ticketId", "reason", "amount", "target"]
              }
            },
            required: ["recommendation", "confidence", "citedPolicyIds", "action"]
          }
        }
      }
    })
  });
  if (!response.ok) throw new Error(`OpenAI triage failed (${response.status}): ${(await response.text()).slice(0, 500)}`);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI response did not contain structured triage output.");
  const result = JSON.parse(content) as {
    recommendation: string; confidence: number; citedPolicyIds: string[]; action: unknown;
  };
  const allowed = new Map(permitted.map((policy) => [policy.id, policy]));
  const citedPolicies = result.citedPolicyIds.filter((id) => allowed.has(id)).map((id) => {
    const policy = allowed.get(id)!;
    return { id: policy.id, title: policy.title };
  });
  const generatedAction = result.action as {
    type: string;
    ticketId: string;
    reason: string;
    amount?: number | null;
    target: string;
  };
  let action = webhookActionSchema.parse({
    ...generatedAction,
    ...(generatedAction.amount === null ? { amount: undefined } : {})
  });
  if (action.ticketId !== ticket.ticket_id) throw new Error("Triage action referenced a different ticket.");
  if (action.type === "issue_refund" && (role === "Support_Agent" || !permitted.some((policy) => /refund/i.test(`${policy.title} ${policy.content}`)))) {
    action = webhookActionSchema.parse({
      type: "escalate_billing",
      ticketId: ticket.ticket_id,
      reason: "Refund approval is outside the operator's policy clearance; route to a Billing Manager.",
      target: "billing-manager-queue"
    });
  }
  return {
    recommendation: z.string().parse(result.recommendation),
    confidence: z.number().min(0).max(1).parse(result.confidence),
    citedPolicies,
    blockedPolicyIds,
    action
  };
}

export async function triageTicket(ticket: TicketRecord, role: Role): Promise<{ result: TriageResult; actionId: string }> {
  const { permitted, blocked } = selectPolicies(role);
  const result = process.env.OPENAI_API_KEY
    ? await openAiTriage(ticket, role, permitted, blocked)
    : fallbackTriage(ticket, role, permitted, blocked);
  return { result, actionId: randomUUID() };
}

export function validateAction(value: unknown): WebhookAction {
  return webhookActionSchema.parse(value);
}
