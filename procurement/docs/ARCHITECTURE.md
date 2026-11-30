# Architecture and invariants

The existing React design and VoiceField connect to Express, JWT/bcrypt authentication, a shared exact-SKU catalog, MySQL and the existing SQL adapter. User-side Wispr Flow or browser speech produces an untrusted transcript; language-pack normalization and deterministic extraction produce a reviewable draft. The five product modes are English, Hindi, Hinglish, Kannada and Kanglish. No external inference, translation or developer transcription client is reachable from the current app.

The public API resolves historical account roles into Retailer or Distributor on every request. IDs and historical audit actors remain intact. Distributor authority is restricted to its organization; it is not administrator authority. Catalog SKU identity is shared, while private batch controls, inventory, orders and ledgers are scoped. Retailers see published per-SKU supplier availability and price, not private stock rows. Expired JWTs clear the frontend session and return to login. Demo credentials are exposed only in explicit demo mode; no destructive demo reset route exists.

## Commercial lifecycle

`awaiting_distributor → confirmed` for exact original reviewed terms, or `awaiting_distributor → awaiting_acceptance → confirmed` for changed terms. Before dispatch, another distributor proposal creates a new immutable version, clears current acceptance and requires renewed retailer acceptance. Only confirmed/currently accepted orders dispatch; only dispatched orders deliver. Active orders can be cancelled/rejected. Cancellation is explicit; reservations have no automatic timeout in this workflow. Operators must release abandoned proposals by cancellation/rejection.

Existing orders/order_items, reservations, inventory, stock_movements, notifications, audit_logs and voice receipt chains are reused. Migration 005 adds separate preference, commercial-state, immutable version, request-idempotency, structured notification, per-user read and alternative-link tables without altering/deleting existing columns or records. Historical orders without commercial metadata remain authorized read-only records. Old packing services are retained for historical tests; their mutation endpoints are absent from the current app.

## Inventory and money

Available = `on_hand - reserved - damaged - quarantined`, clamped to zero and restricted to unexpired, eligible inventory. Submission records requested terms without reservation. Distributor proposals lock the order, release prior allocations and reserve revised quantities in one transaction, using earliest-expiry inventory. Ineligible/insufficient stock causes rollback. Requested quantities never change; proposed quantities cannot exceed them. Dispatch rechecks eligibility and accepted quantities, deducts on-hand and reserved once, and closes reservation allocations. No fabricated packed/scanned event is written. Existing picked/packed fields stay zero for new orders.

All prices and totals are integer paise, checked against JavaScript's safe integer range. Tax is explicitly zero for this illustrative demo. Every immutable commercial snapshot contains exact product identity, strength, pack, SKU, canonical unit, quantities, unit price and payable amount. Subsequent catalog edits cannot rewrite these snapshots. Payable is not payment received. The summary is an English confirmation document, not a GST invoice.

MySQL locks orders and affected stock within transactions; consistent SKU ordering and the adapter's bounded deadlock retries protect concurrent proposals. Idempotency keys reject changed payload reuse and replay successful operations without duplicate reservations, deductions or notifications. SQLite serializes test transactions. Business events, recipient notifications and hash-chain entries commit together.

## Cross-language presentation

`shared/localization.js` renders fixed event identifiers and structured parameters in the recipient's current language. Product IDs, brand, strength, pack, canonical unit, quantities, prices, statuses and timestamps are unchanged. Commercial snapshots and the ledger are English. Free notes remain original/untranslated. Missing UI/template entries fall back to English; validation details explicitly identify English fallback. Templates are machine-authored and unverified by fluent speakers.

Notification reads are keyed by notification and authenticated user, authorized by organization. Opening the notification page marks only its captured displayed IDs. New arrivals remain unread until explicitly displayed/marked. Polling refreshes persisted state every ten seconds; existing scoped Socket.IO refresh support is retained.

Alternative orders lock the original source order, preserve exact SKU, consume only unresolved shortage capacity and track pending requested coverage separately from accepted confirmed coverage. Rejection/cancellation restores capacity. Source proposals cannot reclaim quantity already covered by linked orders. Nested alternative sourcing is intentionally disallowed; use the original shortage order.

## Speech and trust boundaries

The previous browser implementation lacked continuous capture and ended on the first recognition termination. The new controller uses continuous/interim results, stable indexed final segments, preserved initial text, explicit stop and at most two unexpected-end restarts. Permission/fatal errors and unmount stop restarting. Sessions cap at one minute. Mock tests establish controller behavior, not live browser recognition accuracy. Speech recognition/synthesis may depend on browser/cloud services. Native/Hinglish/Kanglish recognition and installed voices vary.

Append-only version/audit APIs and hash chaining provide application-level evidence integrity, not tamper-proof storage against a database administrator. Production requires least-privilege DB accounts, TLS, secrets management, retention and independent review. No clinical substitutions, diagnosis, prescription validation, payment gateway or regulatory compliance claims are implemented.
