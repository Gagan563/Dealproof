// Only run against an explicitly selected disposable demo instance. Never resets data.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
const base = process.env.DEALPROOF_TEST_URL;
assert.ok(base, "Set DEALPROOF_TEST_URL to a disposable demo URL");
const password = process.env.DEMO_PASSWORD || "DealProof-demo-2026!";
async function api(token, path, body, method) {
  const response = await fetch(base + "/api" + path, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (path.endsWith(".pdf") && response.ok)
    return Buffer.from(await response.arrayBuffer());
  const data = await response.json();
  assert.equal(response.status, 200, `${path}: ${JSON.stringify(data)}`);
  return data;
}
const retailer = (
  await api(null, "/login", { email: "retailer@dealproof.demo", password })
).token;
const distributor = (
  await api(null, "/login", { email: "admin@dealproof.demo", password })
).token;
const alternativeDistributor = (
  await api(null, "/login", { email: "admin2@dealproof.demo", password })
).token;
await api(retailer, "/me/language", { language_mode: "kn" }, "PUT");
await api(distributor, "/me/language", { language_mode: "hi" }, "PUT");
const transcript = "ನನಗೆ Dolo 650 ಇಪ್ಪತ್ತು ಸ್ಟ್ರಿಪ್ ಬೇಕು.";
const draft = await api(retailer, "/extract", {
  transcript,
  language_mode: "kn",
});
assert.equal(draft.items[0].quantity, 20);
assert.equal(draft.items[0].product_id, "p1");
let order = await api(retailer, "/orders", {
  wholesaler_id: "w1",
  transcript,
  language_mode: "kn",
  source: "sample-phrase",
  items: [{ product_id: "p1", quantity: 20, unit: "strip", price_paise: 3000 }],
  idempotency_key: crypto.randomUUID(),
  delivery_address: "Illustrative Green Cross Pharmacy, Main Road",
  reviewed: true,
});
let notes = await api(distributor, "/notifications");
const shown = notes.filter((n) => n.order_id === order.id);
assert.ok(shown.some((n) => n.message.includes("नया ऑर्डर मिला") && n.unread));
await api(distributor, "/notifications/read", { ids: shown.map((n) => n.id) });
notes = await api(distributor, "/notifications");
assert.ok(notes.filter((n) => n.order_id === order.id).every((n) => !n.unread));
const voice = await api(distributor, `/orders/${order.id}/voice-adjustment`, {
  transcript: "Dolo 650, पंद्रह स्ट्रिप उपलब्ध",
  language_mode: "hi",
});
assert.equal(voice.quantity, 15);
const action = () => ({
  version: order.version,
  idempotency_key: crypto.randomUUID(),
});
const propose = async (price) => {
  order = await api(distributor, `/orders/${order.id}/propose`, {
    ...action(),
    items: [{ product_id: "p1", quantity: 15, price_paise: price }],
    transcript: "Dolo 650, पंद्रह स्ट्रिप उपलब्ध",
    language_mode: "hi",
    source: "sample-phrase",
  });
};
await propose(3000);
assert.equal(order.status, "awaiting_acceptance");
assert.equal(order.total_paise, 45000);
assert.ok(
  (await api(retailer, "/notifications")).some(
    (n) =>
      n.order_id === order.id &&
      n.message.includes("ಭಾಗಶಃ") &&
      n.message.includes("15") &&
      n.message.includes("5"),
  ),
);
order = await api(retailer, `/orders/${order.id}/accept`, action());
const acceptedVersion = order.version;
await propose(3100);
assert.equal(order.accepted_version, null);
const stale = await fetch(base + `/api/orders/${order.id}/accept`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${retailer}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    version: acceptedVersion,
    idempotency_key: crypto.randomUUID(),
  }),
});
assert.equal(stale.status, 409);
await propose(3000);
order = await api(retailer, `/orders/${order.id}/accept`, action());
let shortages = await api(retailer, "/unavailable");
const shortage = shortages.find((s) => s.source_order_id === order.id);
assert.equal(shortage.unresolved, 5);
let alternate = await api(retailer, "/orders", {
  wholesaler_id: "w2",
  transcript: "Clearly labelled sample: five strips Dolo 650",
  language_mode: "en",
  source: "sample-phrase",
  items: [{ product_id: "p1", quantity: 5, unit: "strip", price_paise: 3000 }],
  source_order_id: order.id,
  idempotency_key: crypto.randomUUID(),
  delivery_address: "Illustrative Green Cross Pharmacy, Main Road",
  reviewed: true,
});
shortages = await api(retailer, "/unavailable");
assert.equal(shortages.find((s) => s.source_order_id === order.id).pending, 5);
alternate = await api(
  alternativeDistributor,
  `/orders/${alternate.id}/propose`,
  {
    version: alternate.version,
    idempotency_key: crypto.randomUUID(),
    items: [{ product_id: "p1", quantity: 5, price_paise: 3000 }],
  },
);
assert.equal(alternate.status, "confirmed");
order = await api(distributor, `/orders/${order.id}/dispatch`, action());
order = await api(retailer, `/orders/${order.id}/deliver`, action());
assert.equal(order.status, "delivered");
const retailerView = await api(retailer, `/orders/${order.id}`),
  distributorView = await api(distributor, `/orders/${order.id}`);
assert.deepEqual(retailerView, distributorView);
assert.equal(order.total_paise, 45000);
assert.equal(order.items[0].shortage, 5);
const stock = (await api(distributor, "/inventory")).find(
  (i) => i.id === "w1-p1",
);
assert.equal(stock.on_hand, 35);
assert.equal(stock.reserved, 0);
const ledger = await api(retailer, "/ledger");
assert.equal(ledger.language, "en");
await writeFile(
  "/tmp/dealproof-master-summary.pdf",
  await api(retailer, `/orders/${order.id}/summary.pdf`),
);
console.log(
  JSON.stringify(
    {
      keyless: true,
      input: "authored Kannada sample (not live dictation)",
      order_id: order.id,
      requested: 20,
      confirmed: 15,
      shortage: 5,
      payable_paise: 45000,
      version: order.version,
      status: order.status,
      alternative_order: alternate.id,
      alternative_confirmed: 5,
      on_hand: stock.on_hand,
      reserved: stock.reserved,
      stale_acceptance_rejected: true,
      notifications: "Hindi distributor / Kannada retailer",
      ledger: "English; identical commercial data",
      summary: "/tmp/dealproof-master-summary.pdf",
    },
    null,
    2,
  ),
);
