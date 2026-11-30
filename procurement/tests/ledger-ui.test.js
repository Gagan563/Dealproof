import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadComponent } from "./ui-loader.js";
import { translate } from "../shared/localization.js";
import { sumMinorUnits, parseRupees, formatMoney } from "../shared/money.js";
const {
  default: Ledger,
  orderReference,
  istDate,
  proposalTotals,
} = await loadComponent("PurchaseOrderLedger");
const order = {
  id: "DP-12345678-0000-4000-8000-000000000001",
  status: "awaiting_distributor",
  tax_paise: 0,
  items: [
    {
      product_id: "p1",
      name: "Dolo",
      strength: "650 mg",
      pack_size: "15 tablets",
      sku: "DP00001",
      requested: 20,
      proposed: 20,
      price_paise: 3000,
      unit: "strip",
    },
  ],
};
const proposal = [{ product_id: "p1", quantity: 8, price_paise: 3000 }];
test("distributor ledger: all nine localized columns, exact SKU, rupee prices and eight-strip payable exclude twelve unavailable", () => {
  for (const language of ["en", "hi", "hinglish", "kn", "kanglish"]) {
    const t = (key) => translate(language, key),
      html = renderToStaticMarkup(
        React.createElement(Ledger, {
          order,
          proposal,
          availability: [{ product_id: "p1", available: 15 }],
          onChange: () => {},
          t,
          editable: true,
        }),
      );
    assert.equal((html.match(/role="columnheader"/g) || []).length, 9);
    for (const expected of [
      "Dolo",
      "650 mg",
      "15 tablets",
      "DP00001",
      "8",
      "12 strip",
      "₹240.00",
      t("confirm_quantity"),
      t("available"),
      t("unavailable_items"),
    ])
      assert.ok(html.includes(expected), `${language}: ${expected}`);
    assert.ok(!html.includes("paise"));
    assert.ok(!html.includes('value="3000"'));
    assert.ok(html.includes('value="30.00"'));
    assert.ok(html.includes("data-label="));
    assert.deepEqual(proposalTotals(order, proposal), {
      requested: 60000,
      subtotal: 24000,
      tax: 0,
      total: 24000,
      unavailable: 1,
    });
  }
});
test("money input: integer minor units, decimal validation, safe-range protection and totals match backend helper", () => {
  for (const [text, expected] of [
    ["30.00", 3000],
    ["0.01", 1],
    ["30.1", 3010],
    ["0", 0],
    ["999.99", 99999],
  ])
    assert.equal(parseRupees(text), expected);
  for (const text of ["-1", "1.001", "1e3", "abc", "", "NaN", "1000001"])
    assert.equal(parseRupees(text), null);
  assert.equal(sumMinorUnits([{ proposed: 8, price_paise: 3000 }]), 24000);
  assert.equal(formatMoney(3000), "₹30.00");
  assert.throws(
    () =>
      sumMinorUnits([{ proposed: Number.MAX_SAFE_INTEGER, price_paise: 2 }]),
    RangeError,
  );
  assert.equal(
    proposalTotals(order, [
      { product_id: "p1", quantity: null, price_paise: 3000 },
    ]),
    null,
  );
  assert.equal(
    proposalTotals(order, [
      { product_id: "p1", quantity: 8, price_paise: null },
    ]),
    null,
  );
});
test("order references: colliding prefixes extend rather than becoming ambiguous; IST timestamps are explicit", () => {
  const other = "DP-12345678-1111-4000-8000-000000000002",
    ids = [order.id, other];
  assert.notEqual(orderReference(order.id, ids), orderReference(other, ids));
  assert.ok(orderReference(order.id, ids).length > 11);
  assert.ok(istDate("2026-11-30T00:00:00Z").includes("05:30"));
  assert.ok(istDate("2026-11-30T00:00:00Z").endsWith("IST"));
});
