# DealProof — pharmacy procurement

DealProof turns spoken pharmacy orders into reviewed catalog drafts, then tracks reservations, physical packing, packed-only invoices and delivery discrepancies through a SHA-256 hash chain. Retailers, packers and receivers explicitly confirm their work. The submission is the React/Express/MySQL application in procurement/.

## Quickstart

Run from this repository with Docker Desktop running. No .env or API keys are required.

```sh
docker compose up --build -d
docker compose ps
docker compose logs --tail=30 procurement
```

Open http://localhost:3000 (published on all interfaces via `PROCUREMENT_PORT`, default `3000`). Sign in as retailer@dealproof.demo, packer@dealproof.demo, receiver@dealproof.demo or admin@dealproof.demo. The shared demonstration password is `DealProof-demo-2026!`.

Read [the procurement guide](procurement/README.md) and [the rehearsal](procurement/docs/DEMO.md).

To erase this Compose project's demo records and reseed, run `docker compose down -v && docker compose up --build -d`.

## Limitations and language readiness

All prices, stock and monetary amounts are illustrative demo data. Live Wispr capture, real audio extraction and fluent-speaker verification remain untested. Optional provider calls require keys and approved access. The authored text harness contains 40 general fixtures, 176 language fixtures and 11 full-order sample checks. These counts describe authored text fixtures.

<!-- language-readiness:start -->
| Mode | Readiness | Fixtures | Authored |
| --- | --- | ---: | --- |
| English | Experimental | 16 | true |
| Hindi | Experimental | 16 | true |
| Hinglish | Experimental | 16 | true |
| Kanglish | Experimental | 16 | true |
| Kannada | Experimental | 16 | true |
| Manglish | Experimental | 16 | true |
| Malayalam | Experimental | 16 | true |
| Tamil | Experimental | 16 | true |
| Tanglish | Experimental | 16 | true |
| Telugu | Experimental | 16 | true |
| Tenglish | Experimental | 16 | true |
<!-- language-readiness:end -->

This table is generated from pack metadata using `node procurement/scripts/language-docs.js`. See [language details](procurement/docs/LANGUAGES.md) and [human verification](procurement/docs/LANGUAGE_VERIFICATION.md). Only a human may approve a language.

## Verification

```sh
scripts/preflight
```

The MySQL integration test requires a disposable database supplied through TEST_MYSQL_URL. A downloaded invoice anchors the history at invoice issuance. Retain it outside the database to compare against a later rewritten history. This is tamper-evident record-keeping inside the app, not legal proof or identity verification.

## Ledger and guided demonstration

Open an order's **Ledger** to inspect recorded quantities, illustrative amounts and attributed gaps. Supplier admins also have an organization summary scoped to their own wholesaler.

Compose enables DEMO_MODE by default. Role cards use normal sign-in and the guide loads source-labeled sample phrases for review. An admin can reset all local demo data after explicit confirmation. Set DEMO_MODE=false to hide those controls and disable reset. Use demo mode only with illustrative local records.

Future lifecycle work is listed as not implemented in [the Round 3 plan](docs/ROUND3_PLAN.md).

## Earlier prototype

The older FastAPI/vanilla JavaScript idea lives in backend/ and frontend/. Start it explicitly with `docker compose --profile legacy up -d dealproof` and open http://localhost:8000. It is independent of the procurement submission. Its optional Groq extraction uses GROQ_API_KEY and falls back to rules.

Legacy regression commands are `python3 -m pytest -q backend` and `node frontend/test_ui.cjs`.
