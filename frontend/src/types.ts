export type Role = "Support_Agent" | "Billing_Manager" | "Admin";

export type Ticket = {
  ticketId: string;
  raw: Record<string, string>;
  normalized: {
    ticket_id: string;
    created_at: string | null;
    customer: string;
    email: string;
    phone: string;
    card_last4: string;
    category: string;
    severity: string;
    description: string;
  };
  warnings: string[];
  ingestionStatus: "NORMALIZED" | "NEEDS_REVIEW";
  ingestedAt: string;
};

export type Health = {
  status: string;
  database: string;
  totalTicketsIngested: number;
  malformedRowsCaught: number;
  duplicateRowsSkipped: number;
  piiFieldsMasked: number;
  uptimeSeconds: number;
  auditEvents: number;
  openAiConfigured: boolean;
};

export type Triage = {
  actionId: string;
  recommendation: string;
  confidence: number;
  citedPolicies: Array<{ id: string; title: string }>;
  blockedPolicyIds: string[];
  action: {
    type: string;
    ticketId: string;
    reason: string;
    amount?: number;
    target: string;
  };
};

export type AuditLog = {
  id: number;
  eventType: string;
  ticketId: string;
  role: Role;
  timestamp: string;
  status: string;
  payload: Record<string, unknown>;
};
