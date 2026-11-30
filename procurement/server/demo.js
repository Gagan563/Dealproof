import { seed } from "./seed.js";
import { ensure } from "./service.js";

// Only the explicit demo reset endpoint calls this. Deletion and reseeding are atomic.
export async function resetDemo(db, actor) {
  ensure(actor.role === "admin", "Administrator role required", 403);
  await db.transaction(async d => {
    for (const table of [
      "invoice_chain_anchors", "parcels", "invoice_items", "invoices",
      "disputes", "discrepancies", "voice_receipt_events", "voice_receipt_heads",
      "packing_events", "stock_movements", "reservations", "order_items",
      "order_delivery_addresses", "retailer_delivery_defaults", "notifications",
      "orders", "inventory", "batches", "product_aliases", "products", "users", "organizations",
    ]) await d.run("DELETE FROM " + table);
    await seed({ ...d, transaction: fn => fn(d) });
  });
}
