# Current authenticated API

All `/api` routes except health, demo-config and login require a bearer JWT. Roles are read from the database each request and mapped to Retailer/Distributor. Bodies are strict Zod schemas. Unauthorized authentication returns 401, organization/role denial 403, invalid input 422 and stale/conflicting transitions 409. No legacy packing, analytics, reset or developer transcription route is mounted.

| Method / route | Purpose |
| --- | --- |
| GET /api/health | Checks database connectivity; reports keyless runtime |
| GET /api/demo-config | Two clearly labelled accounts only in DEMO_MODE |
| POST /api/login | Email/password, hashed password check, eight-hour JWT |
| GET /api/me | Current account role and saved interface language |
| PUT /api/me/language | `{language_mode}` among en/hi/hinglish/kn/kanglish |
| GET /api/languages | Registry metadata/readiness for five product modes |
| GET /api/catalog | Shared exact-SKU catalog |
| GET /api/wholesalers | Published distributor directory |
| GET /api/inventory | Own private stock for Distributor; published SKU listing for Retailer using wholesaler_id |
| PUT /api/inventory/:id | Own Distributor stock/price adjustment with reason; cannot invalidate allocations |
| POST /api/extract | Read-only deterministic transcript parsing; explicit scoped baseline for reorders |
| POST /api/clarify-strength | Read-only deterministic exact strength resolution |
| POST /api/orders | Retailer submits reviewed SKU/unit/quantity/listed-price lines, source, transcript, utterance language, delivery address and idempotency key |
| GET /api/orders | Own organization's orders |
| GET /api/orders/:id | Own order with immutable commercial history; historical records read-only |
| POST /api/orders/:id/propose | Intended Distributor proposes every requested SKU, quantity and integer-paise price, expected version and idempotency key |
| POST /api/orders/:id/voice-adjustment | Intended Distributor gets read-only exact-SKU quantity preview; never auto-confirms |
| POST /api/orders/:id/accept | Retailer accepts exact current version |
| POST /api/orders/:id/cancel | Retailer rejects/cancels active order and releases allocations |
| POST /api/orders/:id/reject | Distributor rejects active order and releases allocations |
| POST /api/orders/:id/dispatch | Distributor dispatches accepted current reservation once |
| POST /api/orders/:id/deliver | Retailer confirms dispatched order receipt |
| GET /api/orders/:id/history | Authorized original structured audit/voice chain |
| GET /api/orders/:id/summary.pdf | English confirmation for confirmed/dispatched/delivered orders |
| GET /api/unavailable | Retailer's confirmed source shortages, pending/accepted alternative coverage and real exact-SKU listings |
| GET /api/notifications | Current user's localized organization notifications and read flags |
| POST /api/notifications/read | Marks only supplied authorized IDs for current user |
| GET /api/ledger | English commercial snapshots and original history, scoped to either party |

Transition bodies require `{version,idempotency_key}`. Proposal bodies additionally require `items:[{product_id,quantity,price_paise}]`. Original requested SKU/unit identity cannot be changed; submit a separate reviewed order for a different SKU. New terms invalidate current acceptance. Alternative submission supplies `source_order_id`, chooses a different distributor and cannot exceed the original unresolved exact-SKU shortage.
