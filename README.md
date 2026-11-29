# DealProof

## Pharmacy procurement MVP

The new React/Express/MySQL procurement application is in [procurement/](procurement/README.md). It preserves this original Python prototype and adds catalog extraction, retailer review, reservations, batch packing checks, packed-only invoices, authenticated parcels, delivery disputes and exact-SKU shortage recovery. See its [setup instructions](procurement/README.md), [demo](procurement/docs/DEMO.md) and [verification report](procurement/docs/VERIFICATION.md).

Voice-first order confirmation for small Indian businesses (theme: Livelihoods and small business).
A spoken order becomes a structured record that the buyer and the seller each approve on their own link.
Any change creates a new immutable version and invalidates earlier approvals.

## Run the demos

From the repository root, run `docker compose up`. Open [pharmacy procurement](http://localhost:3000) or the [original order confirmation app](http://localhost:8000). Both start with demo data or local storage and no API keys. The [procurement guide](procurement/README.md) lists the demo logins, environment variables and Wispr Flow setup.

## Test
    pip install -r requirements-dev.txt
    cd backend && pytest

## Modes (always shown at the top of the page)
- **Keyless** (default): deterministic rule-based extraction. Needs no key.
- **AI** (set `GROQ_API_KEY`): a Groq LLM also extracts the fields; `backend/ai.py` cross-checks it with the rules.
  If they disagree on a field, the user is asked. AI-only text fields need transcript evidence; numeric fields also need independent rule extraction.
  **This path has not been tested against the live Groq API.** Any failure falls back to keyless mode.

## Features
- Per-field transcript evidence; missing-field and contradiction detection; fixed-rule clarification questions
- Python Decimal money. Advance = percent of the grand total including transport; provisional until transport is known
- SQLite, immutable versions, separate buyer/seller links, automatic approval invalidation
- Integrity receipt: SHA-256 over order ID, version, terms, evidence and both approval timestamps, created when both approve.
  "Verify record" recomputes it. A local hash cannot stop someone with database access from changing both record and hash.
  It is not tamper-proof, legally binding, blockchain-based or identity verification.
- Benchmark tab (`GET /api/benchmark`): deterministic keyless evaluation of extraction, per language, from `backend/eval_cases.json`
- Spoken read-back (browser speech synthesis, text always shown) and WhatsApp share (wa.me link, no Business API)
- Voice input: dictate with Wispr Flow into any text box (no Wispr API is used), or the browser Dictate button, or type

## Read this before quoting any numbers
The 12 cases in `eval_cases.json` were written by the developers, together with the rules. They are easy, clean phrasings,
so a perfect score here says little about real merchants. The planned 30-case suite and your five real Wispr Flow transcripts
are not included. Add them to `eval_cases.json` (same format) and report those results. The benchmark does not measure speech
recognition, correction handling, evidence validation or latency.

## Not included
React/TypeScript/Vite frontend (plain HTML/JS in `frontend/index.html`), Groq Whisper transcription, Kannada month names and
number words, most real-world phrasing variety, user accounts, payments, audio storage.

## Where to change things
`backend/app.py` extraction regexes, questions, money, versions, approvals, receipt · `backend/ai.py` AI mode ·
`backend/evaluate.py` and `eval_cases.json` benchmark · `frontend/index.html` UI.

## Private access and saved orders
New orders return an `owner_token` separately from buyer/seller approval tokens. Owner reads,
answers and corrections require `Authorization: Bearer <owner_token>`. Approval links provide
read/approve access only. Receipt reads accept the owner token or a party token.
Approval requests must include `{"version": <version reviewed>}`; stale requests return 409.
Keep these tokens private: possession grants their respective access, without user accounts.

The browser saves order IDs and owner tokens in local storage and restores the last order on
reload. Use **New order** to create another order or open a saved one. Clearing browser data
removes this browser's editing access. Buyer/seller links can still be opened independently.
Existing databases migrate automatically without deleting orders, versions or receipts.
Orders created before owner tokens existed retain party-link access but cannot be edited
through the owner API; create a new order if you need to revise one of those legacy records.

## Input validation
Money supports up to two decimal places, stored as decimal strings when fractional.
Quantity must be a positive whole number up to 1 billion; price and transport are nonnegative
and at most Rs. 1 trillion; advance is between 0 and 100 percent. Ambiguous numbers and
invalid dates remain questions or return 422 instead of silently changing amounts.
Dates accept day/month[/year], ISO dates when entered as answers, and English month names.
Dates without a year preserve the speaker's wording; no year is silently inferred.
Balance answers must specify timing (for example `in 15 days` or `on delivery`) or say paid/none.
AI-only numeric suggestions remain questions unless supported by independent rule extraction;
a numeric substring elsewhere in a transcript is not field evidence.

## Regression checks
    python -m pytest -q backend
    node frontend/test_ui.cjs
The backend suite includes authorization, stale approvals, concurrent edits, decimals,
invalid inputs, conflict resolution, legacy schema migration and receipts. The frontend
checks cover reload recovery, private request headers, field editing and stale approvals.
