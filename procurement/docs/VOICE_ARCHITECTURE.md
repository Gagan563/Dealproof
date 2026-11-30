# Voice architecture baseline

The procurement frontend lives in `web/src/main.jsx`, with dictation in `VoiceField.jsx`. Desktop Wispr inserts text into the active field. The browser and optional Wispr API also only populate fields. React submits transcripts to Express for preview before a separate, explicit confirmation.

`server/extraction.js` has deterministic catalog, count, and strength parsing; optional model output must corroborate the deterministic extraction. Express applies role checks and Zod schemas. `server/service.js` owns reservation, packing, invoicing, dispatch, and receipt transactions; it also persists notifications and discrepancies. The database adapter supports MySQL under Compose and SQLite for the isolated tests. The illustrative catalog comes from the idempotent seed.

`tests/workflow.test.js` exercises service and HTTP paths against SQLite; `tests/mysql.test.js` optionally exercises a disposable MySQL database. `tests/voice-eval.js` runs 40 fixed authored transcript cases, with optional separately supplied actual transcripts. The two existing demos have different totals and should stay separate.

The language extension adds an explicit pack selection and canonicalization before the existing deterministic extractors. Language metadata describes authorship and fixture coverage independently of human or Wispr verification. The original transcript remains available for review.

## Current runtime supersedes earlier provider design

The master-spec implementation removes developer transcription/inference clients from runtime. See ARCHITECTURE.md, API.md and LANGUAGE_VERIFICATION.md for the current two-role workflow, five product modes and browser controller. Earlier optional-provider and packing-specific descriptions in this file are historical.
