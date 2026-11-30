# Verified facts — keyless commercial workflow

For the newer voice/ledger patch, see [VOICE_LEDGER_FIX.md](VOICE_LEDGER_FIX.md). Its automated tests/build pass, but live voice retesting and fresh Docker/MySQL verification remain pending/blocked. Earlier completed Docker/MySQL evidence below belongs to the preceding implementation.

Evidence below was actually run on the local feature branch. Authored transcripts are not live speech recognition evidence. No language is marked Verified.

## Commands and results

- Baseline `npm --prefix procurement test`: 30 tests, 29 passed, zero failed, one optional MySQL test skipped.
- Expanded `npm --prefix procurement test`: 40 tests, 38 passed, zero failed, two optional MySQL tests skipped. Historical HTTP tests explicitly use `tests/historical/app.js`, which is excluded from runtime images; current API/security/workflow tests use the current app. The original Socket.IO regression was updated to submit the current reviewed payload.
- `TEST_MYSQL_URL=mysql://root:disposable-test-only@127.0.0.1:33320/historical_test TEST_COMMERCIAL_MYSQL_URL=mysql://root:disposable-test-only@127.0.0.1:33320/commercial_test node --test procurement/tests/mysql.test.js procurement/tests/commercial.test.js`: 11 passed, zero failures/skips, using separate empty schemas in a disposable MySQL container. Checks both historical reconciliation and current commercial stock locks, idempotency, partial acceptance and delivery.
- `npm --prefix procurement run voice:eval`: original 40 fixtures and 176 language fixtures, zero extraction errors. Each of the 11 packs has 16 authored fixtures; the five current product modes were also exercised through the current authenticated API. No reference audio or recorded recognition corpus was supplied.
- `npm --prefix procurement run build`: Vite production frontend compiled.
- `PROCUREMENT_PORT=3020 PUBLIC_URL=http://localhost:3020 docker compose --env-file /dev/null -p dealproof-master-cold up --build -d`: new network/empty volume created, MySQL healthy and procurement started. Port 3020 preserved the user's existing app on port 3000. No development volume was deleted.
- `curl -fsS http://localhost:3020/api/health`: `{"ok":true,"database":"mysql","keyless":true}`.
- `DEALPROOF_TEST_URL=http://localhost:3020 node procurement/scripts/keyless-e2e.js`: passed against actual disposable app/MySQL data. Authored Kannada sample requested 20 Dolo 650 strips; Hindi adjustment proposed 15; Kannada shortage message showed five unavailable; version 4 delivered; payable 45,000 paise; alternative order confirmed five; original stock 35 on-hand/zero reserved; stale acceptance rejected; both parties returned identical commercial data.
- `pdftotext -layout /tmp/dealproof-master-summary.pdf /tmp/dealproof-master-summary.txt`: English summary contained exact SKU, 15 strips × INR 30 = INR 450, zero illustrative tax and five unavailable strips excluded from payable.
- `git diff --check`: no whitespace errors.

Early failures were fixed: sandbox loopback access, distributor count parsing after a medicine strength, streamed PDF completion, obsolete Compose legacy-service configuration and missing shared localization in the image build. No failed check is represented as passing.

## Browser observations

Safari native UI on disposable port 3020: retailer demo login, Kannada dashboard/navigation, notifications clearing the unread badge, and typed Kannada extraction review were observed at **360 × 800**. After recovering an unavailable native window, **390 × 844** was explicitly observed for the Hindi distributor dashboard and delivered-order detail. The latest bundle showed the same 20 requested / 15 proposed / five unavailable / INR 450 commercial data, with the table inside a scroll wrapper and a compact mobile menu. A server restart invalidated the old signing token; the UI returned to sign-in and the next demo login succeeded.

Chrome native UI on disposable port 3021: current sign-in screen, Retailer demo login, persisted Kannada preference and typed Kannada extraction review passed. The review showed exact Dolo 650 mg SKU p1/DP00001, 20 strips, the sale pack and published availability. Neither browser check used live microphone speech or Wispr dictation. No actual synthesized voice output, measured speech accuracy or exhaustive phone interaction coverage is claimed. Minimum 44px control sizing is implemented in CSS; every target was not individually measured.

## Claims to avoid

No speech accuracy percentage, native-speaker sign-off, fully offline recognition, free-form translation, production readiness, medical advice, GST invoice compliance, identity verification, legal enforceability, proof of payment or tamper-proof database claim is established. Browser/desktop speech can depend on external services despite the absence of application API keys. Official hackathon rules and repository-publicity/submission requirements were not independently verified or acted upon.

## Clean-copy and final preflight evidence

- `git clone --no-hardlinks --single-branch --branch feature/keyless-procurement '/Users/joemonjoy/Desktop/dealproof 2' /tmp/dealproof-master-clean-copy` cloned committed code locally; no GitHub access or remote mutation occurred.
- An absolute `npm --prefix /tmp/dealproof-master-clean-copy/procurement ci --no-audit --no-fund` attempt failed with an npm prefix/lockfile usage error. Running `npm ci --no-audit --no-fund` **from the clone's procurement directory** succeeded (263 packages). Retained dependency versions and integrity strings were programmatically compared to main: zero changes. Existing dependency deprecation/install-script warnings were printed.
- `COMPOSE_PROJECT_NAME=dealproof-master-cold PROCUREMENT_PORT=3020 PUBLIC_URL=http://localhost:3020 PREFLIGHT_URL=http://localhost:3020 scripts/preflight`: all checks passed.
- From the fresh local clone, `COMPOSE_PROJECT_NAME=dealproof-master-clean-verify PROCUREMENT_PORT=3021 PUBLIC_URL=http://localhost:3021 PREFLIGHT_URL=http://localhost:3021 scripts/preflight`: all checks passed. The project volume name was unused before startup. Neither root nor procurement `.env` existed.
- `DEALPROOF_TEST_URL=http://localhost:3021 node procurement/scripts/keyless-e2e.js`: passed against the clean-copy app/MySQL. Requested 20 / confirmed 15 / shortage 5 / payable 45,000 paise / alternative confirmed five / delivered version 4 / original on-hand 35 and reserved zero. Both parties returned identical commercial data; stale acceptance returned 409.
- The final functional commit `24c10f2` was locally cloned to `/tmp/dealproof-master-final-copy`; `npm ci --no-audit --no-fund` succeeded from its procurement directory. Final preflight was run from that clone with the same disposable project/port 3021, **preserving its populated test volume**. All checks passed again, including non-destructive restart, 38 passed / zero failed / two optional MySQL skips, fixtures, build, environment coverage and heuristic tracked/history secret scanning. The separate real-MySQL run above had zero skips.
- Runtime environment-name inspection in the clean verification container returned `{"keyed_provider_environment_names":[]}`. `docker compose --env-file /dev/null config --format json` reported exactly procurement/procurement-db and the unmodified port mapping 3000 → 3000. A fresh host-port-3000 start was not attempted because the user's existing older app occupied it; isolated starts used 3020/3021.

The disposable standalone MySQL integration-test service was stopped after successful tests, retaining test data. Preview projects at 3020 and 3021 remain running. The newest functional image is at **http://localhost:3021**. The user's existing 3000 instance was not rebuilt or migrated by this task.
