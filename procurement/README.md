# DealProof — Speak. Verify. Fulfil.

A local B2B pharmacy procurement MVP with a React/Vite/Tailwind interface, Express API, MySQL transactions, JWT/bcrypt roles, Socket.IO updates, Zod validation, ZXing camera input, authenticated parcel QR codes and PDFKit invoices. The original Python application in the parent directory is preserved and runs independently.

## Start the hackathon demo with Docker

From the repository root, with Docker running:

```sh
docker compose up
```

Open [DealProof procurement](http://localhost:3000), which uses MySQL and automatically seeds the demo accounts below. The earlier prototype is available on port 8000 only after starting the legacy Compose profile. If a demo is already using either port, stop it or set `PROCUREMENT_PORT` or `LEGACY_PORT` to a free port. The first start may take a few minutes while Docker pulls images and initializes MySQL.

The demo starts with no API keys or environment setup. For Compose overrides, put a `.env` file in the repository root. `PROCUREMENT_PORT` and `PUBLIC_URL` control the local address and delivery QR links. `JWT_SECRET` can supply a persistent signing secret. By default, Compose generates a fresh signing secret at each app start. `SEED_DEMO` and `DEMO_PASSWORD` control initial demo accounts. `MYSQL_PASSWORD` and `DATABASE_URL` must agree if you change the bundled database credentials. `WISPR_API_KEY` enables the optional Wispr recording button. `AI_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `GEMINI_API_KEY`, and `GEMINI_MODEL` configure order extraction. The original demo accepts optional `GROQ_API_KEY` and `GROQ_MODEL`. The standalone Node equivalents are listed in [the example environment file](.env.example).

## Windows / Node installation

Install Node.js 24 or newer. In PowerShell from the repository root:

```powershell
cd procurement
npm ci
Copy-Item .env.example .env
# Edit .env: replace JWT_SECRET with a random secret of at least 32 characters.
npm run build
npm run dev
```

Open http://localhost:3000. The default `.env.example` uses a **local SQLite demonstration adapter**, with an illustrative catalog and accounts seeded when `SEED_DEMO=true`. No AI keys are needed. Without the build, the Express server uses Vite development middleware. `npm run dev` serves the built frontend when `dist/` exists; rebuild after frontend changes. Stop with Ctrl+C. Keep `.env` and database files private.

For the intended MySQL setup, install MySQL 8.4, create an empty database and a dedicated database user, then set:

```dotenv
DATABASE_URL=mysql://dealproof:YOUR_PASSWORD@localhost:3306/dealproof
```

URL-encode special password characters. Alternatively, start the included local database with Docker Desktop:

```powershell
$env:MYSQL_PASSWORD="choose-a-local-password"
$env:MYSQL_ROOT_PASSWORD="choose-a-different-root-password"
docker compose -f compose.yml up -d
# Set DATABASE_URL in .env to the matching application-user credentials.
npm run migrate
npm run seed
npm run build
npm run dev
```

`npm run migrate` is repeatable. `npm run seed` only inserts into a database without users; it never deletes existing records. Set `SEED_DEMO=false` outside a demonstration environment. There is no public signup or production account-management UI.

## Demo logins

Default password: `DealProof-demo-2026!` (override `DEMO_PASSWORD` **before first seeding**).

| Email | Role / organization |
| --- | --- |
| retailer@dealproof.demo | Retailer / Green Cross Pharmacy |
| admin@dealproof.demo | Administrator / MedTrust Distribution |
| packer@dealproof.demo | Packer / MedTrust Distribution |
| receiver@dealproof.demo | Receiver / Green Cross Pharmacy |
| retailer2@dealproof.demo | Retailer / Community Medicals |
| admin2@dealproof.demo | Administrator / CareLink Wholesale |
| admin3@dealproof.demo | Administrator / City Pharma Supply |
| packer2@dealproof.demo | Packer / CareLink Wholesale |
| packer3@dealproof.demo | Packer / City Pharma Supply |

The 25 catalog rows and stock levels are illustrative, not verified real medicine listings. The first six rows demonstrate actual variant distinctions; the remaining entries are explicitly labelled illustrative formulations.

## Wispr Flow and extraction

Open **New voice order → Dictate with Wispr Flow**. This focuses the transcript field so the installed Wispr Flow app can insert speech. Hold your push-to-talk shortcut, speak, then release. Defaults are **Fn** on Mac and **Ctrl + Windows** on Windows. Flow supports custom shortcuts and a mobile keyboard. This path needs no DealProof API key. See the [official Wispr desktop guide](https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation).

With approved developer access, set `WISPR_API_KEY` and restart DealProof. **Record with Wispr Flow** captures up to 44 seconds per clip and sends WAV audio through the authenticated server route to Wispr. DealProof keeps the API key on the server and does not store the audio. The browser needs microphone access on localhost or HTTPS. The API supports autodetection or English, Hindi and Kannada language selection. See the [Wispr API quickstart](https://api-docs.wisprflow.ai/quickstart) and [REST transcription docs](https://api-docs.wisprflow.ai/rest_api_transcribe).

Without the API key, supported browsers offer **Use browser microphone** through their own speech service. All modes populate the editable transcript. Review and extract it before confirming any order. The same controls are available for inventory counts, packing exceptions, and delivery notes. Choose a transcript mode before extraction or a warehouse or receipt preview. Available packs include English, Hindi, Hinglish, Kannada, Kanglish, Malayalam, Manglish, Tamil, Tanglish, Telugu and Tenglish. Each is **Experimental** with 16 authored text cases and no live dictation or fluent-speaker sign-off. See the [readiness table and capture settings](docs/LANGUAGES.md).

Choose `AI_PROVIDER=fallback` (default), `openai` or `gemini`; set that provider's key and optionally model in `.env`. Provider output is validated with Zod and must match independently extracted catalog evidence. Network failures, invalid responses and disagreements fall back with a visible warning. **Live provider calls have not been tested.** The intentionally strict evidence check means AI mode frequently falls back; it does not imply broad language understanding.

Review exact SKU, brand, strength, formulation, pack size, quantity, unit and delivery instructions. Unmatched or ambiguous products have null IDs before manual resolution. Fuzzy suggestions never auto-select. Strips/tablets/bottles/boxes/units are never implicitly converted. Only an explicit retailer confirmation endpoint can reserve stock.

## Spoken reorder and voice receipt

Say “pichli baar jaisa, par Dolo barah, Azithral hata do” in Hinglish to preview a reorder. Pick one of the eligible prior orders if asked. Inspect the change list and explicitly accept or keep proposed removals. Availability and confirmation still happen separately.

“Why we asked” explains when catalog names, phonetic keys, or shared product names require an exact-SKU choice. Administrators can inspect the computed pairs. These deterministic heuristics can overflag or miss a visually or phonetically similar brand.

An order's **Voice receipt** shows transaction events and the captured transcript. **Verify record** verifies the SHA-256 chain against the persisted head. Changes and deletions can be detected against that head. An actor who can rewrite both the database history and its head could construct a new chain. Capture source is reported from the selected input method. This is tamper-evident record-keeping inside the app, not legal proof or proof of identity.

## Verification

```powershell
npm test
npm run build
# Optional real-MySQL integration test, ONLY on a fresh disposable database:
$env:TEST_MYSQL_URL="mysql://root:password@localhost:3306/dealproof_test"
npm test
Remove-Item Env:TEST_MYSQL_URL
```

The MySQL integration test creates orders and consumes illustrative stock. Use a fresh empty database for each run. Without `TEST_MYSQL_URL`, that test is skipped and the SQLite domain/API suite runs. See [verification report](docs/VERIFICATION.md), [API](docs/API.md), [architecture](docs/ARCHITECTURE.md), [demo script](docs/DEMO.md), and [limitations](docs/LIMITATIONS.md).

Production deployment requires pharmaceutical, tax, licensing, privacy and invoicing compliance review. This prototype does not claim regulatory compliance.

## Round 2 submission

Scaler’s 29 November update gives the deadline as **30 November 2026 at 11:59 p.m. IST**. Round 2 requires a public repository built on the organizer’s Docker Compose template, a public YouTube walkthrough of the working core flow, and an idea deck covering the problem, solution, addressable market, dependencies, and go-to-market plan. Public deployment is optional. Scaler also asks participants to use Wispr Flow when dictating requirements, prompts and documentation. Check the team’s assigned brief and template in the [Scaler hackathon portal](https://hackos.scaler.com/wispr/) before submitting. This repository includes a working Compose file for the demo. The organizer’s template and assigned brief still need to be compared against the team’s dashboard.

### Speech and extraction checks

Run `npm --prefix procurement run voice:eval` from the root. The current run passed **40 general and 176 language authored text fixtures**, plus 11 full-order samples. These exercise the parser, strength clarification, packing and receipt proposals. No live audio was scored in that run, so it does not measure microphone or Wispr transcription accuracy.

To include live transcripts, dictate the numbered fixtures in [voice-cases.js](tests/voice-cases.js). Save the exact Wispr output as a JSON object keyed by the one-based fixture number, then run `npm --prefix procurement run voice:eval -- /path/to/transcripts.json`. The harness reports transcript wording differences and resulting extraction errors separately. Missing recordings are counted as untested.

## Read-only Ledger and guided demo mode

Each order has a **Ledger** view. Supplier admins have a navigation entry for their organization summary. Quantities keep their original SKU units. Amounts are illustrative. Gaps distinguish unavailable-at-order, finalized packing shortages and receipt discrepancies. Null evidence or unfinished stages are labeled. Cancelled history is retained, and recorded reservation counts are historical order-line values.

DEMO_MODE=true is the Compose default. Role cards sign in through /api/login, and the Hinglish guide loads sample phrases without confirming an action. DEMO_MODE=false hides guidance, sample controls and credentials. Administrator-only **Reset demo data** asks for confirmation, then deletes and reseeds every local demo organization atomically. It is intended only for the illustrative local database.

See [the deferred plan](../docs/ROUND3_PLAN.md), [rehearsal steps](docs/DEMO.md) and [executed checks](docs/SUBMISSION_FACTS.md).
