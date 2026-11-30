import { lock } from "./db.js";
import {
  id,
  now,
  hash,
  ensure,
  catalog,
  inventory,
  available,
  audit,
} from "./service.js";
import { appendVoiceEvent } from "./voice-receipts.js";
import { notificationText } from "../shared/localization.js";

export function publicActor(user) {
  const role = ["admin", "packer", "distributor"].includes(user.role)
    ? "distributor"
    : ["retailer", "receiver"].includes(user.role)
      ? "retailer"
      : null;
  ensure(role, "Unsupported role", 403);
  return { id: user.id, org_id: user.org_id, email: user.email, role };
}
export const role = (actor, value) =>
  ensure(actor.role === value, `${value} role required`, 403);
const active = ["awaiting_distributor", "awaiting_acceptance", "confirmed"];
export async function orderAccess(d, actor, oid, write = false) {
  const [order] = await d.all(
    "SELECT * FROM orders WHERE id=?" + (write ? lock(d) : ""),
    [oid],
  );
  ensure(order, "Order not found", 404);
  ensure(
    (actor.role === "retailer" ? order.retailer_id : order.wholesaler_id) ===
      actor.org_id,
    "Access denied",
    403,
  );
  return order;
}
const state = async (d, oid, write = false) => {
  const [row] = await d.all(
    "SELECT * FROM commercial_order_state WHERE order_id=?" +
      (write ? lock(d) : ""),
    [oid],
  );
  ensure(row, "Historical order: read-only in the current workflow", 409);
  return row;
};
async function version(d, oid, number) {
  const [row] = await d.all(
    "SELECT snapshot FROM commercial_versions WHERE order_id=? AND version=?",
    [oid, number],
  );
  ensure(row, "Commercial version unavailable", 409);
  return JSON.parse(row.snapshot);
}
function safeTotal(items, field = "proposed") {
  const total = items.reduce(
    (sum, item) => sum + item[field] * item.price_paise,
    0,
  );
  ensure(
    Number.isSafeInteger(total) && total >= 0,
    "Amount exceeds safe integer range",
  );
  return total;
}
async function emit(d, actor, order, key, snapshot, target) {
  const nid = id();
  const parameters = {
    version: snapshot.version,
    items: snapshot.items,
    total_paise: snapshot.total_paise,
  };
  await d.run(
    "INSERT INTO notifications (id,org_id,order_id,kind,message,at) VALUES (?,?,?,?,?,?)",
    [
      nid,
      target,
      order.id,
      key,
      notificationText("en", key, parameters),
      now(),
    ],
  );
  await d.run("INSERT INTO notification_events VALUES (?,?,?)", [
    nid,
    key,
    JSON.stringify(parameters),
  ]);
  await appendVoiceEvent(d, order.id, actor.id, key, parameters);
}
async function record(d, actor, order, snapshot, accepted, status) {
  await d.run("INSERT INTO commercial_versions VALUES (?,?,?,?,?)", [
    order.id,
    snapshot.version,
    JSON.stringify(snapshot),
    actor.id,
    now(),
  ]);
  await d.run(
    "UPDATE commercial_order_state SET version=?,accepted_version=?,updated_at=? WHERE order_id=?",
    [snapshot.version, accepted, now(), order.id],
  );
  await d.run("UPDATE orders SET status=? WHERE id=?", [status, order.id]);
}
async function requestOnce(d, order, key, payload) {
  const digest = hash(payload);
  const [old] = await d.all(
    "SELECT request_hash FROM commercial_requests WHERE order_id=? AND request_key=?",
    [order.id, key],
  );
  if (old) {
    ensure(
      old.request_hash === digest,
      "Idempotency key reused with different contents",
      409,
    );
    return false;
  }
  await d.run("INSERT INTO commercial_requests VALUES (?,?,?)", [
    order.id,
    key,
    digest,
  ]);
  return true;
}
async function release(d, actor, order) {
  const rows = await d.all(
    "SELECT r.* FROM reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=? AND r.active=1 ORDER BY r.inventory_id" +
      lock(d),
    [order.id],
  );
  for (const row of rows) {
    const [inventoryRow] = await d.all(
      "SELECT id,reserved FROM inventory WHERE id=?" + lock(d),
      [row.inventory_id],
    );
    ensure(
      inventoryRow && inventoryRow.reserved >= row.quantity,
      "Reservation accounting mismatch",
      409,
    );
    await d.run(
      "UPDATE inventory SET reserved=reserved-?,updated_at=? WHERE id=? AND reserved>=?",
      [row.quantity, now(), row.inventory_id, row.quantity],
    );
    await d.run("UPDATE reservations SET active=0 WHERE id=?", [row.id]);
    await d.run("INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?)", [
      id(),
      row.inventory_id,
      order.id,
      "release",
      row.quantity,
      actor.id,
      now(),
    ]);
  }
  await d.run("UPDATE order_items SET reserved=0 WHERE order_id=?", [order.id]);
}
async function reserve(d, actor, order, items) {
  for (const item of [...items].sort((a, b) =>
    a.product_id.localeCompare(b.product_id),
  )) {
    const rows = await d.all(
      "SELECT i.*,b.expiry FROM inventory i JOIN batches b ON b.id=i.batch_id WHERE i.wholesaler_id=? AND b.product_id=? ORDER BY b.expiry,i.id" +
        lock(d),
      [order.wholesaler_id, item.product_id],
    );
    ensure(
      rows.reduce((sum, row) => sum + available(row), 0) >= item.proposed,
      "Stock changed. Review availability again.",
      409,
    );
    const [line] = await d.all(
      "SELECT id FROM order_items WHERE order_id=? AND product_id=?",
      [order.id, item.product_id],
    );
    let remaining = item.proposed;
    for (const row of rows) {
      const count = Math.min(remaining, available(row));
      if (!count) continue;
      await d.run(
        "UPDATE inventory SET reserved=reserved+?,updated_at=? WHERE id=?",
        [count, now(), row.id],
      );
      await d.run("INSERT INTO reservations VALUES (?,?,?,?,?,?)", [
        id(),
        line.id,
        row.id,
        count,
        0,
        1,
      ]);
      await d.run("INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?)", [
        id(),
        row.id,
        order.id,
        "reserve",
        count,
        actor.id,
        now(),
      ]);
      remaining -= count;
    }
    await d.run("UPDATE order_items SET reserved=?,price_paise=? WHERE id=?", [
      item.proposed,
      item.price_paise,
      line.id,
    ]);
  }
}
async function coverage(d, source, product, except = "") {
  const linked = await d.all(
    "SELECT l.order_id,o.status,oi.requested,oi.reserved,oi.billed FROM alternative_order_links l JOIN orders o ON o.id=l.order_id JOIN order_items oi ON oi.order_id=o.id AND oi.product_id=l.product_id WHERE l.source_order_id=? AND l.product_id=? AND l.order_id<>?",
    [source, product, except],
  );
  const pending = linked
    .filter((o) =>
      ["awaiting_distributor", "awaiting_acceptance"].includes(o.status),
    )
    .reduce((n, o) => n + o.requested, 0);
  const accepted = linked
    .filter((o) => ["confirmed", "dispatched", "delivered"].includes(o.status))
    .reduce(
      (n, o) => n + (o.status === "confirmed" ? o.reserved : o.billed),
      0,
    );
  return { pending, accepted };
}
export async function submit(db, actor, input) {
  role(actor, "retailer");
  return db.transaction(async (d) => {
    // Lock the retailer first: simultaneous submissions with the same key serialize.
    await d.all("SELECT id FROM organizations WHERE id=?" + lock(d), [
      actor.org_id,
    ]);
    const digest = hash(input);
    const [old] = await d.all(
      "SELECT id,request_hash FROM orders WHERE retailer_id=? AND idempotency_key=?",
      [actor.org_id, input.idempotency_key],
    );
    if (old) {
      ensure(
        old.request_hash === digest,
        "Idempotency key reused with different contents",
        409,
      );
      return old.id;
    }
    const [supplier] = await d.all(
      "SELECT id FROM organizations WHERE id=? AND kind='wholesaler'",
      [input.wholesaler_id],
    );
    ensure(supplier, "Unknown distributor");
    const products = await catalog(d);
    const stock = await inventory(d, supplier.id);
    let source;
    if (input.source_order_id) {
      source = await orderAccess(d, actor, input.source_order_id, true);
      ensure(
        source.wholesaler_id !== supplier.id,
        "Choose a different distributor",
      );
      ensure(
        ["confirmed", "dispatched", "delivered"].includes(source.status),
        "Original shortage is not confirmed",
        409,
      );
      ensure(
        !(
          await d.all(
            "SELECT order_id FROM alternative_order_links WHERE order_id=?",
            [source.id],
          )
        ).length,
        "Use the original order for shortage sourcing",
      );
    }
    const items = [];
    for (const line of input.items) {
      const product = products.find((p) => p.id === line.product_id);
      ensure(
        product && product.unit === line.unit,
        "Choose an exact catalog SKU and sale unit",
      );
      const listings = stock.filter((i) => i.product_id === line.product_id);
      ensure(listings.length, "Distributor does not list this exact SKU");
      ensure(
        line.price_paise === Number(listings[0].price_paise),
        "Price changed. Review current listed price.",
        409,
      );
      if (source) {
        const [original] = await d.all(
          "SELECT requested,reserved,billed FROM order_items WHERE order_id=? AND product_id=?",
          [source.id, line.product_id],
        );
        ensure(original, "SKU is not on the source order");
        const covered = await coverage(d, source.id, line.product_id);
        const supplied =
          source.status === "confirmed" ? original.reserved : original.billed;
        ensure(
          line.quantity <=
            original.requested - supplied - covered.pending - covered.accepted,
          "Shortage already covered by pending or accepted orders",
          409,
        );
      }
      items.push({
        product_id: product.id,
        name: product.name,
        strength: product.strength,
        formulation: product.formulation,
        pack_size: product.pack_size,
        sku: product.barcode,
        unit: product.unit,
        requested: line.quantity,
        proposed: line.quantity,
        shortage: 0,
        price_paise: line.price_paise,
      });
    }
    const oid = `DP-${id()}`;
    await d.run("INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?)", [
      oid,
      actor.org_id,
      supplier.id,
      "awaiting_distributor",
      input.transcript,
      input.delivery_address || null,
      JSON.stringify(input.notes ? [input.notes] : []),
      input.idempotency_key,
      digest,
      now(),
      new Date(Date.now() + 86400000).toISOString(),
    ]);
    const order = {
      id: oid,
      retailer_id: actor.org_id,
      wholesaler_id: supplier.id,
    };
    await d.run("INSERT INTO commercial_order_state VALUES (?,?,?,?)", [
      oid,
      1,
      null,
      now(),
    ]);
    for (const item of items) {
      await d.run("INSERT INTO order_items VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", [
        id(),
        oid,
        item.product_id,
        item.requested,
        0,
        0,
        0,
        0,
        null,
        0,
        item.price_paise,
        item.unit,
      ]);
      if (source)
        await d.run("INSERT INTO alternative_order_links VALUES (?,?,?)", [
          oid,
          source.id,
          item.product_id,
        ]);
    }
    const snapshot = {
      version: 1,
      items,
      total_paise: safeTotal(items),
      tax_paise: 0,
      terms: input.delivery_address || "",
    };
    await record(d, actor, order, snapshot, null, "awaiting_distributor");
    await appendVoiceEvent(d, oid, actor.id, "transcript_captured", {
      raw_text: input.transcript,
      source: input.source,
      language_mode: input.language_mode,
    });
    await emit(d, actor, order, "new_order_received", snapshot, supplier.id);
    await emit(d, actor, order, "order_submitted", snapshot, actor.org_id);
    await audit(
      d,
      actor,
      "submit",
      oid,
      null,
      snapshot,
      "Retailer reviewed exact SKU, quantities, units and listed prices",
    );
    return oid;
  });
}
export async function propose(db, actor, oid, input) {
  role(actor, "distributor");
  return db.transaction(async (d) => {
    const order = await orderAccess(d, actor, oid, true);
    if (!(await requestOnce(d, order, input.idempotency_key, input))) return;
    const current = await state(d, oid, true);
    ensure(
      active.includes(order.status),
      "Order cannot be revised after dispatch or closure",
      409,
    );
    ensure(
      input.version === current.version,
      "Stale order version; refresh before proposing",
      409,
    );
    const old = await version(d, oid, current.version);
    ensure(
      input.items.length === old.items.length,
      "Review every requested SKU",
    );
    const items = old.items.map((item) => {
      const line = input.items.find((l) => l.product_id === item.product_id);
      ensure(
        line && line.quantity <= item.requested,
        "Proposal must preserve requested SKU and cannot exceed requested quantity",
      );
      return {
        ...item,
        proposed: line.quantity,
        shortage: item.requested - line.quantity,
        price_paise: line.price_paise,
      };
    });
    ensure(
      items.some((item) => item.proposed > 0),
      "Reject the order if no quantities can be supplied",
    );
    // A root order cannot reclaim quantities already sourced from another distributor.
    for (const item of items) {
      const covered = await coverage(d, oid, item.product_id);
      ensure(
        item.proposed + covered.pending + covered.accepted <= item.requested,
        "Alternative orders already cover this shortage",
        409,
      );
    }
    await release(d, actor, order);
    await reserve(d, actor, order, items);
    const initial = await version(d, oid, 1);
    const exactInitial =
      current.version === 1 &&
      items.every((item) => {
        const requested = initial.items.find(
          (i) => i.product_id === item.product_id,
        );
        return (
          item.proposed === requested.requested &&
          item.price_paise === requested.price_paise
        );
      });
    const snapshot = {
      ...old,
      version: current.version + 1,
      items,
      total_paise: safeTotal(items),
    };
    await record(
      d,
      actor,
      order,
      snapshot,
      exactInitial ? snapshot.version : null,
      exactInitial ? "confirmed" : "awaiting_acceptance",
    );
    if (input.transcript)
      await appendVoiceEvent(d, oid, actor.id, "distributor_utterance", {
        raw_text: input.transcript,
        language_mode: input.language_mode,
        source: input.source,
      });
    await emit(
      d,
      actor,
      order,
      exactInitial
        ? "order_confirmed"
        : items.some((i) => i.shortage)
          ? "partial_confirmation"
          : "revised_order",
      snapshot,
      order.retailer_id,
    );
    await audit(
      d,
      actor,
      "proposal",
      oid,
      old,
      snapshot,
      "Database stock checked and reserved; no physical verification claimed",
    );
  });
}
export async function transition(db, actor, oid, action, input) {
  role(
    actor,
    ["dispatch", "reject"].includes(action) ? "distributor" : "retailer",
  );
  return db.transaction(async (d) => {
    const order = await orderAccess(d, actor, oid, true);
    if (
      !(await requestOnce(d, order, input.idempotency_key, {
        ...input,
        action,
      }))
    )
      return;
    const current = await state(d, oid, true);
    ensure(
      current.version === input.version,
      "Stale order version; refresh before accepting",
      409,
    );
    const snapshot = await version(d, oid, current.version);
    let status, event;
    if (action === "accept") {
      ensure(
        order.status === "awaiting_acceptance",
        "No proposal awaiting acceptance",
        409,
      );
      status = "confirmed";
      event = "order_accepted";
      await d.run(
        "UPDATE commercial_order_state SET accepted_version=?,updated_at=? WHERE order_id=?",
        [current.version, now(), oid],
      );
    } else if (["cancel", "reject"].includes(action)) {
      ensure(
        active.includes(order.status),
        "Cannot cancel or reject a dispatched or closed order",
        409,
      );
      await release(d, actor, order);
      status = action === "cancel" ? "cancelled" : "rejected";
      event = action === "cancel" ? "order_cancelled" : "order_rejected";
    } else if (action === "dispatch") {
      ensure(
        order.status === "confirmed" &&
          current.accepted_version === current.version,
        "Current version must be accepted before dispatch",
        409,
      );
      const rows = await d.all(
        "SELECT r.*,i.on_hand,i.reserved,i.damaged,i.quarantined,i.needs_reconciliation,b.expiry FROM reservations r JOIN inventory i ON i.id=r.inventory_id JOIN batches b ON b.id=i.batch_id JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=? AND r.active=1 ORDER BY i.id" +
          lock(d),
        [oid],
      );
      for (const item of snapshot.items) {
        const [line] = await d.all(
          "SELECT id FROM order_items WHERE order_id=? AND product_id=?",
          [oid, item.product_id],
        );
        ensure(
          rows
            .filter((r) => r.order_item_id === line.id)
            .reduce((n, r) => n + r.quantity, 0) === item.proposed,
          "Reservation does not match accepted version",
          409,
        );
      }
      for (const row of rows) {
        ensure(
          !row.needs_reconciliation &&
            row.expiry > now().slice(0, 10) &&
            row.reserved >= row.quantity &&
            row.on_hand - row.damaged - row.quarantined >= row.reserved,
          "Reservation stock is no longer eligible",
          409,
        );
        await d.run(
          "UPDATE inventory SET on_hand=on_hand-?,reserved=reserved-?,updated_at=? WHERE id=?",
          [row.quantity, row.quantity, now(), row.inventory_id],
        );
        await d.run("UPDATE reservations SET active=0 WHERE id=?", [row.id]);
        await d.run("INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?)", [
          id(),
          row.inventory_id,
          oid,
          "dispatch",
          row.quantity,
          actor.id,
          now(),
        ]);
      }
      await d.run(
        "UPDATE order_items SET billed=reserved,reserved=0 WHERE order_id=?",
        [oid],
      );
      status = "dispatched";
      event = "order_dispatched";
    } else {
      ensure(
        action === "deliver" && order.status === "dispatched",
        "Delivery requires a dispatched order",
        409,
      );
      await d.run("UPDATE order_items SET received=billed WHERE order_id=?", [
        oid,
      ]);
      status = "delivered";
      event = "order_delivered";
    }
    await d.run("UPDATE orders SET status=? WHERE id=?", [status, oid]);
    await d.run(
      "UPDATE commercial_order_state SET updated_at=? WHERE order_id=?",
      [now(), oid],
    );
    await emit(
      d,
      actor,
      order,
      event,
      snapshot,
      actor.role === "retailer" ? order.wholesaler_id : order.retailer_id,
    );
    await audit(
      d,
      actor,
      action,
      oid,
      { status: order.status, version: current.version },
      { status, version: current.version },
      "Authorized version-bound commercial transition",
    );
  });
}
export async function detail(db, actor, oid) {
  const order = await orderAccess(db, actor, oid);
  const [current] = await db.all(
    "SELECT * FROM commercial_order_state WHERE order_id=?",
    [oid],
  );
  const history = await db.all(
    "SELECT version,snapshot,actor_id,at FROM commercial_versions WHERE order_id=? ORDER BY version",
    [oid],
  );
  const parties = await db.all(
    "SELECT id,name FROM organizations WHERE id IN (?,?)",
    [order.retailer_id, order.wholesaler_id],
  );
  if (!current)
    return {
      ...order,
      historical: true,
      items: await db.all(
        "SELECT oi.*,p.name,p.strength,p.pack_size,p.barcode AS sku FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE order_id=?",
        [oid],
      ),
      parties,
    };
  const snapshot = JSON.parse(history.at(-1).snapshot);
  return {
    ...order,
    ...current,
    ...snapshot,
    accepted_version: current.accepted_version,
    parties,
    history: history.map((v) => ({ ...v, snapshot: JSON.parse(v.snapshot) })),
    instructions: JSON.parse(order.instructions),
  };
}
export async function list(db, actor) {
  return db.all(
    `SELECT o.*,s.version,s.accepted_version,s.updated_at FROM orders o LEFT JOIN commercial_order_state s ON s.order_id=o.id WHERE o.${actor.role === "retailer" ? "retailer_id" : "wholesaler_id"}=? ORDER BY o.created_at DESC,o.id`,
    [actor.org_id],
  );
}
export async function shortages(db, actor) {
  role(actor, "retailer");
  const orders = await db.all(
    "SELECT o.* FROM orders o JOIN commercial_order_state s ON s.order_id=o.id WHERE o.retailer_id=? AND o.status IN ('confirmed','dispatched','delivered') AND NOT EXISTS (SELECT 1 FROM alternative_order_links l WHERE l.order_id=o.id)",
    [actor.org_id],
  );
  const result = [];
  for (const order of orders) {
    const snapshot = await detail(db, actor, order.id);
    for (const item of snapshot.items.filter((i) => i.shortage > 0)) {
      const covered = await coverage(db, order.id, item.product_id);
      const suppliers = await db.all(
        "SELECT id,name FROM organizations WHERE kind='wholesaler' AND id<>?",
        [order.wholesaler_id],
      );
      const alternatives = [];
      for (const supplier of suppliers) {
        const rows = (await inventory(db, supplier.id)).filter(
          (row) => row.product_id === item.product_id,
        );
        const count = rows.reduce((n, row) => n + available(row), 0);
        if (count)
          alternatives.push({
            ...supplier,
            available: count,
            price_paise: Number(rows[0].price_paise),
          });
      }
      result.push({
        ...item,
        source_order_id: order.id,
        original_distributor: order.wholesaler_id,
        pending: covered.pending,
        accepted: covered.accepted,
        unresolved: Math.max(
          0,
          item.shortage - covered.pending - covered.accepted,
        ),
        alternatives,
      });
    }
  }
  return result;
}
