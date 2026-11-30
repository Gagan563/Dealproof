# Voice-input and distributor-ledger review candidate

Continued from `a48158a` on `feature/keyless-procurement`. Functional commits: `3a747fc` (native input and microphone lifecycle) and `1820921` (ledger presentation). Main remains `9900337`; no push, merge, API keys, migrations or destructive database operations were performed.

## Voice diagnosis: established versus pending

The user reported Safari/macOS Wispr dictation working fully in Apple Notes but inserting only the first word in the prior DealProof build. Safari showed microphone indicators and Listening but no transcript or error.

A matching application input failure was reproduced with React DOM: the former controlled textarea with only `onChange` can reset a programmatic native insertion to its last React state on rerender. The regression reproduces `First` surviving while the rest of two inserted sentences disappears. This establishes a compatibility failure in the input bridge, not proof of Wispr's precise OS event sequence. The actual Wispr result on the new build remains pending the user's retest.

The replacement uses an uncontrolled textarea with a frozen initial default value. Native input/change handlers read the entire DOM value, not the latest event fragment. Beforeinput/paste source handling, composition start/end, parent acknowledgments and explicit external sample replacements are distinguished. Ordinary rerenders do not assign value/defaultValue or replace the focused element. The Wispr button only focuses that field and preserves selection; it does not control Wispr's microphone. One concise instruction remains.

A separate browser-recognition defect was established: setting stopped before the final asynchronous result makes that result get ignored after Stop. The controller now owns the instance until end, accepts late final results, and preserves the exact typed prefix including newlines. Constructor/start failures, startup timeout, missing-result warning, stop timeout, no-match, no-speech and permission/service errors are surfaced. States are Ready, Requesting microphone access, Listening, Processing, Stopped, Unsupported, Permission denied and Recognition error. Unexpected-end retries are limited to two with a short delay; explicit stop, fatal errors, permission denial and disposal prevent restart.

Safari's original empty-recognition cause is **not yet established**: microphone access alone does not show whether its speech service emitted results. The new diagnostic trace distinguishes audio/sound/speech events, result delivery and transcript updates. No live voice success is claimed from mocks.

## Opt-in local diagnostics and human retest

New candidate: **http://localhost:3023**. It runs the existing local SQLite demo adapter in `/tmp/dealproof-voice-ledger-preview.db`, serving the production frontend. The previous MySQL build at 3021 remains reachable, but Docker's control API stopped responding during the attempted rebuild. Port 3000 and its database were left untouched.

1. Hard-refresh 3023. Expand Demo access, use Retailer and select English. Open New Voice Order.
2. Type `Existing typed note.`. Click Dictate with Wispr Flow and use the user's configured shortcut for two complete sentences. Try a second insertion, multiline paste, and Hindi/Kannada input. Confirm no text or focus is lost.
3. Separately select the correct Speaking Language, Start Listening, speak two sentences with a pause, then Stop. Record final text, state, delay and any error code. Compare Safari and Chrome where possible.
4. Enable diagnostics explicitly in that tab's developer console with `sessionStorage.setItem('dealproof-voice-debug','1')`. After reproducing, inspect `JSON.stringify(window.__dealproofVoiceDiagnostics)`.
5. Events include beforeinput/input/composition, start, audio start/end, sound start/end, speech start/end, results, no-match, errors, end and state transitions. Only lengths/counts/types/codes and timestamps are recorded, never transcript contents or audio. The trace is capped at 100 entries and makes no network requests. Disable with `sessionStorage.removeItem('dealproof-voice-debug')` and `delete window.__dealproofVoiceDiagnostics`.

A missing-result warning appears after 15 seconds if recognition starts but the browser returns no result; startup has a 12-second timeout. Sessions remain bounded to one minute. If results are absent even after audio/sound events, investigate the browser speech service and locale; if results and text-length updates arrive but the field loses text, investigate rendering/focus. Do not infer live compatibility from event mocks.

The user has been asked for these observed results. Final live voice verification is pending that response.

## Distributor purchase-order view

The header shows an unambiguous prefix reference within the visible order set, retailer/distributor names, localized status, IST date/time and unobtrusive version. Colliding prefixes extend; the full UUID remains the API identifier and is available in Order History and the header title.

One desktop ledger has nine columns: medicine, strength/pack, SKU, requested, available, confirm quantity, unavailable, unit price and line total. Smaller widths use labelled medicine cards with all fields retained. Quantities and rupee-price edits recalculate shortages, subtotal, tax, proposed payable and unavailable-SKU count without changing the transaction. All calculations share the backend's existing integer-paise summation, with exact decimal-string rupee input conversion. The backend remains authoritative at confirmation.

One compact voice section contains Speaking Language, Wispr focus, dynamic microphone Start/Stop, editable transcript and one Preview Adjustment button. The preview identifies the medicine, previous/new quantities and recalculated amount. It writes nothing. Confirmation remains an explicit reviewed action; changed terms still require exact-version retailer acceptance. Final actions are Confirm Available Quantities and Reject Order. Original text/notes, read-back and technical order history are collapsible. Playback has one dynamic Listen/Stop control. English ledger/download documents retain English commercial records.

An illustrative order `DP-49f4c422-dd46-4f1c-8eb1-97da614e787d` was added only to the isolated 3023 demo so Distributor review is not empty. It requests 20 Dolo 650 strips at ₹30, awaits Distributor confirmation and reserves zero stock. Its short reference is `PO-49F4C422`. No existing MySQL order was changed.

Current rendering tests cover all nine labels/fields across the five interface modes, ₹30 unit pricing, an eight-strip preview of ₹240 and twelve unavailable strips, integer ranges, invalid prices, collision extension and IST formatting. Actual current-candidate mobile/browser ledger smoke checks remain pending while the user performs voice testing; do not treat SSR/DOM rendering as pixel-layout verification.

## Actual verification

| Command / check | Observed result |
| --- | --- |
| `npm --prefix procurement test` | 50 tests: 48 passed, zero failed, two optional MySQL tests skipped |
| `node --test procurement/tests/voice-input.test.js procurement/tests/ledger-ui.test.js` | Nine passed, zero failed: native input/composition/focus, controlled-bridge reproduction, microphone lifecycle and ledger rendering/money |
| `npm --prefix procurement run voice:eval` | 40 original + 176 authored language fixtures; zero extraction errors; no recorded audio |
| `npm --prefix procurement run build` | Production Vite build passed |
| Current partial-confirmation integration regression | Preview left orders/items/inventory/reservations/voice events/notifications unchanged; eight strips produced 24,000 paise, twelve unavailable and current-version acceptance requirement |
| Existing lockfile version/integrity comparison with a48158a | Zero changes among retained packages; jsdom 26.1.0 added only for DOM tests |
| `git diff --check` | Passed |
| Isolated 3023 health | `{"ok":true,"database":"sqlite-demo","keyless":true}` |

The attempted current MySQL command was:

```sh
TEST_MYSQL_URL=mysql://root:disposable-test-only@127.0.0.1:33320/voice_ledger_historical TEST_COMMERCIAL_MYSQL_URL=mysql://root:disposable-test-only@127.0.0.1:33320/voice_ledger_commercial node --test procurement/tests/mysql.test.js procurement/tests/commercial.test.js
```

It produced **12 tests: ten passed, two failed**, both real MySQL cases failing with `ECONNREFUSED 127.0.0.1:33320`. This is not a passing MySQL result for this patch. The disposable service could not be started because Docker's control API is unresponsive; no local mysqld installation was found. The previous task's successful MySQL results are baseline evidence only.

The attempted Docker rebuild was:

```sh
PROCUREMENT_PORT=3021 PUBLIC_URL=http://localhost:3021 docker compose --env-file /dev/null -p dealproof-master-clean-verify up --build -d
```

It has not produced a completed startup result. `curl --unix-socket /Users/joemonjoy/.docker/run/docker.sock --max-time 3 -fsS http://localhost/_ping` timed out after approximately three seconds with zero response bytes. A disposable MySQL `docker compose ... up -d --wait` attempt and Docker version check also waited without progress. Docker was not restarted because that could affect the protected port-3000 environment. Fresh keyless Docker startup and real-MySQL integration verification are therefore blocked, not verified.

The temporary preview was started with:

```sh
PORT=3023 BIND_HOST=127.0.0.1 GENERATE_DEMO_JWT_SECRET=true SEED_DEMO=true DEMO_MODE=true DATABASE_URL=sqlite:/tmp/dealproof-voice-ledger-preview.db node procurement/server/index.js
```

Demo access uses the existing illustrative credentials; no new provider/service was introduced.

## Exact changed files relative to a48158a

```text
M	procurement/package-lock.json
M	procurement/package.json
M	procurement/server/commercial.js
M	procurement/shared/localization.js
A	procurement/shared/money.js
M	procurement/tests/commercial.test.js
A	procurement/tests/ledger-ui.test.js
A	procurement/tests/ui-loader.js
A	procurement/tests/voice-input.test.js
A	procurement/web/src/PurchaseOrderLedger.jsx
M	procurement/web/src/VoiceField.jsx
M	procurement/web/src/main.jsx
M	procurement/web/src/procurement.css
M	procurement/web/src/speechSession.js
A	procurement/web/src/transcriptInput.js
M	procurement/docs/SUBMISSION_FACTS.md
A	procurement/docs/VOICE_LEDGER_FIX.md
```
