# Verified facts — keyless commercial workflow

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

Safari native UI on the disposable port 3020: retailer demo login, Kannada dashboard/navigation, notifications page clearing its unread badge, and typed Kannada extraction review were observed. Responsive Design Mode was explicitly set to 360 × 800; the mobile menu replaced the desktop sidebar and the review controls remained accessible. During the attempted 390 × 844 check the native window became unavailable, so that width is not yet verified. No live microphone speech, Wispr Flow dictation, Chrome run or actual synthesized voice output is claimed.

## Claims to avoid

No speech accuracy percentage, native-speaker sign-off, fully offline recognition, free-form translation, production readiness, medical advice, GST invoice compliance, identity verification, legal enforceability, proof of payment or tamper-proof database claim is established. Browser/desktop speech can depend on external services despite the absence of application API keys. Official hackathon rules and repository-publicity/submission requirements were not independently verified or acted upon.
