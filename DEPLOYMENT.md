# Customer IT handoff and troubleshooting

## Deployment shape

OpsBridge runs as a frontend static site served by Nginx, an Express API container, and an embedded SQLite database persisted in a Docker volume. Ticket CSV and policy JSON files are mounted read-only into the API container. No external database service is required.

## Environment variables

| Variable | Required | Default / behavior |
|---|---:|---|
| `PORT` | No | API port `3001` |
| `DATABASE_PATH` | No | `./data/opsbridge.sqlite`; use persistent storage in deployments |
| `TICKETS_CSV_PATH` | No | `../sample_data/messy_tickets.csv` |
| `POLICY_DOCS_PATH` | No | `../sample_data/policy_docs.json` |
| `CORS_ORIGIN` | No | Local development permits any origin; set customer-approved origins |
| `OPENAI_API_KEY` | No | Unset uses local deterministic triage |
| `OPENAI_MODEL` | No | `gpt-4o-mini` |
| `WEBHOOK_URL` | No | Unset records approval as simulated, without external side effects |

Store secrets in the customer's approved secret manager or deployment platform. Do not bake API keys into container images or commit them to source control. For customer deployment, set `CORS_ORIGIN` explicitly to the trusted console origin.

## Customer VPC / on-premises checklist

- [ ] Confirm an approved Linux container runtime, outbound egress policy, internal registry, and image scanning process.
- [ ] Assign persistent storage to `/app/data`; back up `opsbridge.sqlite` and test restore procedures.
- [ ] Mount the approved ticket CSV and policy bundle at the configured paths; provide read-only access to the API container.
- [ ] Review sample data replacement, PII redaction patterns, retention requirements, and data residency with the customer's privacy/security owner.
- [ ] If enabling OpenAI, confirm the customer's model provider, data handling approval, network egress, model name, and secret-manager injection.
- [ ] If enabling action delivery, validate the webhook's authentication, TLS trust, network route, timeout/retry behavior, and idempotency contract. The demo sends one HTTP POST and does not retry failed delivery.
- [ ] Deploy behind customer SSO/API authentication and enforce real server-side identity-to-role mapping. The demo role selector is for demonstration and is not an identity boundary.
- [ ] Restrict API access, set allowed `CORS_ORIGIN`, terminate TLS at the approved ingress, and monitor container health/logs.
- [ ] Configure SQLite backup/restore and audit-log retention; SQLite is appropriate for this single-instance demo, not concurrent multi-replica production writes.
- [ ] Validate least-privilege policy mappings and action approval responsibilities with the customer's process owner before go-live.
- [ ] Run a representative, approved data sample through ingestion and verify normalization, duplicate handling, PII masking, and `NEEDS_REVIEW` warnings.

## Start with Docker Compose

1. Copy `.env.example` to `.env` and populate only approved configuration. Keep `.env` outside version control.
2. Set `WEBHOOK_URL` only after the receiving team approves and secures the endpoint. Leave it empty to run approval flows in simulation mode.
3. Run `docker compose up --build` and check `http://localhost:3001/api/health`.
4. Open `http://localhost:8080`; confirm the health banner and ticket count.
5. Test each operator role against a security and billing ticket. Ensure restricted documents are withheld and their contents are absent from recommendation context.
6. Approve a test action and verify the actor role, payload, timestamp, and outcome in the audit trail.

## Troubleshooting

### API exits on startup: ticket CSV not found

Check `TICKETS_CSV_PATH` and ensure the file is mounted/readable. Compose mounts `./sample_data` read-only at `/sample_data`; its API path is `/sample_data/messy_tickets.csv`. The API fails visibly rather than starting with empty data.

### CSV parse or row warnings

The sample intentionally includes missing and invalid timestamps, so affected tickets show `NEEDS_REVIEW`. Rows without a ticket ID are skipped and counted as malformed. Re-run ingestion after correcting an approved input file. Duplicate ticket IDs are skipped within each ingestion pass; the first occurrence in the file is retained.

### PII values appear in triage or policy output

Triage uses normalized masked records only. Verify the input uses the expected columns (`email`, `phone`, `card_last4`) and ensure descriptions identify card data with a `card`/`credit card` context and a number. Extend the ingestion redaction rules for customer-specific formats before using different production data. Raw payload is deliberately retained for this demonstration, so restrict database and console access accordingly.

### Policy missing or RBAC warning appears

Confirm `POLICY_DOCS_PATH` points to valid JSON and every document has an `id`, `title`, `clearance`, and `content`. Clearance must be `Support_Agent`, `Billing_Manager`, or `Admin`. A warning that names blocked IDs is expected for lower-clearance roles; the content is filtered before triage and should not be exposed. Do not remove the filter to silence a warning.

### OpenAI request fails

Unset `OPENAI_API_KEY` to use the deterministic local engine, or verify the key, model name, customer-approved egress, and provider availability. The API returns a visible triage error on OpenAI failure rather than silently switching engines.

### Action is simulated

This is expected when `WEBHOOK_URL` is unset. The approval is still audited but no external action is performed. Configure and test a secured customer webhook if delivery is required.

### Webhook delivery fails

Check API egress, DNS/TLS trust, endpoint availability, response status, and request schema. Failed delivery is recorded with a failure outcome and is not retried automatically. Validate idempotency and operator re-approval procedures with the receiving system before any manual retry.

### Frontend reports that the API is unreachable

For local development, start the backend on port `3001`. For Compose, check backend health and that both containers share the Compose network; Nginx proxies `/api/` to `backend:3001`. Review `docker compose logs backend frontend`.

### SQLite is locked or storage is unavailable

Verify `/app/data` is writable and backed by persistent storage. SQLite WAL supports this single API process; do not scale the API to multiple writer replicas. For higher concurrency, move to a managed relational database and define migration, backup, and retention plans.
