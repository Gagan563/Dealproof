import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { createApp } from "../server/app.js";
import { confusablePairs } from "../server/confusables.js";
import { getPack } from "../server/language-packs.js";
import { extractLocalized } from "../server/localized-extraction.js";
import * as S from "../server/service.js";

const secret = "intelligence-tests-secret-at-least-32-chars";

async function setup() {
  const db = await database("sqlite::memory:");
  await db.migrate();
  await seed(db);
  const app = createApp(db, { secret, demoMode: true });
  const call = (uid, method, path, body) => {
    const token = jwt.sign({ sub: uid }, secret, {
      issuer: "dealproof",
      audience: "procurement",
      expiresIn: "1h",
    });
    const req = request(app)
      [method](`/api${path}`)
      .auth(token, { type: "bearer" });
    return body === undefined ? req : req.send(body);
  };
  return { db, app, call };
}

test("voice-stats enforces strict organization isolation and counts voice vs typed events accurately", async () => {
  const c = await setup();
  try {
    // r1 (u1) places one multilingual Wispr order to w1
    const voiceOrder = (
      await c
        .call("u1", "post", "/orders", {
          wholesaler_id: "w1",
          transcript: "Dolo 650, ten strips",
          language_mode: "kn",
          source: "wispr-desktop",
          items: [{ product_id: "p1", quantity: 10, unit: "strip", price_paise: 3000 }],
          idempotency_key: S.id(),
          delivery_address: "Green Cross Pharmacy",
          reviewed: true,
        })
        .expect(200)
    ).body;

    // Distributor u2 confirms using browser-mic utterance
    await c
      .call("u2", "post", `/orders/${voiceOrder.id}/propose`, {
        version: voiceOrder.version,
        idempotency_key: S.id(),
        items: [{ product_id: "p1", quantity: 8, price_paise: 3000 }],
        transcript: "Dolo 650, eight strips packed",
        language_mode: "hi",
        source: "browser-mic",
      })
      .expect(200);

    // Retailer r1 places a typed order to w1
    await c
      .call("u1", "post", "/orders", {
        wholesaler_id: "w1",
        transcript: "Cetirizine 10 mg, five strips",
        language_mode: "en",
        source: "typed",
        items: [{ product_id: "p4", quantity: 5, unit: "strip", price_paise: 2000 }],
        idempotency_key: S.id(),
        delivery_address: "Green Cross Pharmacy",
        reviewed: true,
      })
      .expect(200);

    const r1Stats = (await c.call("u1", "get", "/voice-stats").expect(200)).body;
    assert.equal(r1Stats.total_orders, 2);
    assert.equal(r1Stats.captured_orders, 2);
    assert.equal(r1Stats.voice_orders, 1);
    assert.equal(r1Stats.voice_percentage, 50);
    assert.equal(r1Stats.multilingual_orders, 1);
    assert.equal(r1Stats.distributor_voice_adjustments, 1);
    assert.equal(r1Stats.hash_chained_orders, 2);
    assert.equal(r1Stats.input_sources["wispr-desktop"], 1);
    assert.equal(r1Stats.input_sources.typed, 1);

    // Unrelated orgs u5 (r2) and u6 (w2) must see 0 orders and 0 captured telemetry
    const r2Stats = (await c.call("u5", "get", "/voice-stats").expect(200)).body;
    assert.equal(r2Stats.total_orders, 0);
    assert.equal(r2Stats.captured_orders, 0);
    assert.deepEqual(r2Stats.recent_orders, []);

    const w2Stats = (await c.call("u6", "get", "/voice-stats").expect(200)).body;
    assert.equal(w2Stats.total_orders, 0);
    assert.deepEqual(w2Stats.recent_orders, []);
  } finally {
    await c.db.close();
  }
});

test("reorder-suggestions computes intervals, live wholesaler stock and alternative fallback", async () => {
  const c = await setup();
  try {
    // Distributors cannot request retailer reorder suggestions
    await c.call("u2", "get", "/reorder-suggestions").expect(403);

    // Seed two confirmed orders from r1 -> w1 spaced 14 days apart on Dolo 650 (p1)
    const o1 = (
      await c
        .call("u1", "post", "/orders", {
          wholesaler_id: "w1",
          transcript: "Dolo 650, ten strips",
          language_mode: "en",
          source: "typed",
          items: [{ product_id: "p1", quantity: 10, unit: "strip", price_paise: 3000 }],
          idempotency_key: S.id(),
          delivery_address: "Green Cross",
          reviewed: true,
        })
        .expect(200)
    ).body;
    await c
      .call("u2", "post", `/orders/${o1.id}/propose`, {
        version: o1.version,
        idempotency_key: S.id(),
        items: [{ product_id: "p1", quantity: 10, price_paise: 3000 }],
      })
      .expect(200);

    const o2 = (
      await c
        .call("u1", "post", "/orders", {
          wholesaler_id: "w1",
          transcript: "Dolo 650, twenty strips and Benadryl, two bottles",
          language_mode: "en",
          source: "typed",
          items: [
            { product_id: "p1", quantity: 20, unit: "strip", price_paise: 3000 },
            { product_id: "p3", quantity: 2, unit: "bottle", price_paise: 12000 },
          ],
          idempotency_key: S.id(),
          delivery_address: "Green Cross",
          reviewed: true,
        })
        .expect(200)
    ).body;
    await c
      .call("u2", "post", `/orders/${o2.id}/propose`, {
        version: o2.version,
        idempotency_key: S.id(),
        items: [
          { product_id: "p1", quantity: 20, price_paise: 3000 },
          { product_id: "p3", quantity: 2, price_paise: 12000 },
        ],
      })
      .expect(200);

    // Backdate o1 by 30 days and o2 by 20 days -> interval 10d, elapsed 20d => overdue!
    const day30 = new Date(Date.now() - 30 * 86400000).toISOString();
    const day20 = new Date(Date.now() - 20 * 86400000).toISOString();
    await c.db.run("UPDATE orders SET created_at=? WHERE id=?", [day30, o1.id]);
    await c.db.run("UPDATE orders SET created_at=? WHERE id=?", [day20, o2.id]);

    // Deplete w1 Benadryl stock so best_alternative surfaces from w2/w3
    await c.db.run("UPDATE inventory SET on_hand=0 WHERE id='w1-p3'");

    const res = (await c.call("u1", "get", "/reorder-suggestions").expect(200)).body;
    assert.equal(res.total_products_ordered, 2);
    const dolo = res.suggestions.find((s) => s.product_id === "p1");
    assert.equal(dolo.order_count, 2);
    assert.equal(dolo.avg_quantity, 15);
    assert.equal(dolo.avg_interval_days, 10);
    assert.equal(dolo.urgency, "overdue");
    assert.equal(dolo.last_wholesaler_id, "w1");
    assert.equal(dolo.last_wholesaler_available, 20); // 50 seeded - 10 - 20 reserved

    const benadryl = res.suggestions.find((s) => s.product_id === "p3");
    assert.equal(benadryl.last_wholesaler_available, 0);
    assert.ok(benadryl.best_alternative);
    assert.ok(benadryl.best_alternative.available >= 40);
  } finally {
    await c.db.close();
  }
});

test("expiry-alerts enforces role boundary, accounts for quarantined stock and UTC dates", async () => {
  const c = await setup();
  try {
    await c.call("u1", "get", "/expiry-alerts").expect(403);
    await c.call("u2", "get", "/expiry-alerts?days=0").expect(422);

    const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
    const in15d = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
    const in50d = new Date(Date.now() + 50 * 86400000).toISOString().slice(0, 10);

    await c.db.run("UPDATE batches SET expiry=? WHERE id='b1'", [past]);
    await c.db.run("UPDATE inventory SET reserved=5, damaged=2, quarantined=3 WHERE id='w1-p1'");
    await c.db.run("UPDATE batches SET expiry=? WHERE id='b4'", [in15d]);
    await c.db.run("UPDATE batches SET expiry=? WHERE id='b5'", [in50d]);

    const res = (await c.call("u2", "get", "/expiry-alerts").expect(200)).body;
    assert.equal(res.summary.expired, 1);
    assert.equal(res.summary.critical_30d, 1);
    assert.equal(res.summary.warning_60d, 1);

    const expiredAlert = res.alerts.find((a) => a.product_id === "p1");
    assert.equal(expiredAlert.expired, true);
    assert.equal(expiredAlert.severity, "expired");
    assert.equal(expiredAlert.available, 0); // canonical eligibility = 0 once expired
    assert.equal(expiredAlert.at_risk_quantity, 40); // 50 - 5 - 2 - 3
    assert.equal(expiredAlert.quarantined, 3);
    assert.equal(expiredAlert.days_until_expiry, -5);

    const filtered = (await c.call("u2", "get", "/expiry-alerts?days=30").expect(200)).body;
    assert.equal(filtered.summary.total, 2);
  } finally {
    await c.db.close();
  }
});

test("supplier-scores and whatsapp-summary remain org-isolated and include receipt integrity digest", async () => {
  const c = await setup();
  try {
    await c.call("u1", "put", "/me/language", { language_mode: "kn" }).expect(200);
    const order = (
      await c
        .call("u1", "post", "/orders", {
          wholesaler_id: "w1",
          transcript: "Dolo 650, twenty strips",
          language_mode: "kn",
          source: "wispr-desktop",
          items: [{ product_id: "p1", quantity: 20, unit: "strip", price_paise: 3000 }],
          idempotency_key: S.id(),
          delivery_address: "Green Cross",
          reviewed: true,
        })
        .expect(200)
    ).body;
    await c
      .call("u2", "post", `/orders/${order.id}/propose`, {
        version: order.version,
        idempotency_key: S.id(),
        items: [{ product_id: "p1", quantity: 15, price_paise: 3000 }],
      })
      .expect(200);
    const revised = (await c.call("u1", "get", `/orders/${order.id}`).expect(200)).body;
    await c
      .call("u1", "post", `/orders/${order.id}/accept`, {
        version: revised.version,
        idempotency_key: S.id(),
      })
      .expect(200);

    const r1Scores = (await c.call("u1", "get", "/supplier-scores").expect(200)).body;
    const w1ScoreForR1 = r1Scores.wholesalers.find((w) => w.wholesaler_id === "w1");
    assert.equal(w1ScoreForR1.fill_rate_pct, 75); // 15 / 20 = 75%
    assert.equal(w1ScoreForR1.org_order_count, 1);

    // Other retailer r2 must never see r1's fulfilment numbers
    const r2Scores = (await c.call("u5", "get", "/supplier-scores").expect(200)).body;
    const w1ScoreForR2 = r2Scores.wholesalers.find((w) => w.wholesaler_id === "w1");
    assert.equal(w1ScoreForR2.fill_rate_pct, null);
    assert.equal(w1ScoreForR2.org_order_count, 0);

    // WhatsApp slip: blocked for other orgs, bilingual + hash digest for parties
    await c.call("u5", "get", `/orders/${order.id}/whatsapp-summary`).expect(403);
    const slip = (
      await c.call("u1", "get", `/orders/${order.id}/whatsapp-summary`).expect(200)
    ).body;
    assert.equal(slip.language, "kn");
    assert.equal(slip.receipt_chain_status, "intact");
    assert.ok(slip.receipt_head_hash);
    assert.ok(slip.text.includes("Dolo 650 mg"));
    assert.ok(slip.text.includes("₹450.00"));
    assert.ok(slip.text.includes(slip.receipt_head_hash.slice(0, 12)));
  } finally {
    await c.db.close();
  }
});

test("catalog-aliases preserves phonetic variants without falsely linking Dolo and Crocin", async () => {
  const c = await setup();
  try {
    const catalog = await S.catalog(c.db);
    const pairs = confusablePairs(catalog);
    const dolo650Ids = new Set(catalog.filter((p) => p.name === "Dolo").map((p) => p.id));
    const crocinId = catalog.find((p) => p.name === "Crocin").id;
    assert.equal(
      pairs.some(
        (pair) =>
          pair.product_ids.includes(crocinId) &&
          pair.product_ids.some((id) => dolo650Ids.has(id)),
      ),
      false,
    );
    const phonetic = extractLocalized("dollo 650, 10 patta", catalog, getPack("hinglish"));
    assert.equal(phonetic.items[0].product_id, "p1");
    assert.equal(phonetic.items[0].quantity, 10);
    assert.equal(phonetic.items[0].unit, "strip");
  } finally {
    await c.db.close();
  }
});
