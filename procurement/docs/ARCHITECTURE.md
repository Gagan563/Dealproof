# Architecture and invariants

React renders four role experiences through one responsive application. The Express API authorizes each action against the user's current database role and organization, rather than trusting token role claims. JWTs expire after eight hours; passwords use bcrypt. Tokens stay in session storage and Socket.IO authentication joins only the account's organization room. Notifications are persisted in the same transaction as the business event, then clients receive an organization-scoped refresh signal. Reconnecting clients fetch persistent history.

The database adapter runs parameterized SQL against MySQL or a local SQLite demo database. MySQL transactions lock the order before a state mutation and lock batch inventory before reservations or adjustments. Deadlock/lock-timeout and duplicate-insert races retry up to three times, allowing concurrent identical confirmations to replay the original order. SQLite serializes transactions with BEGIN IMMEDIATE; external reads wait for pending transactions. The MySQL test checks genuine separate connections and row locks.

Normalized tables cover organizations, users, products, aliases, batches, inventory, orders, items, reservations, stock movements, packing events, invoices, invoice items, parcels, notifications, discrepancies, disputes and audit logs. JSON text stores immutable snapshots, extracted instructions and event payloads, rather than mutable product quantities. Catalog products are shared exact SKUs across suppliers; inventory and pricing are supplier-specific. Reservation lines reference physical batches.

State machine:

```mermaid
stateDiagram-v2
  [*] --> reserved: retailer explicitly confirms
  reserved --> packing: physical count confirmation
  reserved --> packed: all lines verified
  packing --> packed: finalize checklist
  reserved --> cancelled
  packing --> cancelled
  reserved --> expired
  packing --> expired
  packed --> invoiced: admin generates packed-only invoice
  invoiced --> dispatched: invoice/manifest reconciliation
  dispatched --> delivered: receiver confirms exact contents
  dispatched --> disputed: missing/damaged/unexpected products
```

An extraction draft never creates an order or reserves stock. The confirmation transaction validates exact products and catalog units again, rechecks stock, demands partial-fulfilment acceptance when needed, and reserves eligible batches by first expiry. Requested quantities remain intact when supply is partial. Idempotency keys replay identical payloads and reject changed content.

Available = on hand minus reservations, damage and quarantine, for unexpired eligible batches. Batches flagged for reconciliation cannot accept new reservations until an administrator approves a physical count. A missing order quantity releases only that quantity, flags the batch and records the reason; it never sets batch on-hand to zero. Administrative adjustments cannot invalidate active reservations, damaged stock or quarantine.

Physical product, batch and absolute quantity are confirmed together; picked and packed remain separate columns, but the MVP confirms both in one action. Repeating a scanner event key cannot duplicate a quantity. Packing cannot exceed reserved, and reservation cannot exceed requested. Finalization requires all active reservations verified, including explicit shortage release. Empty parcels cannot finalize.

Prices are integer paise; invoice totals are deterministic safe integers. Demo taxes are zero. Final invoices use packed quantities. There is no issued-invoice editing endpoint. Dispatch rechecks packed, billed and invoice-line quantities; stock movements consume only verified packed quantities. An attempted legacy invoice is recorded as a rejected discrepancy without altering the real invoice.

A parcel has one versioned manifest and SHA-256 digest plus a finalized invoice reference. QR scanning opens an authenticated checklist and never confirms delivery. The receiver records actual counts, damage, unexpected products and notes. Disputes preserve an evidence snapshot of the original transcript, packing events, invoice, manifest and receipt. Invoice history is preserved regardless of delivery disputes.

Audit and stock movement rows have no user edit/delete API. This is application-level immutability, not protection from a database administrator. Deployments need least-privilege database roles and independent audit retention. The digest detects accidental manifest changes; it is not a third-party signature or tamper-proof ledger.
