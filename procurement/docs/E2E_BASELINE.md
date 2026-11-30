# complete-e2e baseline and tier boundary

## Scope and architecture

The submission runs from procurement/. React/Vite renders the English UI. Express validates API inputs with Zod and authenticates JWTs against persisted users. MySQL is the deployment database, with a SQLite adapter for isolated tests. Socket.IO joins organization rooms. Catalog-only deterministic extraction supports eleven language packs and optional provider cross-checks. No live audio is bundled.

The branch started with uncommitted hardening changes from the preceding task. Those changes are part of the tested working-tree baseline. This note records the working tree, rather than asserting that the previous branch's HEAD alone passed these checks.

## Current lifecycle

- Editable draft and clarification exist in the browser before order creation.
- Retailer confirmation creates an order and FEFO reservations in one transaction. Repeated confirmation replays the idempotency key after checking the request hash.
- The stored order starts reserved. Physical barcode/batch confirmation moves it through packing to packed. Reserved or packing orders can be cancelled or expire, releasing reservations.
- Administrator invoice issuance requires finalized packing and uses packed quantities. Dispatch reconciles invoice lines, consumes stock and creates the parcel.
- The receiver confirms the dispatched checklist. Exact receipt produces delivered. Exceptions produce disputed with a preserved snapshot.
- Outstanding quantities are calculated from requested minus reserved or packed. Exact-SKU recovery currently creates a separate order.
- Disputes have evidence but no resolution or credit-note lifecycle.

The schema currently has UNIQUE(order_id) on both invoices and parcels. Detail, dispatch, receipt and the UI each expect a single invoice and parcel. Supplementary fulfillment needs parcel-scoped items, reservations, receipts, invoice linkage and aggregate fulfillment accounting. Removing those unique constraints alone would leave current callers inconsistent.

## Recorded chain events

transcript_captured, draft_extracted, correction_applied, clarification_answered, confirmed, reserved, exception, packed, packing_finalized, invoiced, dispatched, received, dispute, cancelled and expired.

Events append while the business transaction holds the order lock. Each event stores its previous hash. Verify record recomputes the chain against its persisted head. Issued invoices retain their issuance head separately. Manifests retain the pre-dispatch head. SHA-256 hash chain: tamper-evident record-keeping inside the app.

## Baseline commands

1. `npm --prefix procurement test` initially produced 23 passed, one failed and one optional MySQL skip. The failed PDF assertion used newline matching on compressed binary streams. A trailing CR checksum byte could be stripped by that expression.
2. Corrected the test extractor to read the declared PDF stream byte length.
3. Reran `npm --prefix procurement test`: 24 passed, zero failed, one optional MySQL skip. This includes both original seeded demos and their numeric assertions.
4. `npm --prefix procurement run voice:eval`: 40 general plus 176 language authored fixtures passed, as did eleven full-order samples. Recorded transcripts supplied: zero.
5. `npm --prefix procurement run build`: passed.
6. `PROCUREMENT_PORT=3014 PUBLIC_URL=http://localhost:3014 docker compose --env-file /dev/null -p dealproof-e2e-baseline up --build -d`: created a new empty volume, waited for MySQL health, started procurement. The explicit port override avoids the existing demonstration services.

## Current completion boundary

Tier 0 is the completed scope of this pass. Tier 1 remains unimplemented. Backorders, supplementary parcels, dispute resolutions and credit notes have no new endpoints, UI or migrations. Tiers 2 and 3 and optional goods-inward remain unimplemented. No extra product feature was chosen. No language verification flags changed. There are no partially enabled lifecycle features.

The next tier must preserve issued documents, scope each parcel independently, prevent duplicate fulfillment under concurrent confirmation, and append all proposal, approval, resolution and document events transactionally. It needs end-to-end English/Hinglish fixtures, permissions tests and both database adapters before a tier commit.

## Human checks still pending

Live Wispr rehearsal, fluent-speaker sign-off, 360px and 390px viewport and camera hardware checks, a clean-clone run by another person, video, deck and submission. All current language packs remain Experimental with sixteen authored fixtures each. No external submission or repository remote action was performed.

Additional executed checks:

- Copied tests/mysql.test.js into /app/tests of the disposable container, then ran `docker exec -e TEST_MYSQL_URL=mysql://dealproof:dealproof-local@procurement-db:3306/dealproof dealproof-e2e-baseline-procurement-1 node --test tests/mysql.test.js`: one passed, no skips. This database now contains test orders.
- `curl -fsS http://localhost:3014/api/health`: returned ok=true and database=mysql.
- Repeated `node --test --test-name-pattern=HTTP auth procurement/tests/workflow.test.js` twenty times through a Python subprocess loop: 20/20 passed.
- `git diff --check`: passed.
