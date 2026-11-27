# Enterprise OpsBridge

Enterprise OpsBridge is a runnable Forward Deployed Engineer (FDE) portfolio application for turning messy support tickets into privacy-safe, policy-grounded, human-approved operational actions. It demonstrates the practical integration work an FDE delivers: data cleanup, PII controls, least-privilege policy retrieval, operator workflows, auditability, and deployment handoff.

## Architecture

```mermaid
flowchart LR
  CSV[Messy ticket CSV] -->|ingest, deduplicate, normalize, redact| API[Express + TypeScript API]
  SOP[Clearance-tagged SOPs] -->|role filter before context construction| RBAC[RBAC triage engine]
  API --> DB[(SQLite)]
  API --> RBAC
  RBAC -->|masked ticket + permitted policies| AI{OpenAI configured?}
  AI -->|yes: structured JSON| Result[Triage recommendation]
  AI -->|no: deterministic rules| Result
  Result --> UI[React operator console]
  UI -->|explicit approval| API
  API -->|configured webhook or safe simulation| Webhook[Customer action endpoint]
  API --> Audit[(SQLite audit trail)]
  UI -->|health, tickets, audit| API
```

## FDE problem statement

Enterprise support data is inconsistent, sensitive, and governed by role-specific operating procedures. An FDE working with a customer must connect the source data and policy constraints to the real operator workflow, validate that sensitive data is minimized, and leave the customer with an observable and supportable system. OpsBridge provides a small, end-to-end example:

- Ingests deliberately inconsistent ticket rows and keeps raw input alongside its normalized record for controlled review.
- Deduplicates by ticket ID, normalizes supported date formats, flags missing or invalid timestamps, and masks PII before triage.
- Filters internal policies to the selected operator's clearance **before** sending any context to the AI or fallback engine.
- Proposes a structured webhook action but does not execute it until an operator approves.
- Records triage and action outcomes with timestamp, role, and payload in a local SQLite audit trail.

Sample names, addresses, phone numbers, and payment fragments are synthetic reserved/example data.

## RBAC matrix

| Operator | Support SOPs | Billing SOPs | Admin/SOC 2 SOPs |
|---|---:|---:|---:|
| `Support_Agent` | Yes | No | No |
| `Billing_Manager` | Yes | Yes | No |
| `Admin` | Yes | Yes | Yes |

Documents above the selected clearance are excluded from the recommendation context. The API returns withheld document IDs only, so the console can display the RBAC warning without exposing restricted policy text.

## Requirements

- Node.js 20+ and npm (Node 22 recommended)
- Docker Desktop only if using Docker Compose

## Local setup

Run these commands from the repository root in separate terminals:

```sh
cd backend
npm install
npm run dev
```

The backend listens on `http://localhost:3001`, creates its SQLite database at `backend/data/opsbridge.sqlite`, and ingests `sample_data/messy_tickets.csv` at startup.

```sh
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests to the local backend. The app works without an API key using the deterministic rules engine. To enable OpenAI triage, copy `.env.example` to `backend/.env` and add `OPENAI_API_KEY`; optional `OPENAI_MODEL` selects the model. Never commit credentials. If an OpenAI request fails, triage reports an error rather than silently presenting a fallback recommendation.

## Docker Compose

From the repository root:

```sh
docker compose up --build
```

Open `http://localhost:8080`; API health is also available on port `3001`. The Compose stack mounts sample files read-only and stores SQLite in the named `opsbridge-data` volume. Set optional `OPENAI_API_KEY` and `WEBHOOK_URL` in the environment or a local, untracked `.env`. Without `WEBHOOK_URL`, an approved action is recorded as **simulated** and no external side effect occurs.

## API

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Database, ingestion, PII masking, uptime, and configuration diagnostics |
| `GET` | `/api/tickets` | Raw review payload and normalized masked records |
| `POST` | `/api/ingest` | Reprocess the sample CSV |
| `POST` | `/api/triage` | Body: `{ "ticketId": "TCK-1001", "role": "Billing_Manager" }` |
| `POST` | `/api/actions/approve` | Body: `{ "actionId": "<uuid>", "role": "Billing_Manager", "approved": true }` |
| `GET` | `/api/audit-logs` | Chronological triage and action history |

An action approval is single-use. The configured webhook receives the proposed action and the approving role; its outcome is written to the audit trail. This demo's role field represents a selected operator and is **not** an authentication system. Put the API behind customer authentication/authorization before production use.

## Validation

```sh
cd backend && npm run build
cd frontend && npm run build
```

Browse the console, switch roles, inspect withheld-policy warnings, triage a ticket, and explicitly approve an action to see the audit trail update.
