import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";
import { inflateSync } from "node:zlib";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { createApp } from "../server/app.js";
import { getPack, packs } from "../server/language-packs.js";
import { extractLocalized } from "../server/localized-extraction.js";
import { notificationText, translate } from "../shared/localization.js";
import { createSpeechSession } from "../web/src/speechSession.js";
import * as C from "../server/commercial.js";
import * as S from "../server/service.js";
const secret = "commercial-tests-secret-at-least-32-characters";
async function fixture(url = "sqlite::memory:") {
  const db = await database(url);
  await db.migrate();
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
const input = (overrides = {}) => ({
  wholesaler_id: "w1",
  transcript: "Dolo 650, twenty strips",
  language_mode: "en",
  source: "sample-phrase",
  items: [{ product_id: "p1", quantity: 20, unit: "strip", price_paise: 3000 }],
  idempotency_key: S.id(),
  delivery_address: "Green Cross Pharmacy, Main Road",
  reviewed: true,
  ...overrides,
});
const action = (version) => ({ version, idempotency_key: S.id() });
const proposal = (order, quantity = 15, price = 3000) => ({
  ...action(order.version),
  items: [{ product_id: "p1", quantity, price_paise: price }],
});
async function submit(c, overrides) {
  return (await c.call("u1", "post", "/orders", input(overrides)).expect(200))
    .body;
}
async function propose(c, order, quantity = 15, price = 3000) {
  return (
    await c
      .call(
        "u2",
        "post",
        `/orders/${order.id}/propose`,
        proposal(order, quantity, price),
      )
      .expect(200)
  ).body;
}

test("current auth: two roles, login, expired sessions, org isolation and keyless demo scope", async () => {
  const c = await fixture();
  try {
    for (const [email, role] of [
      ["retailer@dealproof.demo", "retailer"],
      ["admin@dealproof.demo", "distributor"],
    ]) {
      const response = await request(c.app)
        .post("/api/login")
        .send({ email, password: "DealProof-demo-2026!" })
        .expect(200);
      assert.equal(response.body.user.role, role);
      assert.ok(!("password_hash" in response.body.user));
    }
    await request(c.app).get("/api/orders").expect(401);
    const expired = jwt.sign({ sub: "u1" }, secret, {
      issuer: "dealproof",
      audience: "procurement",
      expiresIn: -1,
    });
    await request(c.app)
      .get("/api/me")
      .auth(expired, { type: "bearer" })
      .expect(401);
    const demo = (await request(c.app).get("/api/demo-config").expect(200))
      .body;
    assert.deepEqual(
      demo.accounts.map((a) => a.role),
      ["retailer", "distributor"],
    );
    assert.deepEqual(
      (
        await request(createApp(c.db, { secret, demoMode: false })).get(
          "/api/demo-config",
        )
      ).body,
      { enabled: false },
    );
    const order = await submit(c);
    await c.call("u6", "get", `/orders/${order.id}`).expect(403);
    await c.call("u5", "get", `/orders/${order.id}`).expect(403);
    await c
      .call("u1", "post", `/orders/${order.id}/propose`, proposal(order))
      .expect(403);
    await c
      .call("u6", "post", `/orders/${order.id}/propose`, proposal(order))
      .expect(403);
    await c.call("u2", "post", "/orders", input()).expect(403);
    await c.call("u2", "get", "/inventory?wholesaler_id=w2").expect(403);
    await c
      .call("u1", "put", "/inventory/w1-p1", {
        on_hand: 0,
        price_paise: 1,
        reason: "x",
      })
      .expect(403);
    await c
      .call("u6", "put", "/inventory/w1-p1", {
        on_hand: 0,
        price_paise: 1,
        reason: "x",
      })
      .expect(404);
    const published = (await c.call("u1", "get", "/inventory?wholesaler_id=w1"))
      .body[0];
    assert.ok(!("batch_id" in published));
    assert.ok(!("on_hand" in published));
    await c.call("u2", "post", `/orders/${order.id}/pack`, {}).expect(404);
    await c.call("u1", "get", "/analytics").expect(404);
    await c.call("u1", "post", "/voice/transcribe", {}).expect(404);
  } finally {
    await c.db.close();
  }
});

test("Kannada retailer → Hindi distributor → Kannada shortage: 20 requested, 15 reserved, 5 unavailable, INR 450", async () => {
  const c = await fixture();
  try {
    await c
      .call("u1", "put", "/me/language", { language_mode: "kn" })
      .expect(200);
    await c
      .call("u2", "put", "/me/language", { language_mode: "hi" })
      .expect(200);
    const raw = "ನನಗೆ Dolo 650 ಇಪ್ಪತ್ತು ಸ್ಟ್ರಿಪ್ ಬೇಕು.";
    const draft = (
      await c
        .call("u1", "post", "/extract", {
          transcript: raw,
          language_mode: "kn",
        })
        .expect(200)
    ).body;
    assert.equal(draft.items[0].quantity, 20);
    assert.equal(draft.items[0].product_id, "p1");
    let order = await submit(c, { transcript: raw, language_mode: "kn" });
    assert.equal(
      (await c.db.all("SELECT reserved FROM inventory WHERE id='w1-p1'"))[0]
        .reserved,
      0,
    );
    const notes = (await c.call("u2", "get", "/notifications")).body;
    assert.ok(
      notes.some((n) => n.message.includes("नया ऑर्डर मिला") && n.unread),
    );
    await c
      .call("u2", "post", "/notifications/read", {
        ids: notes.map((n) => n.id),
      })
      .expect(200);
    assert.ok(
      (await c.call("u2", "get", "/notifications")).body.every(
        (n) => !n.unread,
      ),
    );
    const voice = (
      await c
        .call("u2", "post", `/orders/${order.id}/voice-adjustment`, {
          transcript: "Dolo 650, पंद्रह स्ट्रिप उपलब्ध",
          language_mode: "hi",
        })
        .expect(200)
    ).body;
    assert.equal(voice.quantity, 15);
    order = await propose(c, order, voice.quantity);
    assert.equal(order.status, "awaiting_acceptance");
    assert.equal(order.items[0].shortage, 5);
    assert.equal(order.total_paise, 45000);
    await c
      .call("u2", "post", `/orders/${order.id}/dispatch`, action(order.version))
      .expect(409);
    assert.ok(
      (await c.call("u1", "get", "/notifications")).body.some(
        (n) =>
          n.message.includes("ಭಾಗಶಃ") &&
          n.message.includes("15") &&
          n.message.includes("5"),
      ),
    );
    order = (
      await c
        .call("u1", "post", `/orders/${order.id}/accept`, action(order.version))
        .expect(200)
    ).body;
    assert.equal(order.accepted_version, order.version);
    const shortage = (await c.call("u1", "get", "/unavailable").expect(200))
      .body[0];
    assert.equal(shortage.unresolved, 5);
    assert.ok(shortage.alternatives.every((s) => s.id !== "w1"));
    const alternate = await submit(c, {
      wholesaler_id: "w2",
      source_order_id: order.id,
      items: [
        { product_id: "p1", quantity: 5, unit: "strip", price_paise: 3000 },
      ],
    });
    await c
      .call(
        "u1",
        "post",
        "/orders",
        input({
          wholesaler_id: "w3",
          source_order_id: order.id,
          items: [
            { product_id: "p1", quantity: 1, unit: "strip", price_paise: 3000 },
          ],
        }),
      )
      .expect(409);
    let remaining = (await c.call("u1", "get", "/unavailable")).body[0];
    assert.equal(remaining.pending, 5);
    assert.equal(remaining.unresolved, 0);
    await c
      .call(
        "u1",
        "post",
        `/orders/${alternate.id}/cancel`,
        action(alternate.version),
      )
      .expect(200);
    remaining = (await c.call("u1", "get", "/unavailable")).body[0];
    assert.equal(remaining.unresolved, 5);
    const pdf = await c
      .call("u1", "get", `/orders/${order.id}/summary.pdf`)
      .expect(200);
    assert.equal(pdf.headers["content-type"], "application/pdf");
    const content = pdf.body;
    assert.ok(Buffer.isBuffer(content));
    const streams = [];
    const rawPdf = content.toString("latin1");
    for (const m of rawPdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g))
      try {
        streams.push(
          inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"),
        );
      } catch {}
    const decoded = streams
      .join("\n")
      .replace(/<([0-9a-f]+)>/gi, (_, hex) =>
        Buffer.from(hex, "hex").toString("latin1"),
      );
    assert.ok(decoded.includes("450.00"));
    assert.ok(decoded.replace(/[^a-z]/gi, "").includes("Unavailable"));
    await c
      .call("u1", "post", `/orders/${order.id}/deliver`, action(order.version))
      .expect(409);
    const dispatchInput = action(order.version);
    await c
      .call("u2", "post", `/orders/${order.id}/dispatch`, dispatchInput)
      .expect(200);
    await c
      .call("u2", "post", `/orders/${order.id}/dispatch`, dispatchInput)
      .expect(200);
    const [stock] = await c.db.all(
      "SELECT on_hand,reserved FROM inventory WHERE id='w1-p1'",
    );
    assert.equal(stock.on_hand, 35);
    assert.equal(stock.reserved, 0);
    await c
      .call("u2", "post", `/orders/${order.id}/deliver`, action(order.version))
      .expect(403);
    await c
      .call("u1", "post", `/orders/${order.id}/deliver`, action(order.version))
      .expect(200);
    const ledger = (await c.call("u1", "get", "/ledger")).body;
    assert.equal(ledger.language, "en");
    assert.equal(
      ledger.entries.find((e) => e.id === order.id).total_paise,
      45000,
    );
    assert.equal(
      (await c.call("u1", "get", "/me")).body.preferred_language,
      "kn",
    );
    const chain = (await c.call("u1", "get", `/orders/${order.id}/history`))
      .body;
    assert.equal(chain.status, "intact");
    assert.ok(
      !chain.events.some((e) =>
        ["packed", "packing_finalized"].includes(e.event_kind),
      ),
    );
    console.log(
      "KEYLESS E2E: requested=20 reserved=15 shortage=5 payable_paise=45000 dispatched_on_hand=35 delivered; Kannada/Hindi notifications and English PDF/ledger passed",
    );
  } finally {
    await c.db.close();
  }
});

test("version-bound acceptance, immutable history, price revisions and cancellation release stock", async () => {
  const c = await fixture();
  try {
    let order = await propose(c, await submit(c));
    const oldVersion = order.version;
    order = (
      await c
        .call("u1", "post", `/orders/${order.id}/accept`, action(order.version))
        .expect(200)
    ).body;
    order = await propose(c, order, 14, 3100);
    assert.equal(order.status, "awaiting_acceptance");
    assert.equal(order.accepted_version, null);
    await c
      .call("u1", "post", `/orders/${order.id}/accept`, action(oldVersion))
      .expect(409);
    await c
      .call("u2", "post", `/orders/${order.id}/dispatch`, action(order.version))
      .expect(409);
    assert.equal(order.history.length, 3);
    assert.equal(order.history[1].snapshot.items[0].proposed, 15);
    assert.equal(order.history[2].snapshot.items[0].proposed, 14);
    await c
      .call("u1", "post", `/orders/${order.id}/cancel`, action(order.version))
      .expect(200);
    assert.equal(
      (await c.db.all("SELECT reserved FROM inventory WHERE id='w1-p1'"))[0]
        .reserved,
      0,
    );
    assert.equal(
      (await c.db.all("SELECT on_hand FROM inventory WHERE id='w1-p1'"))[0]
        .on_hand,
      50,
    );
  } finally {
    await c.db.close();
  }
});

test("exact initial confirmation, idempotency and competing confirmations cannot over-reserve", async () => {
  const c = await fixture();
  try {
    const payload = input({
      items: [
        { product_id: "p1", quantity: 40, unit: "strip", price_paise: 3000 },
      ],
    });
    const submissions = await Promise.all([
      c.call("u1", "post", "/orders", payload),
      c.call("u1", "post", "/orders", payload),
    ]);
    assert.equal(submissions[0].body.id, submissions[1].body.id);
    const first = submissions[0].body,
      second = await submit(c, {
        items: [
          { product_id: "p1", quantity: 40, unit: "strip", price_paise: 3000 },
        ],
      });
    const results = await Promise.all([
      c.call("u2", "post", `/orders/${first.id}/propose`, proposal(first, 40)),
      c.call(
        "u2",
        "post",
        `/orders/${second.id}/propose`,
        proposal(second, 40),
      ),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const success = results.find((r) => r.status === 200).body;
    assert.equal(success.status, "confirmed");
    assert.equal(
      (await c.db.all("SELECT reserved FROM inventory WHERE id='w1-p1'"))[0]
        .reserved,
      40,
    );
    const before = (
      await c.db.all("SELECT COUNT(*) AS n FROM notifications")
    )[0].n;
    const replay = proposal(success, 30);
    await c
      .call("u2", "post", `/orders/${success.id}/propose`, replay)
      .expect(200);
    await c
      .call("u2", "post", `/orders/${success.id}/propose`, replay)
      .expect(200);
    assert.equal(
      (await c.db.all("SELECT COUNT(*) AS n FROM notifications"))[0].n,
      before + 1,
    );
    await c
      .call("u2", "post", `/orders/${success.id}/propose`, {
        ...replay,
        items: [{ product_id: "p1", quantity: 29, price_paise: 3000 }],
      })
      .expect(409);
    await c
      .call("u2", "put", "/inventory/w1-p1", {
        on_hand: 29,
        price_paise: 3000,
        reason: "invalidates reservation",
      })
      .expect(409);
    await c
      .call(
        "u2",
        "post",
        `/orders/${success.id}/reject`,
        action(success.version + 1),
      )
      .expect(200);
    assert.equal(
      (await c.db.all("SELECT reserved FROM inventory WHERE id='w1-p1'"))[0]
        .reserved,
      0,
    );
  } finally {
    await c.db.close();
  }
});

test("per-user notification reads are scoped, persistent and do not mark later notifications read", async () => {
  const c = await fixture();
  try {
    await submit(c);
    const before = (await c.call("u2", "get", "/notifications")).body;
    await c
      .call("u5", "post", "/notifications/read", {
        ids: before.map((n) => n.id),
      })
      .expect(404);
    await c
      .call("u2", "post", "/notifications/read", {
        ids: before.map((n) => n.id),
      })
      .expect(200);
    await submit(c);
    const after = (await c.call("u2", "get", "/notifications")).body;
    assert.equal(after.filter((n) => n.unread).length, 1);
    assert.ok(
      (await c.call("u3", "get", "/notifications")).body.every((n) => n.unread),
    );
    const app2 = createApp(c.db, { secret });
    const token = jwt.sign({ sub: "u2" }, secret, {
      issuer: "dealproof",
      audience: "procurement",
    });
    const reloaded = (
      await request(app2)
        .get("/api/notifications")
        .auth(token, { type: "bearer" })
    ).body;
    assert.equal(reloaded.filter((n) => n.unread).length, 1);
  } finally {
    await c.db.close();
  }
});

test("language selection persists without modifying canonical commercial values; no keyed requests", async () => {
  const c = await fixture();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw Error("External fetch forbidden");
  };
  try {
    const order = await submit(c);
    const before = await c.db.all(
      "SELECT * FROM order_items WHERE order_id=?",
      [order.id],
    );
    for (const lang of ["en", "hi", "hinglish", "kn", "kanglish"]) {
      await c
        .call("u1", "put", "/me/language", { language_mode: lang })
        .expect(200);
      const pack = getPack(lang);
      const response = await c
        .call("u1", "post", "/extract", {
          transcript: pack.exampleTranscript,
          language_mode: lang,
        })
        .expect(200);
      assert.ok(response.body.items.length);
      assert.equal(
        (await c.call("u1", "get", "/me")).body.preferred_language,
        lang,
      );
      assert.deepEqual(
        await c.db.all("SELECT * FROM order_items WHERE order_id=?", [
          order.id,
        ]),
        before,
      );
      assert.equal((await c.call("u1", "get", "/ledger")).body.language, "en");
    }
    assert.equal(translate("unknown", "confirmed"), "Confirmed");
    for (const key of [
      "new_order_received",
      "partial_confirmation",
      "revised_order",
      "order_accepted",
      "order_rejected",
      "order_cancelled",
      "order_confirmed",
      "order_dispatched",
      "order_delivered",
      "stock_available",
      "insufficient_stock",
      "reservation_released",
      "alternative_available",
    ])
      assert.ok(notificationText("kn", key).length);
  } finally {
    globalThis.fetch = originalFetch;
    await c.db.close();
  }
});

test("NLP read-only, unknown input, quantities, ambiguity, corrections and all pack fixtures stay unverified", async () => {
  const c = await fixture();
  try {
    const catalog = await S.catalog(c.db),
      before = (await c.db.all("SELECT COUNT(*) AS n FROM orders"))[0].n;
    for (const mode of ["en", "hi", "hinglish", "kn", "kanglish"]) {
      const result = await c
        .call("u1", "post", "/extract", {
          transcript: getPack(mode).exampleTranscript,
          language_mode: mode,
        })
        .expect(200);
      assert.ok(result.body.items.length);
    }
    const result = extractLocalized(
      "Dolo 650, twenty strips; actually fifteen",
      catalog,
      getPack("en"),
    );
    assert.equal(result.items[0].quantity, 15);
    assert.equal(result.items[0].strength, "650 mg");
    const unknown = extractLocalized(
      "MysteryDrug twelve strips",
      catalog,
      getPack("en"),
    );
    assert.equal(unknown.items.length, 0);
    assert.ok(unknown.issues.length);
    const ambiguous = extractLocalized(
      "ten strips Dolo",
      catalog,
      getPack("en"),
    );
    assert.equal(ambiguous.items[0].product_id, null);
    for (const invalid of ["Dolo 650 -5 strips", "Dolo 650 1.5 strips"])
      assert.ok(
        extractLocalized(invalid, catalog, getPack("en")).items.every(
          (i) => i.quantity === null,
        ),
      );
    await c
      .call(
        "u1",
        "post",
        "/orders",
        input({
          items: [
            {
              product_id: "p1",
              quantity: 20,
              unit: "tablet",
              price_paise: 3000,
            },
          ],
        }),
      )
      .expect(422);
    await c
      .call(
        "u1",
        "post",
        "/orders",
        input({
          items: [
            {
              product_id: "fake",
              quantity: 20,
              unit: "strip",
              price_paise: 3000,
            },
          ],
        }),
      )
      .expect(422);
    assert.equal(
      (await c.db.all("SELECT COUNT(*) AS n FROM orders"))[0].n,
      before,
    );
    assert.ok(packs.every((p) => !p.nativeSpeakerVerified));
  } finally {
    await c.db.close();
  }
});

class Recognition {
  static instances = [];
  constructor() {
    Recognition.instances.push(this);
  }
  start() {
    this.onstart?.();
  }
  stop() {
    this.onend?.();
  }
  abort() {
    this.onend?.();
  }
  result(results, resultIndex = 0) {
    this.onresult({
      resultIndex,
      results: results.map(([text, isFinal]) =>
        Object.assign([{ transcript: text }], { isFinal }),
      ),
    });
  }
}
test("microphone mock: multiple sentences, interim, duplicate finals, stop, base text and bounded restart", async () => {
  Recognition.instances = [];
  let text = "existing typed",
    interim = "",
    phase = "";
  const run = createSpeechSession({
    Recognition,
    locale: "kn-IN",
    initialText: text,
    onText: (v) => (text = v),
    onInterim: (v) => (interim = v),
    onPhase: (v) => (phase = v),
    onError: () => {},
  });
  run.start();
  const first = Recognition.instances[0];
  assert.equal(first.continuous, true);
  assert.equal(first.interimResults, true);
  assert.equal(first.lang, "kn-IN");
  first.result([
    ["Dolo 650", true],
    ["twenty", false],
  ]);
  assert.equal(text, "existing typed Dolo 650");
  assert.equal(interim, "twenty");
  first.result(
    [
      ["Dolo 650", true],
      ["twenty strips", true],
    ],
    1,
  );
  first.result(
    [
      ["Dolo 650", true],
      ["twenty strips", true],
    ],
    1,
  );
  assert.equal(text, "existing typed Dolo 650 twenty strips");
  first.onend();
  await new Promise((resolve) => setTimeout(resolve, 270));
  assert.equal(Recognition.instances.length, 2);
  Recognition.instances[1].result([["another sentence", true]]);
  assert.equal(text, "existing typed Dolo 650 twenty strips another sentence");
  run.stop();
  assert.equal(Recognition.instances.length, 2);
  assert.equal(phase, "stopped");
  run.dispose();
  const bounded = createSpeechSession({
    Recognition,
    locale: "en-IN",
    initialText: "",
    onText: () => {},
    onInterim: () => {},
    onPhase: () => {},
    onError: () => {},
  });
  bounded.start();
  for (let i = 0; i < 5; i++) {
    Recognition.instances.at(-1).onend();
    await new Promise((resolve) => setTimeout(resolve, 270));
  }
  assert.equal(Recognition.instances.length, 5);
  bounded.dispose();
});
test("microphone mock: permission/fatal errors and unmount never restart", () => {
  for (const error of [
    "not-allowed",
    "audio-capture",
    "network",
    "service-not-allowed",
  ]) {
    Recognition.instances = [];
    const errors = [];
    const run = createSpeechSession({
      Recognition,
      locale: "hi-IN",
      initialText: "",
      onText: () => {},
      onInterim: () => {},
      onPhase: () => {},
      onError: (v) => errors.push(v),
    });
    run.start();
    Recognition.instances[0].onerror({ error });
    assert.equal(Recognition.instances.length, 1);
    assert.deepEqual(errors, [error]);
    run.dispose();
  }
  Recognition.instances = [];
  const run = createSpeechSession({
    Recognition,
    locale: "en-IN",
    initialText: "",
    onText: () => {},
    onInterim: () => {},
    onPhase: () => {},
    onError: () => {},
  });
  run.start();
  run.dispose();
  assert.equal(Recognition.instances.length, 1);
});

test(
  "MySQL current commercial concurrency and version workflow",
  { skip: !process.env.TEST_COMMERCIAL_MYSQL_URL },
  async () => {
    const c = await fixture(process.env.TEST_COMMERCIAL_MYSQL_URL);
    try {
      const retailer = C.publicActor(
          (await c.db.all("SELECT * FROM users WHERE id='u1'"))[0],
        ),
        distributor = C.publicActor(
          (await c.db.all("SELECT * FROM users WHERE id='u2'"))[0],
        );
      const payload = input();
      const ids = await Promise.all([
        C.submit(c.db, retailer, payload),
        C.submit(c.db, retailer, payload),
      ]);
      assert.equal(ids[0], ids[1]);
      const second = await C.submit(c.db, retailer, input());
      const results = await Promise.allSettled([
        C.propose(c.db, distributor, ids[0], {
          ...action(1),
          items: [{ product_id: "p1", quantity: 20, price_paise: 3000 }],
        }),
        C.propose(c.db, distributor, second, {
          ...action(1),
          items: [{ product_id: "p1", quantity: 20, price_paise: 3000 }],
        }),
      ]);
      assert.ok(results.every((r) => r.status === "fulfilled"));
      assert.equal(
        (await c.db.all("SELECT reserved FROM inventory WHERE id='w1-p1'"))[0]
          .reserved,
        40,
      );
      const third = await C.submit(c.db, retailer, input());
      await assert.rejects(
        () =>
          C.propose(c.db, distributor, third, {
            ...action(1),
            items: [{ product_id: "p1", quantity: 20, price_paise: 3000 }],
          }),
        /Stock changed/,
      );
      await C.transition(c.db, retailer, ids[0], "cancel", action(2));
      await C.propose(c.db, distributor, third, {
        ...action(1),
        items: [{ product_id: "p1", quantity: 15, price_paise: 3000 }],
      });
      await C.transition(c.db, retailer, third, "accept", action(2));
      await C.transition(c.db, distributor, third, "dispatch", action(2));
      await C.transition(c.db, retailer, third, "deliver", action(2));
      assert.equal((await C.detail(c.db, retailer, third)).status, "delivered");
      console.log(
        "MySQL commercial workflow: concurrent idempotency, stock locks, partial acceptance, dispatch and delivery passed",
      );
    } finally {
      await c.db.close();
    }
  },
);

test("distributor voice preview is read-only; eight confirmed strips produce 24000 paise and require current-version acceptance", async () => {
  const c = await fixture();
  try {
    let order = await submit(c);
    const snapshot = async () =>
      Object.fromEntries(
        await Promise.all(
          [
            "orders",
            "order_items",
            "inventory",
            "reservations",
            "voice_receipt_events",
            "notifications",
          ].map(async (table) => [
            table,
            await c.db.all(`SELECT * FROM ${table}`),
          ]),
        ),
      );
    const before = await snapshot();
    const result = (
      await c
        .call("u2", "post", `/orders/${order.id}/voice-adjustment`, {
          transcript: "Only eight strips of Dolo 650 are available.",
          language_mode: "en",
        })
        .expect(200)
    ).body;
    assert.equal(result.product_id, "p1");
    assert.equal(result.quantity, 8);
    assert.deepEqual(await snapshot(), before);
    order = await propose(c, order, result.quantity);
    assert.equal(order.total_paise, 24000);
    assert.equal(order.items[0].shortage, 12);
    assert.equal(order.status, "awaiting_acceptance");
    await c
      .call("u1", "post", `/orders/${order.id}/accept`, action(1))
      .expect(409);
    await c
      .call("u1", "post", `/orders/${order.id}/accept`, action(order.version))
      .expect(200);
  } finally {
    await c.db.close();
  }
});
