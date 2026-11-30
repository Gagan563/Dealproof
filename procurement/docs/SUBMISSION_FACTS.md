# Submission facts

## Verified commands

- Baseline and final procurement checks: `npm --prefix procurement test` — 24 passed, one optional MySQL integration test skipped. Includes INR 4,000 requested / 2,760 invoiced / 1,240 excluded and the 12 requested / eight packed and billed / six received chain.
- `npm --prefix procurement run voice:eval` — 40 general and 176 language authored text fixtures, zero extraction errors, no recorded audio. Eleven full-order sample checks also passed.
- `npm --prefix procurement run build` — production frontend compiled.
- `/tmp/dealproof-hardening-venv/bin/python -m pytest -q backend` — 72 passed with one dependency deprecation warning, after installing requirements-dev.txt in that temporary environment.
- `node frontend/test_ui.cjs` — earlier prototype UI regressions passed.
- Cold start: `PROCUREMENT_PORT=3012 PUBLIC_URL=http://localhost:3012 docker compose --env-file /dev/null -p dealproof-hardening-cold up --build -d`. Docker created a new volume, MySQL became healthy, procurement started. Default services contain procurement and procurement-db only.
- `PROCUREMENT_PORT=3012 PUBLIC_URL=http://localhost:3012 COMPOSE_PROJECT_NAME=dealproof-hardening-cold PREFLIGHT_URL=http://localhost:3012 scripts/preflight` checks environment coverage, heuristic secret scanning, default services, keyless startup, main HTML, tests, fixtures and build.
- Invoice tests extract PDF content and compare its full hash to the issuance event and parcel manifest. A rewritten internally consistent history has a different head from the issued document. Changing a stored event fails verification.

## Claims to avoid

No speech recognition accuracy, savings, market-size or dispute-reduction figures have been measured. Do not claim live Wispr validation, native-speaker approval, identity verification, legal proof, production regulatory readiness or tamper-proof storage. All stock, prices and monetary examples are illustrative.

## Dependencies and fallbacks

Wispr desktop dictation inserts text into the focused transcript field. Wispr API recording needs approved developer access and a server key. Without a key the app reports key not set. Browser microphone depends on browser speech services and permissions. Pasted transcripts provide another entry point. Optional LLM extraction is cross-checked against catalog rules and falls back on disagreement or errors. Live external provider calls remain untested.

## Phone-width checks still required

Exact viewport automation was unavailable. In browser responsive tools, set 360 × 800 and 390 × 844. For each width sign in as retailer, packer and receiver. Check the order draft, quantity edits, packing checklist, camera preview, receipt checklist and invoice table. Confirm the page has no horizontal scroll, tables scroll within their wrappers, microphone and confirmation controls are at least 44px tall, and camera start/stop remains reachable. Camera hardware remains unverified.

## Human completion

Rehearse live Wispr speech and record actual outputs. Have fluent speakers complete LANGUAGE_VERIFICATION.md. Ask another person to run a clean clone. Produce the video and deck, compare the assigned organizer template and brief, then submit.

Repository inspection counted 9,396 tracked JavaScript, JSX and Python source lines including tests. This is a source count, not an authorship certification. No tracked build output, database files, logs or node_modules were found.

## Additional run evidence

The optional MySQL test passed separately, one test with no skips, on the disposable cold-start database. The test file was copied into /app/tests in that container. Command run:

```sh
docker exec -e TEST_MYSQL_URL=mysql://dealproof:dealproof-local@procurement-db:3306/dealproof dealproof-hardening-cold-procurement-1 node --test tests/mysql.test.js
```

The app had already seeded this database. The integration test called seed again successfully, exercised migration twice, concurrent reservations, idempotency, packing, invoices and dispatch. That disposable database now contains test orders.

Final preflight output:

```text
PASS Compose file
PASS environment variable coverage
PASS README quickstart
PASS obvious secret patterns in tracked files and history (heuristic)
PASS keyless default services
PASS app startup without .env (Compose defaults)
PASS running app main screen http://localhost:3012
PASS tests
PASS authored text fixtures
PASS frontend build
```

The secret scan checks obvious key patterns. A manual credential review remains necessary. Exact phone widths and physical camera operation have no recorded run. No language readiness flags were upgraded.

## Read-only Ledger

The order Ledger reports requested, current reserved, packed, billed and received quantities in the original SKU unit and illustrative amounts. Original reservation events attribute unavailable-at-order and finalized packing shortages. Pending stages and unavailable historical evidence remain explicit. Receipt discrepancies include missing and damaged units, with excess received listed separately. Admins see only their wholesaler's orders and per-SKU organization totals. Ledger reads add no events or stock changes.

Verified with `npm --prefix procurement test` (25 passed, one optional MySQL skip), `npm --prefix procurement run voice:eval` (216 fixtures and eleven samples passed), and `npm --prefix procurement run build`.

## Guided demo mode

DEMO_MODE is ON by default in Compose. The UI provides an illustrative-data banner, normal-authentication role cards, a collapsed Hinglish guide and source-labeled sample loading. Reset requires an authenticated administrator and confirmed=true. Reset deletes all local demo organizations' records and reseeds them in one transaction. Mode OFF hides guided controls and credentials, and the authenticated reset endpoint returns 404.

The ON/OFF API tests cover unauthorized and non-admin reset, missing confirmation, repeatable reseeding and normal sign-in. Sample loading does not bypass order confirmation. New source metadata is sample-phrase. This label is supplied by the client and does not authenticate a speaker.
