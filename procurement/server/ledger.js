import { detail, ensure } from "./service.js";
import { verifyVoiceEvents } from "./voice-receipts.js";

const stages = ["requested", "reserved", "packed", "billed", "received"];
export function ledgerLines(order, chain) {
  const initial = chain.status === "intact"
    ? chain.events.find(event => event.event_kind === "reserved")?.payload.items
    : null;
  const packingFinal = ["packed", "invoiced", "dispatched", "delivered", "disputed"].includes(order.status);
  return order.items.map(item => {
    const original = initial?.find(line => line.product_id === item.product_id);
    const gaps = {
      unavailable_at_order: original ? item.requested - original.reserved : null,
      short_at_packing: packingFinal && original ? original.reserved - item.packed : null,
      receipt_discrepancy: item.received === null ? null
        : Math.max(0, item.packed - item.received) + item.damaged_received,
      excess_received: item.received === null ? null : Math.max(0, item.received - item.packed),
    };
    const amounts = Object.fromEntries(stages.map(stage => [
      stage, item[stage] === null ? null : item[stage] * item.price_paise,
    ]));
    return {
      order_id: order.id, status: order.status, product_id: item.product_id,
      name: item.name, strength: item.strength, unit: item.unit,
      ...Object.fromEntries(stages.map(stage => [stage, item[stage]])),
      price_paise: item.price_paise, amounts, gaps,
      gap_amounts: Object.fromEntries(Object.entries(gaps).map(([stage, quantity]) =>
        [stage, quantity === null ? null : quantity * item.price_paise])),
      excluded_paise: packingFinal ? amounts.requested - amounts.packed : null,
      chain_status: chain.status,
    };
  });
}
export async function orderLedger(db, actor, orderId) {
  const order = await detail(db, actor, orderId);
  return { lines: ledgerLines(order, await verifyVoiceEvents(db, orderId)) };
}
export async function organizationLedger(db, actor) {
  ensure(actor.role === "admin", "Administrator role required", 403);
  const orders = await db.all("SELECT id FROM orders WHERE wholesaler_id=? ORDER BY created_at,id", [actor.org_id]);
  const lines = [];
  for (const order of orders) lines.push(...(await orderLedger(db, actor, order.id)).lines);
  const bySku = new Map();
  for (const line of lines) {
    const key = line.product_id + "/" + line.unit;
    if (!bySku.has(key)) bySku.set(key, {
      product_id: line.product_id, name: line.name, strength: line.strength, unit: line.unit,
      amounts: Object.fromEntries(stages.map(stage => [stage, 0])),
      quantities: Object.fromEntries(stages.map(stage => [stage, 0])),
      gaps: Object.fromEntries(Object.keys(line.gaps).map(stage => [stage, 0])),
      gap_amounts: Object.fromEntries(Object.keys(line.gaps).map(stage => [stage, 0])),
      pending_gaps: Object.fromEntries(Object.keys(line.gaps).map(stage => [stage, 0])),
      pending_receipts: 0,
    });
    const row = bySku.get(key);
    for (const stage of stages) {
      row.amounts[stage] += line.amounts[stage] ?? 0;
      row.quantities[stage] += line[stage] ?? 0;
    }
    for (const stage of Object.keys(line.gaps)) {
      row.gaps[stage] += line.gaps[stage] ?? 0;
      row.gap_amounts[stage] += line.gap_amounts[stage] ?? 0;
      if (line.gaps[stage] === null) row.pending_gaps[stage]++;
    }
    if (line.received === null) row.pending_receipts++;
  }
  return { lines, summary: [...bySku.values()] };
}
