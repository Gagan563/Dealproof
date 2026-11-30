import express from "express";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import PDFDocument from "pdfkit";
import * as C from "./commercial.js";
import * as I from "./intelligence.js";
import * as S from "./service.js";
import { lock } from "./db.js";
import { getPack, canonicalVoice, languageMetadata } from "./language-packs.js";
import {
  extractLocalized,
  localizedStrength,
  localizedCount,
} from "./localized-extraction.js";
import { reorderDraft, reorderAmendments } from "./reorder.js";
import { languageChoices, notificationText } from "../shared/localization.js";
import { verifyVoiceEvents } from "./voice-receipts.js";
const key = z.string().min(1).max(100);
const quantity = z.number().int().min(0).max(1000000);
const price = z.number().int().min(0).max(100000000);
const language = z.enum(["en", "hi", "hinglish", "kn", "kanglish"]);
const transcript = z.string().min(1).max(10000);
const source = z.enum([
  "typed",
  "pasted",
  "wispr-desktop",
  "browser-mic",
  "sample-phrase",
]);
const item = z
  .object({
    product_id: key,
    quantity: quantity.min(1),
    unit: z.enum(["strip", "tablet", "bottle", "box", "unit"]),
    price_paise: price,
  })
  .strict();
const unique = (lines) =>
  new Set(lines.map((i) => i.product_id)).size === lines.length;
const submitSchema = z
  .object({
    wholesaler_id: key,
    transcript,
    language_mode: language,
    source,
    items: z.array(item).min(1).max(100).refine(unique, "Duplicate SKU"),
    idempotency_key: key,
    source_order_id: key.optional(),
    delivery_address: z.string().trim().min(1).max(600),
    notes: z.string().max(2000).optional(),
    reviewed: z.literal(true),
  })
  .strict();
const actionSchema = z
  .object({ version: z.number().int().positive(), idempotency_key: key })
  .strict();
export function createApp(
  db,
  {
    secret,
    io,
    demoMode = process.env.DEMO_MODE === "true",
    demoPassword = process.env.DEMO_PASSWORD || "DealProof-demo-2026!",
  } = {},
) {
  if (!secret || secret.length < 32)
    throw Error("JWT_SECRET must have at least 32 characters");
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    next();
  });
  app.use("/api", rateLimit({ windowMs: 60000, limit: 300 }));
  const route = (fn) => async (req, res, next) => {
    try {
      const data = await fn(req, res);
      if (!res.headersSent) res.json(data ?? { ok: true });
    } catch (e) {
      next(e);
    }
  };
  const preferred = async (uid) =>
    (
      await db.all(
        "SELECT language_mode FROM user_preferences WHERE user_id=?",
        [uid],
      )
    )[0]?.language_mode ?? null;
  const actorData = async (user) => ({
    ...C.publicActor(user),
    preferred_language: await preferred(user.id),
  });
  app.get(
    "/api/health",
    route(async () => {
      await db.all("SELECT 1 AS ok");
      return {
        ok: true,
        database: db.mysql ? "mysql" : "sqlite-demo",
        keyless: true,
      };
    }),
  );
  app.get(
    "/api/demo-config",
    route(() =>
      demoMode
        ? {
            enabled: true,
            accounts: [
              {
                role: "retailer",
                email: "retailer@dealproof.demo",
                password: demoPassword,
              },
              {
                role: "distributor",
                email: "admin@dealproof.demo",
                password: demoPassword,
              },
            ],
          }
        : { enabled: false },
    ),
  );
  app.post(
    "/api/login",
    rateLimit({ windowMs: 900000, limit: 30, skipSuccessfulRequests: true }),
    route(async (req) => {
      const { email, password } = z
        .object({ email: z.email(), password: z.string().min(1).max(200) })
        .strict()
        .parse(req.body);
      const [user] = await db.all("SELECT * FROM users WHERE email=?", [email]);
      S.ensure(
        user && (await bcrypt.compare(password, user.password_hash)),
        "Invalid credentials",
        401,
      );
      return {
        token: jwt.sign({ sub: user.id }, secret, {
          expiresIn: "8h",
          issuer: "dealproof",
          audience: "procurement",
        }),
        user: await actorData(user),
      };
    }),
  );
  app.use("/api", async (req, res, next) => {
    try {
      let claims;
      try {
        claims = jwt.verify(
          req.headers.authorization?.replace(/^Bearer /, ""),
          secret,
          {
            issuer: "dealproof",
            audience: "procurement",
            algorithms: ["HS256"],
          },
        );
      } catch {
        throw new S.Fault(401, "Invalid or expired authentication");
      }
      const [user] = await db.all(
        "SELECT id,org_id,email,role FROM users WHERE id=?",
        [claims.sub],
      );
      S.ensure(user, "Unknown user", 401);
      req.actor = await actorData(user);
      next();
    } catch (e) {
      next(e);
    }
  });
  const refresh = (order) => {
    if (io)
      for (const org of [order.retailer_id, order.wholesaler_id])
        io.to(org).emit("refresh");
  };
  app.get(
    "/api/me",
    route((req) => req.actor),
  );
  app.get(
    "/api/languages",
    route(() =>
      languageMetadata().filter((p) =>
        languageChoices.some((l) => l.id === p.id),
      ),
    ),
  );
  app.put(
    "/api/me/language",
    route(async (req) => {
      const { language_mode } = z
        .object({ language_mode: language })
        .strict()
        .parse(req.body);
      await db.run(
        db.mysql
          ? "INSERT INTO user_preferences VALUES (?,?) ON DUPLICATE KEY UPDATE language_mode=?"
          : "INSERT INTO user_preferences VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET language_mode=?",
        [req.actor.id, language_mode, language_mode],
      );
      return { ...req.actor, preferred_language: language_mode };
    }),
  );
  app.get(
    "/api/catalog",
    route(() => S.catalog(db)),
  );
  app.get(
    "/api/wholesalers",
    route(() =>
      db.all("SELECT id,name FROM organizations WHERE kind='wholesaler'"),
    ),
  );
  app.get(
    "/api/inventory",
    route(async (req) => {
      const distributor = req.actor.role === "distributor";
      const wid = distributor
        ? req.actor.org_id
        : key.parse(req.query.wholesaler_id);
      if (distributor && req.query.wholesaler_id)
        S.ensure(wid === req.query.wholesaler_id, "Access denied", 403);
      const rows = await S.inventory(db, wid);
      if (distributor)
        return rows.map((i) => ({ ...i, available: S.available(i) }));
      // Retailers see a published SKU listing, never private batches or stock controls.
      const byId = new Map();
      for (const row of rows) {
        if (!byId.has(row.product_id))
          byId.set(row.product_id, {
            product_id: row.product_id,
            name: row.name,
            strength: row.strength,
            pack_size: row.pack_size,
            unit: row.unit,
            price_paise: Number(row.price_paise),
            available: 0,
          });
        byId.get(row.product_id).available += S.available(row);
      }
      return [...byId.values()];
    }),
  );
  app.put(
    "/api/inventory/:id",
    route(async (req) => {
      C.role(req.actor, "distributor");
      const input = z
        .object({
          on_hand: quantity,
          price_paise: price,
          reason: z.string().trim().min(1).max(500),
        })
        .strict()
        .parse(req.body);
      await db.transaction(async (d) => {
        const [row] = await d.all(
          "SELECT * FROM inventory WHERE id=? AND wholesaler_id=?" + lock(d),
          [key.parse(req.params.id), req.actor.org_id],
        );
        S.ensure(row, "Inventory not found", 404);
        S.ensure(
          input.on_hand >= row.reserved + row.damaged + row.quarantined,
          "Cannot reduce stock below reserved, damaged and quarantined quantities",
          409,
        );
        await d.run(
          "UPDATE inventory SET on_hand=?,price_paise=?,updated_at=? WHERE id=?",
          [input.on_hand, input.price_paise, S.now(), row.id],
        );
        await S.audit(
          d,
          req.actor,
          "inventory_adjustment",
          row.id,
          row,
          input,
          input.reason,
        );
        if (input.on_hand !== row.on_hand)
          await d.run("INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?)", [
            S.id(),
            row.id,
            null,
            "adjustment",
            input.on_hand - row.on_hand,
            req.actor.id,
            S.now(),
          ]);
      });
    }),
  );
  app.post(
    "/api/extract",
    route(async (req) => {
      const input = z
        .object({
          transcript,
          language_mode: language,
          base_order_id: key.optional(),
          wholesaler_id: key.optional(),
        })
        .strict()
        .parse(req.body);
      const products = await S.catalog(db),
        pack = getPack(input.language_mode);
      if (reorderAmendments(input.transcript, pack) !== null) {
        C.role(req.actor, "retailer");
        S.ensure(
          input.base_order_id,
          "Choose an eligible previous order explicitly",
        );
        const base = await C.orderAccess(db, req.actor, input.base_order_id);
        S.ensure(
          base.wholesaler_id === input.wholesaler_id &&
            ["confirmed", "dispatched", "delivered"].includes(base.status),
          "Reorder source unavailable",
        );
        const prior = await db.all(
          "SELECT product_id,requested AS quantity,unit FROM order_items WHERE order_id=?",
          [base.id],
        );
        return {
          ...reorderDraft(input.transcript, products, pack, prior),
          base_order_id: base.id,
        };
      }
      return extractLocalized(input.transcript, products, pack);
    }),
  );
  app.post(
    "/api/clarify-strength",
    route(async (req) => {
      const input = z
        .object({
          source: transcript,
          answer: z.string().min(1).max(150),
          language_mode: language,
        })
        .strict()
        .parse(req.body);
      const result = localizedStrength(
        input.source,
        input.answer,
        await S.catalog(db),
        getPack(input.language_mode),
      );
      S.ensure(result, "Choose an exact catalog candidate");
      return result;
    }),
  );
  app.post(
    "/api/orders",
    route(async (req) => {
      const oid = await C.submit(db, req.actor, submitSchema.parse(req.body));
      const order = await C.detail(db, req.actor, oid);
      refresh(order);
      return order;
    }),
  );
  app.get(
    "/api/orders",
    route((req) => C.list(db, req.actor)),
  );
  app.get(
    "/api/orders/:id",
    route((req) => C.detail(db, req.actor, key.parse(req.params.id))),
  );
  app.post(
    "/api/orders/:id/propose",
    route(async (req) => {
      const input = actionSchema
        .extend({
          items: z
            .array(
              z
                .object({ product_id: key, quantity, price_paise: price })
                .strict(),
            )
            .min(1)
            .max(100)
            .refine(unique, "Duplicate SKU"),
          transcript: z.string().max(10000).optional(),
          language_mode: language.optional(),
          source: source.optional(),
        })
        .strict()
        .parse(req.body);
      await C.propose(db, req.actor, key.parse(req.params.id), input);
      const order = await C.detail(db, req.actor, req.params.id);
      refresh(order);
      return order;
    }),
  );
  app.post(
    "/api/orders/:id/voice-adjustment",
    route(async (req) => {
      C.role(req.actor, "distributor");
      const input = z
        .object({ transcript, language_mode: language })
        .strict()
        .parse(req.body);
      const order = await C.detail(db, req.actor, key.parse(req.params.id));
      const products = await S.catalog(db);
      const pack = getPack(input.language_mode);
      const missing = /\bmissing\b/.test(
        canonicalVoice(input.transcript, pack),
      );
      const count = localizedCount(
        input.transcript,
        products,
        missing ? "receipt" : "packing",
        pack,
        !missing,
      );
      S.ensure(
        count.product_id &&
          count.quantity !== null &&
          order.items.some((i) => i.product_id === count.product_id),
        "Clarify exact medicine, strength, quantity and sale unit",
      );
      const line = order.items.find((i) => i.product_id === count.product_id);
      const value =
        count.intent === "missing"
          ? line.requested - count.quantity
          : count.quantity;
      S.ensure(
        value >= 0 && value <= line.requested,
        "Adjustment exceeds requested quantity",
      );
      return {
        product_id: count.product_id,
        quantity: value,
        requires_review: true,
        transcript: input.transcript,
      };
    }),
  );
  for (const action of ["accept", "cancel", "reject", "dispatch", "deliver"])
    app.post(
      `/api/orders/:id/${action}`,
      route(async (req) => {
        await C.transition(
          db,
          req.actor,
          key.parse(req.params.id),
          action,
          actionSchema.parse(req.body),
        );
        const order = await C.detail(db, req.actor, req.params.id);
        refresh(order);
        return order;
      }),
    );
  app.get(
    "/api/orders/:id/history",
    route(async (req) => {
      await C.orderAccess(db, req.actor, key.parse(req.params.id));
      return verifyVoiceEvents(db, req.params.id);
    }),
  );
  app.get(
    "/api/unavailable",
    route((req) => C.shortages(db, req.actor)),
  );
  app.get(
    "/api/notifications",
    route(async (req) => {
      const rows = await db.all(
        "SELECT n.*,e.event_key,e.parameters,r.read_at FROM notifications n LEFT JOIN notification_events e ON e.notification_id=n.id LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=? WHERE n.org_id=? ORDER BY n.at DESC,n.id",
        [req.actor.id, req.actor.org_id],
      );
      return rows.map((row) => ({
        ...row,
        unread: !row.read_at,
        message: row.event_key
          ? notificationText(
              req.actor.preferred_language ?? "en",
              row.event_key,
              JSON.parse(row.parameters),
            )
          : row.message,
        original_language_note: !row.event_key,
      }));
    }),
  );
  app.post(
    "/api/notifications/read",
    route(async (req) => {
      const { ids } = z
        .object({ ids: z.array(key).max(200) })
        .strict()
        .parse(req.body);
      await db.transaction(async (d) => {
        for (const nid of new Set(ids)) {
          const [notification] = await d.all(
            "SELECT id FROM notifications WHERE id=? AND org_id=?",
            [nid, req.actor.org_id],
          );
          S.ensure(notification, "Notification not found", 404);
          await d.run(
            d.mysql
              ? "INSERT IGNORE INTO notification_reads VALUES (?,?,?)"
              : "INSERT OR IGNORE INTO notification_reads VALUES (?,?,?)",
            [nid, req.actor.id, S.now()],
          );
        }
      });
    }),
  );
  app.get(
    "/api/ledger",
    route(async (req) => {
      const orders = await C.list(db, req.actor);
      const entries = [];
      for (const order of orders)
        entries.push(await C.detail(db, req.actor, order.id));
      return {
        language: "en",
        payment_status: "Not recorded; payable is not proof of payment",
        entries,
      };
    }),
  );
  app.get(
    "/api/orders/:id/summary.pdf",
    route(async (req, res) => {
      const order = await C.detail(db, req.actor, key.parse(req.params.id));
      S.ensure(
        !order.historical &&
          ["confirmed", "dispatched", "delivered"].includes(order.status),
        "Summary requires an accepted commercial version",
        409,
      );
      const doc = new PDFDocument({ margin: 40, size: "A4" });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${order.id}-v${order.version}.pdf"`,
      );
      res.flushHeaders();
      doc.pipe(res);
      doc.fontSize(22).text("DealProof | Confirmed order summary");
      doc
        .fontSize(10)
        .text(
          "English commercial record. Not a GST tax invoice or proof of payment.",
        );
      doc
        .moveDown()
        .text(
          `Order: ${order.id} | Version: ${order.version} | Status: ${order.status}`,
        );
      for (const party of order.parties)
        doc.text(
          `${party.id === order.retailer_id ? "Retailer" : "Distributor"}: ${party.name} (${party.id})`,
        );
      doc.text(
        `Delivery address: ${order.delivery_preference || "Not provided"}`,
      );
      doc.text(`Created: ${order.created_at} | Updated: ${order.updated_at}`);
      const approvals = await db.all(
        "SELECT action,at FROM audit_logs WHERE entity_id=? AND action IN ('proposal','accept') ORDER BY at",
        [order.id],
      );
      for (const approval of approvals)
        doc.text(`${approval.action}: ${approval.at}`);
      doc.moveDown().fontSize(13).text("Confirmed medicines");
      for (const item of order.items.filter((i) => i.proposed > 0)) {
        doc
          .moveDown(0.5)
          .fontSize(10)
          .text(
            `${item.name} ${item.strength} | ${item.sku} (${item.product_id}) | ${item.pack_size}`,
          );
        doc.text(
          `${item.proposed} ${item.unit} x INR ${(item.price_paise / 100).toFixed(2)} = INR ${((item.proposed * item.price_paise) / 100).toFixed(2)}`,
        );
      }
      doc
        .moveDown()
        .text(
          `Tax: INR 0.00 (illustrative demo tax) | Payable: INR ${(order.total_paise / 100).toFixed(2)}`,
        );
      doc
        .moveDown()
        .fontSize(13)
        .text("Unavailable quantities (excluded from payable)");
      for (const item of order.items.filter((i) => i.shortage))
        doc
          .fontSize(10)
          .text(
            `${item.name} ${item.strength} | ${item.sku}: ${item.shortage} ${item.unit}`,
          );
      doc.end();
    }),
  );
  app.get(
    "/api/voice-stats",
    route((req) => I.voiceStats(db, req.actor)),
  );
  app.get(
    "/api/reorder-suggestions",
    route((req) => I.reorderSuggestions(db, req.actor)),
  );
  app.get(
    "/api/expiry-alerts",
    route((req) => {
      const days =
        req.query.days === undefined
          ? 90
          : z.coerce.number().int().min(1).max(3650).parse(req.query.days);
      return I.expiryAlerts(db, req.actor, days);
    }),
  );
  app.get(
    "/api/supplier-scores",
    route((req) => I.supplierScores(db, req.actor)),
  );
  app.get(
    "/api/orders/:id/whatsapp-summary",
    route((req) => I.whatsappSummary(db, req.actor, key.parse(req.params.id))),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "API route not found" }),
  );
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    const status =
      e instanceof z.ZodError ? 422 : e.status || e.statusCode || 500;
    if (status === 500) console.error(e.message);
    res
      .status(status)
      .json({
        code:
          status === 409
            ? "review_required"
            : status === 401
              ? "session_expired"
              : "request_error",
        error:
          status === 500
            ? "Internal server error"
            : e instanceof z.ZodError
              ? e.issues
                  .map((i) => `${i.path.join(".")}: ${i.message}`)
                  .join("; ")
              : e.message,
      });
  });
  return app;
}
