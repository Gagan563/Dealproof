import * as C from "./commercial.js";
import * as S from "./service.js";
import { verifyVoiceEvents } from "./voice-receipts.js";
import { notificationText } from "../shared/localization.js";
import { formatMoney } from "../shared/money.js";

const MS_PER_DAY = 86400000;

function safeJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function utcDaysBetween(targetIsoDate, baseIsoDate) {
  const target = Date.parse(`${targetIsoDate}T00:00:00Z`);
  const base = Date.parse(`${baseIsoDate}T00:00:00Z`);
  if (!Number.isFinite(target) || !Number.isFinite(base)) return 0;
  return Math.round((target - base) / MS_PER_DAY);
}

/**
 * Compute organization-scoped voice adoption, language diversity, and receipt-chain metrics.
 */
export async function voiceStats(db, actor) {
  const scopeColumn = actor.role === "retailer" ? "retailer_id" : "wholesaler_id";
  const events = await db.all(
    `SELECT vre.order_id, vre.event_kind, vre.payload
     FROM voice_receipt_events vre
     JOIN orders o ON o.id = vre.order_id
     WHERE vre.event_kind IN ('transcript_captured', 'distributor_utterance')
       AND o.${scopeColumn} = ?`,
    [actor.org_id],
  );

  const bySource = {
    "wispr-desktop": 0,
    "browser-mic": 0,
    typed: 0,
    pasted: 0,
    "sample-phrase": 0,
  };
  const byLanguage = {};
  let capturedOrders = 0;
  let multilingualOrders = 0;
  let distributorVoiceAdjustments = 0;

  for (const row of events) {
    const payload = safeJson(row.payload);
    if (!payload) continue;
    const isVoice = payload.source === "wispr-desktop" || payload.source === "browser-mic";
    if (row.event_kind === "transcript_captured") {
      capturedOrders++;
      if (payload.source && bySource[payload.source] !== undefined) {
        bySource[payload.source]++;
      }
      if (payload.language_mode) {
        byLanguage[payload.language_mode] = (byLanguage[payload.language_mode] || 0) + 1;
        if (payload.language_mode !== "en") multilingualOrders++;
      }
    } else if (row.event_kind === "distributor_utterance" && isVoice) {
      distributorVoiceAdjustments++;
    }
  }

  const totalVoiceOrders = bySource["wispr-desktop"] + bySource["browser-mic"];
  const statusRows = await db.all(
    `SELECT status, COUNT(*) AS count
     FROM orders
     WHERE ${scopeColumn} = ?
     GROUP BY status`,
    [actor.org_id],
  );
  const statusCounts = Object.fromEntries(
    statusRows.map((row) => [row.status, Number(row.count)]),
  );
  const totalOrders = statusRows.reduce((sum, row) => sum + Number(row.count), 0);

  const [chainRow] = await db.all(
    `SELECT COUNT(*) AS count
     FROM voice_receipt_heads vrh
     JOIN orders o ON o.id = vrh.order_id
     WHERE o.${scopeColumn} = ?`,
    [actor.org_id],
  );
  const recentOrders = await db.all(
    `SELECT id, status, created_at
     FROM orders
     WHERE ${scopeColumn} = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 10`,
    [actor.org_id],
  );

  const voicePercentage = capturedOrders
    ? Math.round((totalVoiceOrders / capturedOrders) * 100)
    : 0;

  return {
    org_id: actor.org_id,
    role: actor.role,
    total_orders: totalOrders,
    captured_orders: capturedOrders,
    voice_orders: totalVoiceOrders,
    voice_percentage: voicePercentage,
    distributor_voice_adjustments: distributorVoiceAdjustments,
    multilingual_orders: multilingualOrders,
    hash_chained_orders: Number(chainRow?.count ?? 0),
    input_sources: bySource,
    languages_used: byLanguage,
    order_statuses: statusCounts,
    recent_orders: recentOrders,
    insight:
      totalVoiceOrders > 0
        ? `${totalVoiceOrders} of ${capturedOrders} captured orders placed by voice (${voicePercentage}%), with ${multilingualOrders} multilingual order(s).`
        : "Voice ordering is ready. Dictate via Wispr Flow or browser microphone in English, Hindi, Hinglish, or Kannada.",
  };
}

/**
 * Analyze retailer order patterns and enrich each suggestion with live distributor stock.
 */
export async function reorderSuggestions(db, actor) {
  C.role(actor, "retailer");
  const history = await db.all(
    `SELECT oi.product_id, p.name, p.strength, p.formulation, p.pack_size,
            oi.unit, oi.requested, oi.price_paise, o.wholesaler_id,
            o.created_at, o.status, org.name AS wholesaler_name
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN products p ON p.id = oi.product_id
     JOIN organizations org ON org.id = o.wholesaler_id
     WHERE o.retailer_id = ? AND o.status IN ('confirmed', 'dispatched', 'delivered')
     ORDER BY o.created_at DESC, o.id DESC`,
    [actor.org_id],
  );

  if (!history.length) {
    return {
      suggestions: [],
      total_products_ordered: 0,
      message: "Place and confirm an order to unlock smart reorder suggestions.",
    };
  }

  // Load current inventory once so we can report live availability & fallbacks cleanly.
  const inventoryRows = await db.all(
    `SELECT i.wholesaler_id, org.name AS wholesaler_name, b.product_id,
            i.on_hand, i.reserved, i.damaged, i.quarantined, i.needs_reconciliation,
            b.expiry, i.price_paise
     FROM inventory i
     JOIN batches b ON b.id = i.batch_id
     JOIN organizations org ON org.id = i.wholesaler_id`,
  );
  const stockByProduct = new Map();
  for (const row of inventoryRows) {
    if (!stockByProduct.has(row.product_id)) stockByProduct.set(row.product_id, new Map());
    const byWholesaler = stockByProduct.get(row.product_id);
    if (!byWholesaler.has(row.wholesaler_id)) {
      byWholesaler.set(row.wholesaler_id, {
        wholesaler_id: row.wholesaler_id,
        wholesaler_name: row.wholesaler_name,
        available: 0,
        price_paise: Number(row.price_paise),
      });
    }
    byWholesaler.get(row.wholesaler_id).available += S.available(row);
  }

  const products = new Map();
  for (const row of history) {
    if (!products.has(row.product_id)) {
      products.set(row.product_id, {
        product_id: row.product_id,
        name: row.name,
        strength: row.strength,
        formulation: row.formulation,
        pack_size: row.pack_size,
        unit: row.unit,
        orders: [],
      });
    }
    products.get(row.product_id).orders.push({
      quantity: Number(row.requested),
      price_paise: Number(row.price_paise),
      wholesaler_id: row.wholesaler_id,
      wholesaler_name: row.wholesaler_name,
      created_at: row.created_at,
      status: row.status,
    });
  }

  const nowMs = Date.now();
  const suggestions = [];
  for (const [, product] of products) {
    const orderCount = product.orders.length;
    const totalQty = product.orders.reduce((sum, entry) => sum + entry.quantity, 0);
    const avgQuantity = Math.max(1, Math.round(totalQty / orderCount));
    const lastOrder = product.orders[0];
    const daysSinceLastOrder = Math.max(
      0,
      Math.round((nowMs - new Date(lastOrder.created_at).getTime()) / MS_PER_DAY),
    );

    let avgIntervalDays = null;
    if (orderCount >= 2) {
      const timestamps = product.orders.map((entry) => new Date(entry.created_at).getTime());
      const intervals = [];
      for (let i = 0; i < timestamps.length - 1; i++) {
        intervals.push(Math.max(0, Math.round((timestamps[i] - timestamps[i + 1]) / MS_PER_DAY)));
      }
      avgIntervalDays = Math.round(
        intervals.reduce((sum, days) => sum + days, 0) / intervals.length,
      );
    }

    const urgency =
      avgIntervalDays !== null && avgIntervalDays >= 1
        ? daysSinceLastOrder >= avgIntervalDays
          ? "overdue"
          : daysSinceLastOrder >= avgIntervalDays * 0.8
            ? "due_soon"
            : "on_track"
        : "on_track";

    const byWholesaler = stockByProduct.get(product.product_id);
    const primaryStock = byWholesaler?.get(lastOrder.wholesaler_id);
    const primaryAvailable = primaryStock?.available ?? 0;

    let bestAlternative = null;
    if (primaryAvailable < avgQuantity && byWholesaler) {
      bestAlternative =
        [...byWholesaler.values()]
          .filter((entry) => entry.wholesaler_id !== lastOrder.wholesaler_id && entry.available > 0)
          .sort((a, b) => b.available - a.available || a.price_paise - b.price_paise)[0] ?? null;
    }

    const label = [product.name, product.strength].filter(Boolean).join(" ");
    suggestions.push({
      product_id: product.product_id,
      name: product.name,
      strength: product.strength,
      pack_size: product.pack_size,
      unit: product.unit,
      order_count: orderCount,
      avg_quantity: avgQuantity,
      last_quantity: lastOrder.quantity,
      last_price_paise: lastOrder.price_paise,
      last_wholesaler_id: lastOrder.wholesaler_id,
      last_wholesaler: lastOrder.wholesaler_name,
      last_wholesaler_available: primaryAvailable,
      last_wholesaler_price_paise: primaryStock?.price_paise ?? null,
      best_alternative: bestAlternative,
      days_since_last_order: daysSinceLastOrder,
      avg_interval_days: avgIntervalDays,
      urgency,
      suggested_quantity: avgQuantity,
      suggested_text: `${label}, ${avgQuantity} ${product.unit}`,
    });
  }

  const priority = { overdue: 0, due_soon: 1, on_track: 2 };
  suggestions.sort(
    (a, b) => priority[a.urgency] - priority[b.urgency] || b.order_count - a.order_count,
  );

  const overdueCount = suggestions.filter((s) => s.urgency === "overdue").length;
  return {
    suggestions,
    total_products_ordered: products.size,
    message: overdueCount
      ? `${overdueCount} medicine(s) may be due for reorder based on past cycles.`
      : "Suggestions based on confirmed purchase history and live distributor stock.",
  };
}

/**
 * List expired and near-expiry inventory batches for a distributor, using canonical FEFO eligibility.
 */
export async function expiryAlerts(db, actor, days = 90) {
  C.role(actor, "distributor");
  const windowDays = Math.min(3650, Math.max(1, Number(days) || 90));
  const today = new Date().toISOString().slice(0, 10);
  const horizon = new Date(Date.now() + windowDays * MS_PER_DAY).toISOString().slice(0, 10);

  const rows = await db.all(
    `SELECT i.id AS inventory_id, i.wholesaler_id, b.batch_number, b.expiry,
            p.id AS product_id, p.name, p.strength, p.formulation, p.pack_size, p.unit,
            i.on_hand, i.reserved, i.damaged, i.quarantined, i.needs_reconciliation
     FROM inventory i
     JOIN batches b ON b.id = i.batch_id
     JOIN products p ON p.id = b.product_id
     WHERE i.wholesaler_id = ? AND i.on_hand > 0 AND b.expiry <= ?
     ORDER BY b.expiry ASC, i.id ASC`,
    [actor.org_id, horizon],
  );

  const alerts = rows.map((row) => {
    const daysUntilExpiry = utcDaysBetween(row.expiry, today);
    const expired = row.expiry <= today;
    const severity = expired
      ? "expired"
      : daysUntilExpiry <= 30
        ? "critical"
        : daysUntilExpiry <= 60
          ? "warning"
          : "notice";
    return {
      inventory_id: row.inventory_id,
      product_id: row.product_id,
      batch_number: row.batch_number,
      expiry: row.expiry,
      name: row.name,
      strength: row.strength,
      formulation: row.formulation,
      pack_size: row.pack_size,
      unit: row.unit,
      on_hand: Number(row.on_hand),
      reserved: Number(row.reserved),
      damaged: Number(row.damaged),
      quarantined: Number(row.quarantined),
      available: S.available(row),
      at_risk_quantity: Math.max(
        0,
        Number(row.on_hand) - Number(row.reserved) - Number(row.damaged) - Number(row.quarantined),
      ),
      expired,
      severity,
      days_until_expiry: daysUntilExpiry,
    };
  });

  const summary = {
    total: alerts.length,
    expired: alerts.filter((a) => a.severity === "expired").length,
    critical_30d: alerts.filter((a) => a.severity === "critical").length,
    warning_60d: alerts.filter((a) => a.severity === "warning").length,
    notice_90d: alerts.filter((a) => a.severity === "notice").length,
  };

  return {
    alerts,
    window_days: windowDays,
    summary,
    message:
      summary.expired > 0
        ? `${summary.expired} batch(es) expired (excluded from reservation); ${summary.critical_30d} expire within 30 days.`
        : summary.critical_30d > 0
          ? `${summary.critical_30d} batch(es) expire within 30 days. Prioritize FEFO dispatch.`
          : "All tracked stock is within safe shelf life.",
  };
}

/**
 * Compute org-scoped wholesaler stock readiness and fulfilment reliability metrics.
 */
export async function supplierScores(db, actor) {
  const wholesalerFilter = actor.role === "distributor" ? "AND id = ?" : "";
  const wholesalerParams = actor.role === "distributor" ? [actor.org_id] : [];
  const wholesalers = await db.all(
    `SELECT id, name FROM organizations WHERE kind = 'wholesaler' ${wholesalerFilter} ORDER BY id`,
    wholesalerParams,
  );

  // Public stock breadth per listed wholesaler (respecting canonical eligibility).
  const stockRows = await db.all(
    `SELECT i.wholesaler_id, b.product_id, i.on_hand, i.reserved,
            i.damaged, i.quarantined, i.needs_reconciliation, b.expiry
     FROM inventory i
     JOIN batches b ON b.id = i.batch_id`,
  );
  const stockMap = new Map();
  for (const row of stockRows) {
    if (!stockMap.has(row.wholesaler_id)) stockMap.set(row.wholesaler_id, new Map());
    const byProduct = stockMap.get(row.wholesaler_id);
    byProduct.set(row.product_id, (byProduct.get(row.product_id) ?? 0) + S.available(row));
  }

  // Fulfilment history scoped strictly to the authenticated actor's organization.
  const scopeColumn = actor.role === "retailer" ? "o.retailer_id" : "o.wholesaler_id";
  const orderItems = await db.all(
    `SELECT o.id AS order_id, o.wholesaler_id, o.status,
            oi.requested, oi.reserved, oi.billed
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     WHERE ${scopeColumn} = ?`,
    [actor.org_id],
  );

  const statsByWholesaler = new Map();
  for (const row of orderItems) {
    if (!statsByWholesaler.has(row.wholesaler_id)) {
      statsByWholesaler.set(row.wholesaler_id, {
        orders: new Map(),
        requestedUnits: 0,
        fulfilledUnits: 0,
      });
    }
    const bucket = statsByWholesaler.get(row.wholesaler_id);
    if (!bucket.orders.has(row.order_id)) {
      bucket.orders.set(row.order_id, { status: row.status, short: false });
    }
    if (["confirmed", "dispatched", "delivered"].includes(row.status)) {
      const deliveredOrReserved =
        row.status === "confirmed" ? Number(row.reserved) : Number(row.billed);
      bucket.requestedUnits += Number(row.requested);
      bucket.fulfilledUnits += deliveredOrReserved;
      if (deliveredOrReserved < Number(row.requested)) {
        bucket.orders.get(row.order_id).short = true;
      }
    }
  }

  const scorecard = wholesalers.map((w) => {
    const productStock = stockMap.get(w.id) ?? new Map();
    const listedSkus = productStock.size;
    const inStockSkus = [...productStock.values()].filter((qty) => qty > 0).length;
    const totalAvailableUnits = [...productStock.values()].reduce((sum, qty) => sum + qty, 0);
    const history = statsByWholesaler.get(w.id);
    const orderEntries = history ? [...history.orders.values()] : [];
    const totalOrders = orderEntries.length;
    const fulfilledOrders = orderEntries.filter((o) =>
      ["confirmed", "dispatched", "delivered"].includes(o.status),
    );
    const exactOrders = fulfilledOrders.filter((o) => !o.short).length;
    const fillRatePct =
      history && history.requestedUnits > 0
        ? Math.round((history.fulfilledUnits / history.requestedUnits) * 100)
        : null;

    return {
      wholesaler_id: w.id,
      name: w.name,
      catalog_coverage_pct: listedSkus ? Math.round((inStockSkus / listedSkus) * 100) : 0,
      in_stock_skus: inStockSkus,
      listed_skus: listedSkus,
      total_available_units: totalAvailableUnits,
      org_order_count: totalOrders,
      fulfilled_order_count: fulfilledOrders.length,
      exact_match_orders: exactOrders,
      fill_rate_pct: fillRatePct,
    };
  });

  return {
    scope: actor.role === "retailer" ? "your_retailer_orders" : "your_distributor_orders",
    wholesalers: scorecard,
  };
}

/**
 * Generate a bilingual WhatsApp/SMS shareable summary with tamper-evident voice receipt digest.
 */
export async function whatsappSummary(db, actor, orderId) {
  const order = await C.detail(db, actor, orderId);
  const chain = await verifyVoiceEvents(db, orderId);
  const headHash = chain.events.at(-1)?.event_hash ?? null;
  const language = actor.preferred_language || "en";

  const statusEvent = {
    awaiting_distributor: "order_submitted",
    awaiting_acceptance: "revised_order",
    confirmed: "order_confirmed",
    dispatched: "order_dispatched",
    delivered: "order_delivered",
    cancelled: "order_cancelled",
    rejected: "order_rejected",
  }[order.status];

  const localizedBlock = statusEvent
    ? notificationText(language, statusEvent, {
        items: order.items,
        total_paise: order.total_paise,
      })
    : `Order ${order.id} · ${order.status}`;

  const retailerParty = order.parties.find((p) => p.id === order.retailer_id)?.name ?? order.retailer_id;
  const distributorParty =
    order.parties.find((p) => p.id === order.wholesaler_id)?.name ?? order.wholesaler_id;

  const itemLines = order.items.map((item) => {
    const label = [item.name, item.strength].filter(Boolean).join(" ");
    const qty = order.historical ? item.requested : item.proposed;
    const shortageNote = item.shortage ? ` (shortage: ${item.shortage})` : "";
    return `• ${label} [${item.sku || item.product_id}]: ${qty} ${item.unit} × ${formatMoney(item.price_paise)} = ${formatMoney(qty * item.price_paise)}${shortageNote}`;
  });

  const englishLines = [
    `DealProof Commercial Slip | Ref: ${order.id}`,
    `Parties: ${retailerParty} ↔ ${distributorParty}`,
    `Status: ${order.status}${order.version ? ` (v${order.version})` : ""}`,
    ...itemLines,
    order.total_paise !== undefined
      ? `Payable (excl. unavailable): ${formatMoney(order.total_paise)}`
      : null,
    order.delivery_preference ? `Delivery: ${order.delivery_preference}` : null,
    `Audit chain: ${chain.status}${headHash ? ` (#${headHash.slice(0, 12)})` : ""}`,
  ].filter(Boolean);

  const englishText = englishLines.join("\n");
  const text =
    language === "en" ? englishText : `${localizedBlock}\n\n---\n${englishText}`;

  return {
    order_id: order.id,
    version: order.version ?? null,
    status: order.status,
    language,
    receipt_chain_status: chain.status,
    receipt_head_hash: headHash,
    text,
    english_text: englishText,
  };
}
