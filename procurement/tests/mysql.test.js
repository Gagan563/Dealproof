import { test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import * as S from "../server/service.js";
// Requires an EMPTY disposable database. Never point this at business records.
test(
  "MySQL migration, concurrent row locks, idempotency and complete reconciliation",
  { skip: !process.env.TEST_MYSQL_URL },
  async () => {
    const db = await database(process.env.TEST_MYSQL_URL);
    try {
      await db.migrate();
      await db.migrate();
      await seed(db);
      const [retailer] = await db.all(
        "SELECT id,org_id,role FROM users WHERE id='u1'",
      );
      const [admin] = await db.all(
        "SELECT id,org_id,role FROM users WHERE id='u2'",
      );
      const [packer] = await db.all(
        "SELECT id,org_id,role FROM users WHERE id='u3'",
      );
      const input = {
        wholesaler_id: "w1",
        items: [{ product_id: "p1", quantity: 40, unit: "strip" }],
        transcript: "forty strips of Dolo 650",
        accept_partial: true,
        confirmed: true,
        idempotency_key: S.id(),
      };
      const a = input,
        b = { ...input, idempotency_key: S.id() };
      const ids = await Promise.all([
        S.confirm(db, retailer, a),
        S.confirm(db, retailer, b),
      ]);
      const [stock] = await db.all("SELECT * FROM inventory WHERE id='w1-p1'");
      assert.equal(stock.reserved, 50);
      await Promise.all(ids.map((oid) => S.cancel(db, retailer, oid)));
      const same = {
        ...input,
        delivery_address: "Demo Shop, Main Road",
        remember_delivery_address: true,
        items: [{ product_id: "p1", quantity: 20, unit: "strip" }],
        idempotency_key: S.id(),
      };
      const dupe = await Promise.all([
        S.confirm(db, retailer, same),
        S.confirm(db, retailer, same),
      ]);
      assert.equal(dupe[0], dupe[1]);
      let order = await S.detail(db, packer, dupe[0]);
      assert.equal(order.delivery_address, "Demo Shop, Main Road");
      assert.deepEqual(await S.deliveryDefault(db, retailer), { address: order.delivery_address });
      const item = order.items[0],
        r = order.reservations[0];
      await S.pack(db, packer, order.id, {
        item_id: item.id,
        reservation_id: r.id,
        event_key: S.id(),
        barcode: item.barcode,
        batch_number: r.batch_number,
        quantity: 18,
        reason: "Two units physically unlocated",
        confirmed: true,
      });
      await S.finishPacking(db, packer, order.id);
      await S.invoice(db, admin, order.id);
      await S.dispatch(db, admin, order.id);
      order = await S.detail(db, retailer, order.id);
      assert.equal(order.invoice.total_paise, 54000);
      assert.equal(order.items[0].billed, 18);
      assert.equal(order.status, "dispatched");
      await S.receive(db, retailer, order.id, {
        items: [{ item_id: item.id, quantity: 18, damaged: 0 }],
        unexpected: [],
        notes: "Checked",
        confirmed: true,
      });
      assert.equal(
        (await S.detail(db, retailer, order.id)).status,
        "delivered",
      );
    } finally {
      await db.close();
    }
  },
);
