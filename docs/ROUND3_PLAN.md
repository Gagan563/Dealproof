# Round 3 implementation plan

Every capability below is **not implemented**. This document proposes future work. Existing invoices remain immutable, exact-SKU matching and explicit confirmation remain mandatory, and all voice drafts require review. New voice intents would begin with authored English/Hinglish fixtures and experimental candidates for other packs, followed by fluent-speaker verification.

## Supplementary parcels for outstanding lines — not implemented

State sketch: outstanding → supplier proposal → retailer review → confirmed/reserved → packing → invoiced → dispatched → received or disputed. A declined or expired proposal returns its unfulfilled quantity to outstanding. Each parcel owns its line allocations, batch reservations, packing events, immutable invoice, manifest version and receipt. The order closes only after its aggregate obligations are fulfilled or explicitly resolved.

Proposed chain events: supplementary_proposed, supplementary_declined, supplementary_confirmed, supplementary_expired, parcel_packed, supplementary_invoiced, supplementary_dispatched, supplementary_received, order_completed.

Permissions: the original supplier admin proposes exact outstanding SKUs. The original retailer approves. Supplier packers confirm physical batches. Supplier admins issue documents and dispatch. Retailer receivers confirm receipt. Every endpoint scopes the parent order and parcel.

Risks: double fulfillment under concurrent approvals, changes in stock between proposal and confirmation, cancelled/expired allocations, outstanding packing shortages, and existing callers expecting one parcel per order. Add parcel-scoped tables and migrate earlier orders to a first parcel before changing those callers.

Tests: concurrent confirmations, idempotency replay and conflicting replay, FEFO, expiry/release, unchanged original invoice, one invoice per parcel, packed-only billing, per-parcel QR authorization, partial supplementary receipt, organization isolation and aggregate closure.

## Credit notes and dispute resolution — not implemented

State sketch: open dispute → admin proposed resolution → explicitly confirmed credit, reship proposal or rejected with reason. Credit documents are issued separately and reference the original invoice, exact disputed SKU and preserved snapshot. Reship enters the supplementary proposal flow.

Proposed chain events: resolution_proposed, credit_issued, reship_proposed, dispute_rejected, dispute_resolved.

Permissions: the original supplier admin proposes and confirms a resolution. The original retailer and receiver can read it. Stock movement from reship still requires retailer confirmation. A dictated note cannot select an amount or authorize issuance.

Risks: over-credit, repeated credits, mixed damaged/missing quantities, rounding in integer paise, and later edits to the dispute snapshot. Credits are illustrative demo documents and would require separate tax review.

Tests: bounded cumulative credit per disputed billed SKU, duplicate requests, conflicting idempotency keys, wrong invoice/dispute linkage, role/org rejection, immutable original invoice and evidence, PDF chain anchors, and concurrent credit/reship attempts.

## Batch recall trace — not implemented

State sketch: voice query → exact batch/product clarification → affected-parcel preview → admin confirmation → batch blocked and retailer notifications recorded. Later release requires an explicit authorized action with a reason.

Proposed chain events: batch_trace_confirmed, batch_blocked, recall_notice_created, batch_block_released. Append an event to each affected order and an inventory audit record transactionally.

Permissions: only the batch's supplier admin confirms the block and notifications. Retailers see their own affected orders. Packaged batch records identify affected recipients.

Risks: non-unique batch labels across products/suppliers, packed versus dispatched exposure, previously reserved stock, and notification retry duplication. This would be a demonstration trace tool with a notice that it is not a regulatory recall system.

Tests: ambiguous batch clarification, matching only exact batch allocations, wrong-supplier rejection, concurrent reservation versus blocking, existing reservations blocked from dispatch, notification deduplication and rollback, no unrelated retailer disclosure.

## Wholesaler acceptance and versioned approvals — not implemented

State sketch: organization setting OFF preserves today's flow. When ON: retailer confirms version N → awaiting supplier → accepted unchanged → reservation. Accepted with changes → immutable version N+1 → previous approval invalid → retailer re-confirms → reservation. Declined ends without reservation.

Proposed chain events: acceptance_setting_changed, supplier_review_requested, supplier_accepted, supplier_declined, order_version_proposed, approval_invalidated, retailer_reconfirmed.

Permissions: the supplier admin controls its setting and decisions. The original retailer alone approves a revised draft. Packers act only after a valid final reservation. Every approval references the exact version hash.

Risks: stale approvals, settings toggled during an active review, stock changing before final confirmation, accidental reservation on supplier acceptance and duplicated version proposals.

Tests: setting OFF preserves both demos, no stock mutation during review, exact version/hash approval checks, stale approval rejection, concurrent acceptance, declines, expiry, retries and organization isolation.

## Voice goods-inward — not implemented

State sketch: dictated draft → exact SKU, batch, expiry and quantity clarification → barcode/batch physical confirmation → admin posts inventory movement. Invalid or unparsed fields keep the draft blocked.

Proposed chain events: goods_inward_confirmed and inventory_batch_created in an inventory hash chain, plus order-linked events only where inward stock is explicitly allocated to an order. Define and review that inventory chain before implementation.

Permissions: only the supplier admin can post goods-inward for its organization. Read access follows current inventory permissions. Existing orders and documents are unaffected by posting.

Risks: strength misread as quantity, ambiguous expiry dates, duplicate batch receipts, unit conversions, negative counts, expired stock and silent overwriting of existing batches.

Tests: at least twelve authored English and Hinglish fixtures per intent, malformed and ambiguous drafts, native digit handling, exact unit retention, barcode mismatch, duplicate and concurrent posting, FEFO eligibility, inventory audit/chain integrity and wrong-organization rejection.

## Delivery gate

Each capability needs migrations that preserve earlier data, atomic events, idempotency, scoped API and UI tests, both database adapters, 360px/390px checks, unchanged original demos and human rehearsal before claiming completion.
