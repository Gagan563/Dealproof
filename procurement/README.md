# DealProof — Speak. Verify. Fulfil.

A local B2B pharmacy procurement MVP with a React/Vite/Tailwind interface, Express API, MySQL transactions, JWT/bcrypt roles, Socket.IO updates, Zod validation, ZXing camera input, authenticated parcel QR codes and PDFKit invoices. The original Python application in the parent directory is preserved and runs independently.

## Windows / local installation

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

Use the installed Wispr Flow application to dictate into an editable transcript, packing exception, inventory count or delivery note field. Manual input works everywhere. There is no invented Wispr API, recording pipeline or automatic submission. The fallback supports demonstrated English number words and a limited Hindi/Kannada transliteration vocabulary; broader mixed-language speech remains uncertain and requires manual clarification. The original order transcript is stored unchanged.

Choose `AI_PROVIDER=fallback` (default), `openai` or `gemini`; set that provider's key and optionally model in `.env`. Provider output is validated with Zod and must match independently extracted catalog evidence. Network failures, invalid responses and disagreements fall back with a visible warning. **Live provider calls have not been tested.** The intentionally strict evidence check means AI mode frequently falls back; it does not imply broad language understanding.

Review exact SKU, brand, strength, formulation, pack size, quantity, unit and delivery instructions. Unmatched or ambiguous products have null IDs before manual resolution. Fuzzy suggestions never auto-select. Strips/tablets/bottles/boxes/units are never implicitly converted. Only an explicit retailer confirmation endpoint can reserve stock.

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
