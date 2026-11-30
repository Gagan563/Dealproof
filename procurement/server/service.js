import { randomUUID, createHash } from "node:crypto";
import { lock } from "./db.js";
import { appendVoiceEvent, verifyVoiceEvents } from "./voice-receipts.js";
import { getPack, normalizeUnicode } from "./language-packs.js";
import { extractLocalized, localizedStrength } from "./localized-extraction.js";
import { reorderDraft } from "./reorder.js";
export const id = () => randomUUID();
export const now = () => new Date().toISOString();
export const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export class Fault extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const ensure = (ok, message, status = 422) => {
  if (!ok) throw new Fault(status, message);
};
export async function catalog(db) {
  const products = await db.all("SELECT * FROM products");
  const aliases = await db.all("SELECT * FROM product_aliases");
  return products.map((p) => ({
    ...p,
    aliases: aliases.filter((a) => a.product_id === p.id).map((a) => a.alias),
  }));
}
export async function inventory(db, wholesaler) {
  return db.all(
    "SELECT i.*, b.product_id,b.batch_number,b.expiry,p.name,p.strength,p.formulation,p.pack_size,p.unit,p.barcode FROM inventory i JOIN batches b ON b.id=i.batch_id JOIN products p ON p.id=b.product_id WHERE i.wholesaler_id=? ORDER BY b.expiry,i.id",
    [wholesaler],
  );
}
export const available = (i) =>
  !i.needs_reconciliation && i.expiry > new Date().toISOString().slice(0, 10)
    ? Math.max(0, i.on_hand - i.reserved - i.damaged - i.quarantined)
    : 0;
export async function audit(db, actor, action, entity, before, after, reason) {
  await db.run("INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)", [
    id(),
    actor.id,
    action,
    entity,
    JSON.stringify(before ?? null),
    JSON.stringify(after ?? null),
    reason,
    now(),
  ]);
}
async function movement(db, actor, inventoryId, orderId, kind, qty) {
  await db.run("INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?)", [
    id(),
    inventoryId,
    orderId,
    kind,
    qty,
    actor.id,
    now(),
  ]);
}
async function notify(db, order, kind, message) {
  await db.run("INSERT INTO notifications VALUES (?,?,?,?,?,?)", [
    id(),
    order.retailer_id,
    order.id,
    kind,
    message,
    now(),
  ]);
}
async function access(db, actor, oid, write = false) {
  const [o] = await db.all(
    "SELECT * FROM orders WHERE id=?" + (write ? lock(db) : ""),
    [oid],
  );
  ensure(o, "Order not found", 404);
  ensure(
    (["retailer", "receiver"].includes(actor.role)
      ? o.retailer_id
      : o.wholesaler_id) === actor.org_id,
    "Access denied",
    403,
  );
  return o;
}
export async function deliveryDefault(db, actor) {
  ensure(actor.role === "retailer", "Retailer role required", 403);
  const [row] = await db.all(
    "SELECT address FROM retailer_delivery_defaults WHERE retailer_id=?",
    [actor.org_id],
  );
  return { address: row?.address ?? "" };
}

export async function detail(db, actor, oid) {
  const o = await access(db, actor, oid);
  const items = await db.all(
    "SELECT oi.*, p.name,p.strength,p.formulation,p.pack_size,p.barcode FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?",
    [oid],
  );
  const reservations = await db.all(
    "SELECT r.*, b.batch_number,b.expiry FROM reservations r JOIN inventory i ON i.id=r.inventory_id JOIN batches b ON b.id=i.batch_id JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=?",
    [oid],
  );
  return {
    ...o,
    delivery_address:
      (
        await db.all(
          "SELECT address FROM order_delivery_addresses WHERE order_id=?",
          [oid],
        )
      )[0]?.address ?? null,
    instructions: JSON.parse(o.instructions),
    items,
    reservations,
    invoice:
      (await db.all("SELECT * FROM invoices WHERE order_id=?", [oid]))[0] ||
      null,
    parcel:
      (await db.all("SELECT * FROM parcels WHERE order_id=?", [oid]))[0] ||
      null,
    discrepancies: await db.all(
      "SELECT * FROM discrepancies WHERE order_id=?",
      [oid],
    ),
    events: await db.all(
      "SELECT * FROM packing_events WHERE order_id=? ORDER BY at",
      [oid],
    ),
    disputes: await db.all("SELECT * FROM disputes WHERE order_id=?", [oid]),
  };
}
export async function preview(db, wid, items) {
  const inv = await inventory(db, wid);
  return items.map((item) => {
    const rows = inv.filter((i) => i.product_id === item.product_id);
    const stock = rows.reduce((s, i) => s + available(i), 0);
    return {
      ...item,
      available: stock,
      supply: Math.min(stock, item.quantity),
      availability:
        stock >= item.quantity
          ? "available"
          : stock
            ? "partial"
            : "unavailable",
      price_paise: rows[0]?.price_paise ?? null,
    };
  });
}
export async function voiceReceipt(db, actor, oid) {
  return db.transaction(async (d) => {
    await access(d, actor, oid, true);
    return verifyVoiceEvents(d, oid);
  });
}
async function recordDraft(db, actor, oid, input) {
  const metadata = input.voice;
  const pack = getPack(metadata?.language_mode);
  await appendVoiceEvent(db, oid, actor.id, "transcript_captured", {
    raw_text: input.transcript,
    language_mode: pack?.id ?? null,
    source: metadata?.source ?? "pasted",
  });
  if (!pack) return;
  const products = await catalog(db);
  let draft = extractLocalized(input.transcript, products, pack);
  if (metadata.base_order_id) {
    const [base] = await db.all(
      "SELECT id FROM orders WHERE id=? AND retailer_id=? AND wholesaler_id=? AND status NOT IN ('cancelled','expired')",
      [metadata.base_order_id, actor.org_id, input.wholesaler_id],
    );
    ensure(base && base.id !== oid, "Reorder source is unavailable");
    const prior = await db.all(
      "SELECT product_id,requested AS quantity,unit FROM order_items WHERE order_id=?",
      [base.id],
    );
    draft = reorderDraft(input.transcript, products, pack, prior);
    ensure(draft, "Reorder source requires a spoken reorder request");
  }
  await appendVoiceEvent(db, oid, actor.id, "draft_extracted", {
    items: draft.items.map(
      ({ product_id, product_name, quantity, unit, evidence }) => ({
        product_id,
        product_name,
        quantity,
        unit,
        evidence,
      }),
    ),
    removals: draft.removals,
    ...(metadata.base_order_id && { previous_order: metadata.base_order_id }),
  });
  for (const line of draft.items)
    for (const event of line.corrections ?? [])
      await appendVoiceEvent(db, oid, actor.id, "correction_applied", {
        product_name: line.product_name,
        ...event,
      });
  for (const clarification of metadata.clarifications ?? []) {
    const source = draft.items.find(
      (line) =>
        line.clarification_source &&
        normalizeUnicode(line.clarification_source) ===
          normalizeUnicode(clarification.source),
    );
    const product =
      source &&
      localizedStrength(
        source.clarification_source,
        clarification.answer,
        products,
        pack,
      );
    if (product && input.items.some((line) => line.product_id === product.id))
      await appendVoiceEvent(db, oid, actor.id, "clarification_answered", {
        product_id: product.id,
        strength: product.strength,
        phrase: clarification.answer,
        question_source: source.evidence,
      });
  }
}
export async function confirm(db, actor, input) {
  return db.transaction(async (d) => {
    ensure(actor.role === "retailer", "Retailer confirmation required", 403);
    const digest = hash(input);
    const [old] = await d.all(
      "SELECT * FROM orders WHERE retailer_id=? AND idempotency_key=?",
      [actor.org_id, input.idempotency_key],
    );
    if (old) {
      ensure(
        old.request_hash === digest,
        "Idempotency key already used with different contents",
        409,
      );
      return old.id;
    }
    ensure(
      (
        await d.all(
          "SELECT id FROM organizations WHERE id=? AND kind='wholesaler'",
          [input.wholesaler_id],
        )
      ).length,
      "Unknown wholesaler",
    );
    const o = {
      id: `DP-${id()}`,
      retailer_id: actor.org_id,
      wholesaler_id: input.wholesaler_id,
    };
    await d.run("INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?)", [
      o.id,
      o.retailer_id,
      o.wholesaler_id,
      "reserved",
      input.transcript,
      input.delivery_preference || null,
      JSON.stringify(input.additional_instructions || []),
      input.idempotency_key,
      digest,
      now(),
      new Date(Date.now() + 24 * 3600000).toISOString(),
    ]);
    if (input.delivery_address) {
      await d.run(
        "INSERT INTO order_delivery_addresses (order_id,address) VALUES (?,?)",
        [o.id, input.delivery_address],
      );
      if (input.remember_delivery_address)
        await d.run(
          d.mysql
            ? "INSERT INTO retailer_delivery_defaults (retailer_id,address) VALUES (?,?) ON DUPLICATE KEY UPDATE address=?"
            : "INSERT INTO retailer_delivery_defaults (retailer_id,address) VALUES (?,?) ON CONFLICT(retailer_id) DO UPDATE SET address=?",
          [actor.org_id, input.delivery_address, input.delivery_address],
        );
    }
    await recordDraft(d, actor, o.id, input);
    await appendVoiceEvent(d, o.id, actor.id, "confirmed", {
      items: input.items,
    });
    const reservations = [];
    for (const item of input.items) {
      const [product] = await d.all("SELECT * FROM products WHERE id=?", [
        item.product_id,
      ]);
      ensure(product, "Unknown catalog product");
      ensure(
        product.unit === item.unit,
        "Unit differs from catalog; clarify explicitly",
      );
      const rows = await d.all(
        "SELECT i.*, b.expiry FROM inventory i JOIN batches b ON b.id=i.batch_id WHERE i.wholesaler_id=? AND b.product_id=? ORDER BY b.expiry,i.id" +
          lock(d),
        [o.wholesaler_id, item.product_id],
      );
      ensure(rows.length, "No supplier listing for this exact SKU");
      const count = Math.min(
        item.quantity,
        rows.reduce((s, i) => s + available(i), 0),
      );
      ensure(
        item.expected_available_quantity === undefined ||
          count === item.expected_available_quantity,
        "Stock changed. Review the updated availability before confirming.",
        409,
      );
      ensure(
        input.accept_partial || count === item.quantity,
        "Partial fulfilment requires explicit acceptance",
        409,
      );
      reservations.push({
        product_id: product.id,
        requested: item.quantity,
        reserved: count,
        unit: item.unit,
      });
      const iid = id();
      await d.run("INSERT INTO order_items VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", [
        iid,
        o.id,
        product.id,
        item.quantity,
        count,
        0,
        0,
        0,
        null,
        0,
        rows[0].price_paise,
        item.unit,
      ]);
      let remaining = count;
      for (const row of rows) {
        const q = Math.min(remaining, available(row));
        if (q) {
          await d.run(
            "UPDATE inventory SET reserved=reserved+?,updated_at=? WHERE id=?",
            [q, now(), row.id],
          );
          await d.run("INSERT INTO reservations VALUES (?,?,?,?,?,?)", [
            id(),
            iid,
            row.id,
            q,
            0,
            1,
          ]);
          await movement(d, actor, row.id, o.id, "reserve", q);
          remaining -= q;
        }
      }
      if (count < item.quantity) {
        await notify(
          d,
          o,
          "known_shortage",
          `${product.name}: ${count} of ${item.quantity} ${item.unit}s reserved. ${item.quantity - count} unavailable.`,
        );
        await d.run("INSERT INTO discrepancies VALUES (?,?,?,?,?,?,?,?)", [
          id(),
          o.id,
          null,
          "known_shortage",
          JSON.stringify({
            product_id: product.id,
            requested: item.quantity,
            reserved: count,
          }),
          "open",
          actor.id,
          now(),
        ]);
      }
    }
    await appendVoiceEvent(d, o.id, actor.id, "reserved", {
      items: reservations,
    });
    for (const row of reservations.filter(
      (line) => line.reserved < line.requested,
    ))
      await appendVoiceEvent(d, o.id, actor.id, "exception", {
        kind: "known_shortage",
        ...row,
      });
    await notify(
      d,
      o,
      "confirmation",
      "Retailer confirmed order; eligible inventory reserved.",
    );
    await audit(
      d,
      actor,
      "confirm",
      o.id,
      null,
      input,
      "Retailer reviewed exact SKU, unit and quantity",
    );
    return o.id;
  });
}
export async function cancel(db, actor, oid, expiry = false) {
  return db.transaction(async (d) => {
    const o = await access(d, actor, oid, true);
    ensure(
      ["reserved", "packing"].includes(o.status),
      "Only undispatched reservations can be released",
      409,
    );
    ensure(
      expiry || ["retailer", "admin"].includes(actor.role),
      "Not allowed",
      403,
    );
    const rs = await d.all(
      "SELECT r.* FROM reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=? AND r.active=1 ORDER BY r.inventory_id" +
        lock(d),
      [oid],
    );
    for (const r of rs) {
      await d.run(
        "UPDATE inventory SET reserved=reserved-?,updated_at=? WHERE id=?",
        [r.quantity, now(), r.inventory_id],
      );
      await d.run("UPDATE reservations SET active=0 WHERE id=?", [r.id]);
      await movement(d, actor, r.inventory_id, oid, "release", r.quantity);
    }
    await d.run("UPDATE orders SET status=? WHERE id=?", [
      expiry ? "expired" : "cancelled",
      oid,
    ]);
    await notify(
      d,
      o,
      expiry ? "expired" : "cancelled",
      "Order closed; unused reservations released.",
    );
    await appendVoiceEvent(d, oid, actor.id, expiry ? "expired" : "cancelled", {
      previous_status: o.status,
    });
    await audit(
      d,
      actor,
      expiry ? "expire" : "cancel",
      oid,
      o.status,
      expiry ? "expired" : "cancelled",
      "Reservation release",
    );
  });
}
export async function pack(db, actor, oid, input) {
  return db.transaction(async (d) => {
    ensure(
      ["packer", "admin"].includes(actor.role),
      "Warehouse role required",
      403,
    );
    const o = await access(d, actor, oid, true);
    ensure(
      ["reserved", "packing"].includes(o.status),
      "Order cannot be packed in this state",
      409,
    );
    ensure(
      o.expires_at > now(),
      "Reservation expired; cancel and reorder",
      409,
    );
    const [prior] = await d.all(
      "SELECT * FROM packing_events WHERE order_id=? AND event_key=?",
      [oid, input.event_key],
    );
    if (prior) {
      ensure(
        prior.payload === JSON.stringify(input),
        "Event key reused with different payload",
        409,
      );
      return;
    }
    const [item] = await d.all(
      "SELECT oi.*,p.barcode FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.id=? AND oi.order_id=?",
      [input.item_id, oid],
    );
    ensure(item, "Unknown order item");
    ensure(item.barcode === input.barcode, "Incorrect product barcode");
    const [r] = await d.all(
      "SELECT r.*,i.on_hand,i.reserved AS inventory_reserved,b.batch_number,b.expiry FROM reservations r JOIN inventory i ON i.id=r.inventory_id JOIN batches b ON b.id=i.batch_id WHERE r.id=? AND r.order_item_id=? AND r.active=1" +
        lock(d),
      [input.reservation_id, item.id],
    );
    ensure(r, "No active reservation for this item and batch");
    ensure(r.batch_number === input.batch_number, "Incorrect batch");
    ensure(
      r.expiry > new Date().toISOString().slice(0, 10),
      "Expired batch cannot be packed",
    );
    ensure(
      input.quantity <= r.quantity,
      "Packed quantity exceeds authorized reservation",
    );
    const shortage = r.quantity - input.quantity;
    ensure(
      !shortage || input.reason?.trim(),
      "Physical shortage requires a reason",
    );
    await d.run("UPDATE reservations SET packed=? WHERE id=?", [
      input.quantity,
      r.id,
    ]);
    const totals = await d.all(
      "SELECT packed FROM reservations WHERE order_item_id=? AND active=1",
      [item.id],
    );
    const packed = totals.reduce((s, x) => s + x.packed, 0);
    ensure(packed <= item.reserved, "Packing exceeds item reservation");
    await d.run("UPDATE order_items SET picked=?,packed=? WHERE id=?", [
      packed,
      packed,
      item.id,
    ]);
    if (shortage) {
      await d.run(
        "UPDATE inventory SET reserved=reserved-?,needs_reconciliation=1,updated_at=? WHERE id=?",
        [shortage, now(), r.inventory_id],
      );
      await d.run("UPDATE reservations SET quantity=? WHERE id=?", [
        input.quantity,
        r.id,
      ]);
      await d.run("UPDATE order_items SET reserved=reserved-? WHERE id=?", [
        shortage,
        item.id,
      ]);
      await movement(
        d,
        actor,
        r.inventory_id,
        oid,
        "release_shortage",
        shortage,
      );
      await d.run("INSERT INTO discrepancies VALUES (?,?,?,?,?,?,?,?)", [
        id(),
        oid,
        r.inventory_id,
        "physical_shortage",
        JSON.stringify({
          missing: shortage,
          found_for_order: input.quantity,
          reason: input.reason,
        }),
        "open",
        actor.id,
        now(),
      ]);
      await notify(
        d,
        o,
        "physical_shortage",
        `Order ${oid}: ${shortage} ${item.unit}s of ${item.product_id} could not be located and will not be billed. Inventory requires reconciliation.`,
      );
    }
    await d.run("INSERT INTO packing_events VALUES (?,?,?,?,?,?,?)", [
      id(),
      oid,
      item.id,
      input.event_key,
      JSON.stringify(input),
      actor.id,
      now(),
    ]);
    await d.run("UPDATE orders SET status='packing' WHERE id=?", [oid]);
    await appendVoiceEvent(d, oid, actor.id, "packed", {
      item_id: item.id,
      product_id: item.product_id,
      batch_number: input.batch_number,
      quantity: input.quantity,
      phrase: input.reason ?? null,
      voice: input.voice ?? null,
    });
    if (shortage)
      await appendVoiceEvent(d, oid, actor.id, "exception", {
        kind: "physical_shortage",
        item_id: item.id,
        product_id: item.product_id,
        quantity: shortage,
        phrase: input.reason,
      });
    await audit(
      d,
      actor,
      "pack",
      item.id,
      { packed: item.packed },
      { packed },
      input.reason || "Product and batch physically verified",
    );
  });
}
export async function finishPacking(db, actor, oid) {
  return db.transaction(async (d) => {
    ensure(
      ["admin", "packer"].includes(actor.role),
      "Warehouse role required",
      403,
    );
    const o = await access(d, actor, oid, true);
    ensure(
      ["reserved", "packing"].includes(o.status),
      "Packing cannot be finalized",
      409,
    );
    ensure(o.expires_at > now(), "Reservation expired", 409);
    const items = await d.all("SELECT * FROM order_items WHERE order_id=?", [
      oid,
    ]);
    ensure(
      items.some((i) => i.packed > 0),
      "Cannot dispatch an empty parcel",
    );
    for (const i of items)
      ensure(
        i.packed === i.picked &&
          i.picked === i.reserved &&
          i.reserved <= i.requested,
        "Verify every reservation or report a physical shortage before finishing",
      );
    await d.run("UPDATE orders SET status='packed' WHERE id=?", [oid]);
    await notify(
      d,
      o,
      "packed",
      "Packing verified. Invoice will include only physically packed goods.",
    );
    await appendVoiceEvent(d, oid, actor.id, "packing_finalized", {
      items: items.map(({ product_id, packed }) => ({ product_id, packed })),
    });
    await audit(
      d,
      actor,
      "finish_packing",
      oid,
      o.status,
      "packed",
      "All reserved quantities verified",
    );
  });
}
export async function invoice(db, actor, oid) {
  return db.transaction(async (d) => {
    ensure(actor.role === "admin", "Wholesaler administrator required", 403);
    const o = await access(d, actor, oid, true);
    ensure(o.status === "packed", "Invoice requires finalized packing", 409);
    const items = await d.all("SELECT * FROM order_items WHERE order_id=?", [
      oid,
    ]);
    const subtotal = items.reduce((s, i) => s + i.packed * i.price_paise, 0);
    ensure(
      Number.isSafeInteger(subtotal),
      "Invoice exceeds supported money range",
    );
    const iid = id();
    await d.run("INSERT INTO invoices VALUES (?,?,?,?,?,?)", [
      iid,
      oid,
      subtotal,
      0,
      subtotal,
      now(),
    ]);
    for (const i of items) {
      ensure(
        i.packed === i.picked && i.packed <= i.reserved,
        "Invalid packing chain",
      );
      await d.run("INSERT INTO invoice_items VALUES (?,?,?,?,?)", [
        id(),
        iid,
        i.id,
        i.packed,
        i.price_paise,
      ]);
      await d.run("UPDATE order_items SET billed=? WHERE id=?", [
        i.packed,
        i.id,
      ]);
    }
    await d.run("UPDATE orders SET status='invoiced' WHERE id=?", [oid]);
    await notify(
      d,
      o,
      "invoice",
      "Verified invoice generated from the finalized packing manifest.",
    );
    await appendVoiceEvent(d, oid, actor.id, "invoiced", {
      invoice_id: iid,
      subtotal_paise: subtotal,
      items: items.map(({ product_id, packed }) => ({
        product_id,
        billed: packed,
      })),
    });
    const [head] = await d.all(
      "SELECT head_hash FROM voice_receipt_heads WHERE order_id=?", [oid],
    );
    await d.run("INSERT INTO invoice_chain_anchors VALUES (?,?)", [iid, head.head_hash]);
    await audit(
      d,
      actor,
      "invoice",
      iid,
      null,
      { subtotal_paise: subtotal },
      "Packed goods only; demo tax rate zero",
    );
    return iid;
  });
}
export function reconcile(items, proposed) {
  return items
    .map((i) => ({
      item_id: i.id,
      requested: i.requested,
      reserved: i.reserved,
      picked: i.picked,
      packed: i.packed,
      billed: proposed
        ? (proposed.find((p) => p.item_id === i.id)?.quantity ?? null)
        : i.billed,
      received: i.received,
    }))
    .filter(
      (i) =>
        i.reserved > i.requested ||
        i.picked > i.reserved ||
        i.packed > i.picked ||
        i.billed !== i.packed ||
        (i.received !== null && i.received !== i.packed),
    );
}
export async function billingCheck(db, actor, oid, proposed) {
  return db.transaction(async (d) => {
    const o = await access(d, actor, oid, true);
    ensure(actor.role === "admin", "Admin required", 403);
    const items = await d.all("SELECT * FROM order_items WHERE order_id=?", [
      oid,
    ]);
    const unknown = proposed.filter(
      (p, index) =>
        !items.some((i) => i.id === p.item_id) ||
        proposed.findIndex((x) => x.item_id === p.item_id) !== index,
    );
    const errors = [
      ...reconcile(items, proposed),
      ...unknown.map((p) => ({
        ...p,
        error: "Unexpected or duplicate invoice line",
      })),
    ];
    if (errors.length) {
      await d.run("INSERT INTO discrepancies VALUES (?,?,?,?,?,?,?,?)", [
        id(),
        oid,
        null,
        "billing_mismatch",
        JSON.stringify(errors),
        "blocked",
        actor.id,
        now(),
      ]);
      await audit(
        d,
        actor,
        "reject_invoice_attempt",
        oid,
        null,
        errors,
        "Attempted billing differs from packed goods",
      );
    }
    return { accepted: !errors.length, errors, status: o.status };
  });
}
export async function dispatch(db, actor, oid) {
  return db.transaction(async (d) => {
    ensure(actor.role === "admin", "Admin required", 403);
    const o = await access(d, actor, oid, true);
    ensure(o.status === "invoiced", "Dispatch requires verified invoice", 409);
    const items = await d.all(
      "SELECT * FROM order_items WHERE order_id=? ORDER BY id",
      [oid],
    );
    ensure(
      !reconcile(items).length,
      "Invoice and packing quantities differ; dispatch blocked",
      409,
    );
    const [inv] = await d.all("SELECT * FROM invoices WHERE order_id=?", [oid]);
    const lines = await d.all(
      "SELECT * FROM invoice_items WHERE invoice_id=?",
      [inv.id],
    );
    ensure(
      lines.length === items.length &&
        items.every((i) =>
          lines.some(
            (l) =>
              l.order_item_id === i.id &&
              l.quantity === i.packed &&
              l.price_paise === i.price_paise,
          ),
        ),
      "Final invoice differs from manifest",
      409,
    );
    const expectedSubtotal = items.reduce(
      (sum, i) => sum + i.packed * i.price_paise,
      0,
    );
    ensure(
      inv.subtotal_paise === expectedSubtotal &&
        inv.total_paise === expectedSubtotal + inv.tax_paise,
      "Invoice totals differ from verified lines",
      409,
    );
    const [head] = await d.all(
      "SELECT head_hash FROM voice_receipt_heads WHERE order_id=?", [oid],
    );
    const manifest = items.map((i) => ({
      chain_head: head?.head_hash ?? null,
      item_id: i.id,
      product_id: i.product_id,
      quantity: i.packed,
      unit: i.unit,
    }));
    const parcel = id();
    await d.run("INSERT INTO parcels VALUES (?,?,?,?,?,?,?)", [
      parcel,
      oid,
      inv.id,
      1,
      JSON.stringify(manifest),
      hash(manifest),
      now(),
    ]);
    const rs = await d.all(
      "SELECT r.* FROM reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=? AND r.active=1 ORDER BY r.inventory_id" +
        lock(d),
      [oid],
    );
    for (const r of rs) {
      const [i] = await d.all("SELECT * FROM inventory WHERE id=?" + lock(d), [
        r.inventory_id,
      ]);
      ensure(
        i.on_hand - i.damaged - i.quarantined >= r.packed &&
          i.reserved >= r.quantity,
        "Stock changed; dispatch blocked",
        409,
      );
      await d.run(
        "UPDATE inventory SET on_hand=on_hand-?,reserved=reserved-?,updated_at=? WHERE id=?",
        [r.packed, r.quantity, now(), r.inventory_id],
      );
      await d.run("UPDATE reservations SET active=0 WHERE id=?", [r.id]);
      await movement(d, actor, r.inventory_id, oid, "dispatch", -r.packed);
    }
    await d.run("UPDATE orders SET status='dispatched' WHERE id=?", [oid]);
    await notify(
      d,
      o,
      "dispatch",
      "Parcel dispatched with a versioned verified manifest.",
    );
    await appendVoiceEvent(d, oid, actor.id, "dispatched", {
      parcel,
      manifest,
    });
    await audit(
      d,
      actor,
      "dispatch",
      oid,
      o.status,
      { parcel, manifest },
      "Invoice-to-parcel reconciliation passed",
    );
    return parcel;
  });
}
export async function receive(db, actor, oid, input) {
  return db.transaction(async (d) => {
    ensure(
      ["retailer", "receiver"].includes(actor.role),
      "Receiver role required",
      403,
    );
    const o = await access(d, actor, oid, true);
    ensure(
      o.status === "dispatched",
      "Only dispatched orders can be received",
      409,
    );
    const items = await d.all("SELECT * FROM order_items WHERE order_id=?", [
      oid,
    ]);
    ensure(
      input.items.length === items.length &&
        new Set(input.items.map((i) => i.item_id)).size === items.length,
      "Provide each manifest line exactly once",
    );
    const exceptions = [];
    for (const i of items) {
      const r = input.items.find((r) => r.item_id === i.id);
      ensure(r, "Missing receipt line");
      ensure(r.damaged <= r.quantity, "Damaged count exceeds received count");
      await d.run(
        "UPDATE order_items SET received=?,damaged_received=? WHERE id=?",
        [r.quantity, r.damaged, i.id],
      );
      if (r.quantity !== i.packed || r.damaged)
        exceptions.push({ item_id: i.id, packed: i.packed, ...r });
    }
    exceptions.push(...input.unexpected.map((u) => ({ unexpected: u })));
    if (exceptions.length) {
      const snapshot = await detail(d, actor, oid);
      await d.run("INSERT INTO disputes VALUES (?,?,?,?)", [
        id(),
        oid,
        JSON.stringify({
          original_order: snapshot,
          receipt: input,
          exceptions,
        }),
        now(),
      ]);
      await d.run("INSERT INTO discrepancies VALUES (?,?,?,?,?,?,?,?)", [
        id(),
        oid,
        null,
        "delivery",
        JSON.stringify(exceptions),
        "open",
        actor.id,
        now(),
      ]);
      await notify(
        d,
        o,
        "delivery_discrepancy",
        "Delivery discrepancy recorded with order, packing, invoice and receipt evidence.",
      );
    }
    await d.run("UPDATE orders SET status=? WHERE id=?", [
      exceptions.length ? "disputed" : "delivered",
      oid,
    ]);
    await notify(
      d,
      o,
      "delivery",
      "Delivery checklist confirmed by the receiver.",
    );
    await appendVoiceEvent(d, oid, actor.id, "received", {
      items: input.items.map((line) => ({
        ...line,
        product_id: items.find((item) => item.id === line.item_id).product_id,
      })),
      phrase: input.notes,
      voice: input.voice ?? null,
    });
    if (exceptions.length)
      await appendVoiceEvent(d, oid, actor.id, "dispute", {
        exceptions,
        phrase: input.notes,
      });
    await audit(
      d,
      actor,
      "receive",
      oid,
      null,
      input,
      "Physical receipt confirmation",
    );
  });
}
export async function adjust(db, actor, inventoryId, input) {
  return db.transaction(async (d) => {
    ensure(
      actor.role === "admin",
      "Only administrators approve stock adjustments",
      403,
    );
    const [i] = await d.all(
      "SELECT * FROM inventory WHERE id=? AND wholesaler_id=?" + lock(d),
      [inventoryId, actor.org_id],
    );
    ensure(i, "Inventory not found", 404);
    ensure(
      input.on_hand >= i.reserved + i.damaged + i.quarantined,
      "Adjustment would invalidate reservations or quarantined stock",
    );
    await d.run(
      "UPDATE inventory SET on_hand=?,needs_reconciliation=0,updated_at=? WHERE id=?",
      [input.on_hand, now(), inventoryId],
    );
    await movement(
      d,
      actor,
      inventoryId,
      null,
      "approved_adjustment",
      input.on_hand - i.on_hand,
    );
    await audit(
      d,
      actor,
      "adjust_inventory",
      inventoryId,
      i,
      input,
      input.reason,
    );
  });
}
export async function outstanding(db, actor) {
  ensure(actor.role === "retailer", "Retailer role required", 403);
  const rows = await db.all(
    "SELECT oi.*,p.name,p.strength,p.pack_size,o.wholesaler_id,o.status FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id WHERE o.retailer_id=? AND o.status NOT IN ('cancelled','expired')",
    [actor.org_id],
  );
  const all = await db.all(
    "SELECT i.*,b.product_id,b.expiry,o.name AS supplier FROM inventory i JOIN batches b ON b.id=i.batch_id JOIN organizations o ON o.id=i.wholesaler_id",
  );
  return rows
    .filter(
      (i) =>
        i.requested >
        (["reserved", "packing"].includes(i.status) ? i.reserved : i.packed),
    )
    .map((i) => ({
      ...i,
      outstanding:
        i.requested -
        (["reserved", "packing"].includes(i.status) ? i.reserved : i.packed),
      alternatives: Object.values(
        all
          .filter(
            (s) =>
              s.product_id === i.product_id &&
              s.wholesaler_id !== i.wholesaler_id &&
              available(s) > 0,
          )
          .reduce((a, s) => {
            const key = s.wholesaler_id;
            a[key] ??= {
              wholesaler_id: key,
              supplier: s.supplier,
              available: 0,
            };
            a[key].available += available(s);
            return a;
          }, {}),
      ),
    }));
}
