# API reference

JSON under `/api`. All routes except login and health require `Authorization: Bearer <JWT>`. Zod validation returns 422; missing/invalid auth 401; role/organization denial 403; missing record 404; state/idempotency conflicts 409. Production secrets never belong in requests to extraction providers. Monetary fields use integer paise.

| Method / path | Purpose / authorization |
| --- | --- |
| GET /health | Health, database adapter and prototype label |
| POST /login | `{email,password}` → `{token,user}` |
| GET /me | Current database user |
| GET /catalog | Shared exact catalog and aliases |
| GET /wholesalers | Connected supplier organizations |
| GET /inventory?wholesaler_id=w1 | Catalog inventory; warehouse users restricted to own organization |
| GET /voice | Returns whether the server is configured for Wispr Flow API transcription |
| POST /voice/transcribe | Accepts mono PCM 16 kHz `audio/wav` up to 45 seconds. Optional query parameter `language=en\|hi\|kn`. Returns an editable transcript. Requires an approved server API key. |
| POST /extract | Retailer: `{transcript}` → validated extraction, mode, warnings |
| POST /availability | `{wholesaler_id,items:[{product_id,quantity,unit}]}` → eligible availability and price |
| POST /orders | Retailer confirmation and atomic reservation; schema below |
| GET /orders | Only own retailer/supplier organization orders |
| GET /orders/:id | Authorized order, lines, batch reservations, invoice, parcel, events, discrepancies, disputes |
| POST /orders/:id/cancel | Retailer/admin before final packing; releases reservations |
| POST /orders/:id/pack | Packer/admin; physical SKU/batch/absolute quantity confirmation |
| POST /orders/:id/finish-packing | Packer/admin; all reservation quantities must be physically verified |
| POST /orders/:id/invoice | Admin, packed state only; immutable packed-only invoice |
| POST /orders/:id/billing-check | Admin: `{items:[{item_id,quantity}]}`; records rejected invoice attempts |
| POST /orders/:id/dispatch | Admin; reconciles invoice lines and creates immutable parcel |
| POST /orders/:id/receive | Retailer/receiver; physical checklist and discrepancy report |
| GET /orders/:id/invoice.pdf | Authorized PDF download |
| GET /orders/:id/qr | Authorized PNG QR; requires dispatched parcel |
| GET /parcels/:id | Authorized manifest with integrity check and order |
| POST /exception-preview | Packer/admin: `{transcript}` → proposed product/count, requires review |
| POST /inventory-preview | Admin: `{transcript}` → proposed physical count, requires review |
| POST /inventory/:id/adjust | Admin: `{on_hand,reason,confirmed:true}` |
| GET /outstanding | Retailer: missing quantities and eligible exact-SKU alternative suppliers |
| GET /notifications | Own organization notification history |
| GET /analytics | Own organization records; null rates when no eligible denominator |

Order confirmation body:

```json
{
  "wholesaler_id":"w1",
  "items":[{"product_id":"p1","quantity":20,"unit":"strip"}],
  "transcript":"twenty strips of Dolo 650",
  "delivery_preference":"tomorrow morning",
  "additional_instructions":["Inform me if unavailable"],
  "accept_partial":true,
  "confirmed":true,
  "idempotency_key":"client-generated-unique-key"
}
```

Packing body: `{item_id,reservation_id,event_key,barcode,batch_number,quantity,reason,confirmed:true}`. Quantity is an absolute total for that batch reservation, never an increment. A shortage requires a reason. Use a unique event key for each new confirmation and reuse it on network retry.

Receipt body: `{items:[{item_id,quantity,damaged}],unexpected:["description"],notes:"...",confirmed:true}`. Every manifest item must appear exactly once, including zero quantities. Damaged is a subset of received, not an additional quantity. Unexpected products remain discrepancy text and never become fabricated catalog entries.

Socket.IO uses `{auth:{token}}`. The server authenticates membership, joins only the user's organization room, and emits `refresh` after mutations. Clients reload persistent data; refresh events contain no order payloads. External SMS/WhatsApp is not integrated.

### Language modes, reorder, and voice receipt

- `GET /api/languages` lists pack metadata, proposed Wispr settings, and readiness. It reports authored fixture counts separately from human verification.
- `POST /api/extract` accepts optional `language_mode`. Reorder additionally requires `wholesaler_id`. If the response lists `reorder_choices`, repeat the request with one `base_order_id`. Result issues and proposed removals require review. Extraction and reorder preview do not reserve stock.
- `POST /api/clarify-strength`, `POST /api/exception-preview` and `POST /api/orders/:id/receipt-preview` accept the same optional `language_mode`. Receipt preview requires permission to access a dispatched order. Its proposed count does not record receipt.
- `GET /api/catalog/confusables` is restricted to administrators. It lists catalog SKU pairs and the heuristic that flagged each pair.
- `GET /api/orders/:id/voice-receipt` requires access to that order. It returns the server-verified event chain, with status `intact`, `broken`, or `unrecorded`. Older orders can have partial histories.
- Order confirmation, packing, and receipt accept optional `voice` metadata with `language_mode` and `source`. A confirmation can include the chosen `base_order_id` and spoken `clarifications`. Capture source reflects the selected input path and is not proof of identity.
