# 🏆 India Runs on Voice — Hackathon Submission

**Track:** Small Business  
**Team:** DealProof  
**Demo Video:** *(YouTube link — to be added)*  
**Live Link:** *(optional — to be added)*

> **DealProof — Speak. Verify. Fulfil.** A Kannada-speaking pharmacy retailer orders medicines from a Hindi-speaking distributor. Each sees their own language. One authoritative English ledger records exact SKUs, quantities and amounts. No API keys required.

### Quick start
```sh
docker compose up --build -d
# Open http://localhost:3000
```

> **Note for judges:** The active app is in `procurement/`. The root `backend/`, `frontend/` and root `Dockerfile` are archived from an earlier Python prototype and are NOT launched by `docker-compose.yml`.

---

# 🏆 India Runs on Voice — Hackathon Submission

**Track:** Small Business
**Team:** DealProof
**Demo Video:** *(YouTube link — to be added)*
**Live Link:** *(optional — to be added)*

> **DealProof — Speak. Verify. Fulfil.** A Kannada-speaking pharmacy retailer orders medicines from a Hindi-speaking distributor. Each sees their own language. One authoritative English ledger records exact SKUs, quantities and amounts. No API keys required.

### Quick start
```sh
docker compose up --build -d
# Open http://localhost:3000
```

> **Note for judges:** The active app is in `procurement/`. The root `backend/`, `frontend/` and root `Dockerfile` are archived from an earlier Python prototype and are NOT launched by `docker-compose.yml`.

---

# DealProof — Speak. Verify. Fulfil.

B2B pharmacy procurement using React, Node/Express, MySQL and deterministic language packs. Speak or type a supported procurement request, review exact medicines, and trade across language barriers through structured localized messages. One authoritative English commercial ledger records agreed quantities and integer-paise amounts.

## Run the local demo

```sh
docker compose up --build -d
docker compose ps
docker compose logs procurement
```

Open **http://localhost:3000**. No `.env`, external application API keys, inference services or model downloads are required. The default Compose services are procurement and MySQL. Initial catalog, prices, stock and accounts are illustrative. Migrations are additive; seeding skips populated databases. Never delete an existing volume to upgrade.

For foreground startup, use `docker compose up --build`. If port 3000 is already occupied, preserve that instance and use `PROCUREMENT_PORT=3020 docker compose -p dealproof-review up --build -d` for a separate review environment.

Demo access is collapsible on the sign-in screen and shown only when `DEMO_MODE=true`:

| Role | Email | Default demo password |
| --- | --- | --- |
| Retailer | retailer@dealproof.demo | DealProof-demo-2026! |
| Distributor | admin@dealproof.demo | DealProof-demo-2026! |

The distributor email retains its historical spelling; its current user-facing role is Distributor, with organization-scoped permissions and no administrator/reset endpoint. Existing packer/admin accounts map to Distributor; receiver accounts map to Retailer without rewriting historical actor records. `admin2@dealproof.demo` is the second illustrative distributor.

First sign-in asks for English, हिन्दी, Hinglish, ಕನ್ನಡ or Kanglish. The header changes the saved interface preference; each transcript has a separate language selector. Experimental templates require fluent-speaker review. Other packs remain in the authored fixture harness, outside the current five-mode product UI.

## Workflow

Retailer review/submission → Awaiting Distributor Confirmation → distributor proposal and reservation → Awaiting Retailer Acceptance when terms change → Confirmed → Dispatched → Delivered.

An exact initial confirmation can complete the retailer's reviewed original agreement. Every subsequent proposal requires acceptance of its exact version. Dispatch consumes reserved stock once. Rejection/cancellation releases reservations. Requested quantities remain unchanged; unavailable quantities are excluded from payable amounts. Payable does not mean paid.

Unavailable Items links exact-SKU shortages to separately reviewed alternative orders and distinguishes pending from accepted coverage. Notifications have persistent per-user read state. Both roles can open the English ledger and download an English confirmed order summary. This is not a GST tax invoice or proof of payment.

Wispr Flow desktop inserts text through the user's configured shortcut. Browser SpeechRecognition is a secondary input; browser SpeechSynthesis provides explicit read-back when an appropriate voice is available. Neither is claimed to be offline. No developer API is invoked. Typed input and clearly labelled authored samples work without speech services.

## Local Node development

Node 24+ is required. From `procurement/`, run `npm ci`, copy `.env.example` to `.env`, supply a local JWT signing secret and configure `DATABASE_URL`, then run `npm run build` and `npm run dev`. SQLite is an optional local testing adapter; MySQL is the intended Compose database. Use `DEMO_MODE=false` and `SEED_DEMO=false` outside demonstrations. Production account provisioning, TLS and independently retained audits remain deployment responsibilities.

## Checks and handoff

```sh
npm --prefix procurement test
npm --prefix procurement run voice:eval
npm --prefix procurement run build
COMPOSE_PROJECT_NAME=dealproof-review PROCUREMENT_PORT=3020 PREFLIGHT_URL=http://localhost:3020 scripts/preflight
```

Use a disposable empty MySQL schema for `TEST_MYSQL_URL` (historical reconciliation test) and a different empty schema for `TEST_COMMERCIAL_MYSQL_URL` (current commercial workflow). Never point these tests at application records.

See [implementation status](procurement/docs/IMPLEMENTATION_STATUS.md), [verified facts](procurement/docs/SUBMISSION_FACTS.md), [architecture](procurement/docs/ARCHITECTURE.md) and [three-minute demo](procurement/docs/DEMO.md). Historical packing/receipt tests are retained as regression coverage, with their HTTP fixture under `tests/historical/`; those routes and developer transcription code are excluded from the runtime image. The earlier Python prototype is archived source and is not launched by Compose.

No deployment, submission, push or repository-visibility change is performed by these checks.
