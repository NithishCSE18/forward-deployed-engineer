import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { db } from "./db.js";

const csvPath = process.env.TICKETS_CSV_PATH ?? path.resolve("../sample_data/messy_tickets.csv");
const expectedColumns = ["ticket_id", "created_at", "customer", "email", "phone", "card_last4", "category", "severity", "description"];

export type TicketRecord = {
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

export type IngestionSummary = {
  ingested: number;
  duplicates: number;
  malformedRows: number;
  piiFieldsMasked: number;
};

let lastSummary: IngestionSummary = { ingested: 0, duplicates: 0, malformedRows: 0, piiFieldsMasked: 0 };

function normalizeTimestamp(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /^invalid_date$/i.test(trimmed)) return null;

  const date = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)
      ? (() => {
          const [month, day, year] = trimmed.split("/").map(Number);
          return new Date(Date.UTC(year, month - 1, day));
        })()
      : new Date(trimmed);

  if (Number.isNaN(date.getTime())) return null;
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) {
    const [month, day, year] = trimmed.split("/").map(Number);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && date.toISOString().slice(0, 10) !== trimmed) return null;
  return date.toISOString();
}

function maskPii(record: Record<string, string>): { masked: Record<string, string>; count: number } {
  let count = 0;
  const masked: Record<string, string> = {};

  for (const [key, original] of Object.entries(record)) {
    let value = original;
    if (key === "email" && value.trim()) {
      value = "[REDACTED_EMAIL]";
      count += 1;
    } else {
      value = value.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, () => {
        count += 1;
        return "[REDACTED_EMAIL]";
      });
    }

    if (key === "phone" && value.trim()) {
      value = "[REDACTED_PHONE]";
      count += 1;
    } else {
      value = value.replace(/(?<!\w)(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]\d{4}(?!\w)/g, () => {
        count += 1;
        return "[REDACTED_PHONE]";
      });
    }

    if (key === "card_last4" && value.trim()) {
      value = "[REDACTED_CARD]";
      count += 1;
    } else {
      value = value.replace(/(?:card|cc|credit(?:\s+card)?)(?:\s+(?:ending|last(?:\s*4)?))?\s*[:#-]?\s*\d{4,16}\b/gi, () => {
        count += 1;
        return "[REDACTED_CARD]";
      });
    }
    masked[key] = value;
  }

  return { masked, count };
}

export function ingestTickets(): IngestionSummary {
  if (!fs.existsSync(csvPath)) throw new Error(`Ticket CSV not found: ${csvPath}`);
  const source = fs.readFileSync(csvPath, "utf8");
  let records: Record<string, string>[];
  let malformedRows = 0;
  try {
    records = parse(source, {
      bom: true,
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true
    }) as Record<string, string>[];
  } catch (error) {
    throw new Error(`Unable to parse ticket CSV: ${error instanceof Error ? error.message : String(error)}`);
  }

  const insert = db.prepare(`
    INSERT INTO tickets (ticket_id, raw_payload, normalized_payload, warnings, ingestion_status, ingested_at)
    VALUES (@ticket_id, @raw_payload, @normalized_payload, @warnings, @ingestion_status, @ingested_at)
    ON CONFLICT(ticket_id) DO UPDATE SET
      raw_payload = excluded.raw_payload,
      normalized_payload = excluded.normalized_payload,
      warnings = excluded.warnings,
      ingestion_status = excluded.ingestion_status,
      ingested_at = excluded.ingested_at
  `);
  const seen = new Set<string>();
  let duplicates = 0;
  let piiFieldsMasked = 0;
  let ingested = 0;
  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    for (const row of records) {
      const ticketId = (row.ticket_id ?? "").trim();
      if (!ticketId) {
        malformedRows += 1;
        continue;
      }
      if (seen.has(ticketId)) {
        duplicates += 1;
        continue;
      }
      seen.add(ticketId);

      const missingColumns = expectedColumns.filter((column) => !(column in row));
      const timestamp = normalizeTimestamp(row.created_at ?? "");
      if (missingColumns.length || !timestamp) malformedRows += 1;
      const warnings = [...missingColumns.map((column) => `Missing column: ${column}`)];
      if (!timestamp) warnings.push("Timestamp could not be parsed; review required.");

      const rawPayload: Record<string, string> = {};
      for (const column of expectedColumns) rawPayload[column] = row[column] ?? "";
      const { masked, count } = maskPii(rawPayload);
      piiFieldsMasked += count;
      const normalized: TicketRecord = {
        ticket_id: ticketId,
        created_at: timestamp,
        customer: masked.customer ?? "",
        email: masked.email ?? "",
        phone: masked.phone ?? "",
        card_last4: masked.card_last4 ?? "",
        category: (masked.category ?? "general").toLowerCase(),
        severity: (masked.severity ?? "medium").toLowerCase(),
        description: masked.description ?? ""
      };

      insert.run({
        ticket_id: ticketId,
        raw_payload: JSON.stringify(rawPayload),
        normalized_payload: JSON.stringify(normalized),
        warnings: JSON.stringify(warnings),
        ingestion_status: warnings.length ? "NEEDS_REVIEW" : "NORMALIZED",
        ingested_at: now
      });
      ingested += 1;
    }
  });
  transaction();

  lastSummary = { ingested, duplicates, malformedRows, piiFieldsMasked };
  return lastSummary;
}

export function getIngestionSummary(): IngestionSummary {
  return lastSummary;
}
