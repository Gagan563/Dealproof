import { resetDemo } from "../../server/demo.js";
import { orderLedger, organizationLedger } from "../../server/ledger.js";
import express from "express";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import {
  clarifyStrength,
  extract,
  exceptionProposal,
  spokenCount,
} from "../../server/extraction.js";
import * as S from "../../server/service.js";
import { getPack, languageMetadata } from "../../server/language-packs.js";
import {
  extractLocalized,
  localizedCount,
  localizedStrength,
} from "../../server/localized-extraction.js";
import { confusablePairs } from "../../server/confusables.js";
import { reorderAmendments, reorderDraft } from "../../server/reorder.js";
import { maxWavBytes, transcribeWithWispr } from "./wispr.js";
const quantity = z.number().int().min(0).max(1000000);
const text = z.string().trim().min(1).max(10000);
const key = z.string().min(1).max(100);
const language = z
  .string()
  .refine((id) => Boolean(getPack(id)), "Unknown voice language mode")
  .optional();
const transcriptSchema = z
  .object({ transcript: text, language_mode: language })
  .strict();
const line = z
  .object({
    product_id: key,
    quantity: quantity.min(1),
    unit: z.enum(["strip", "tablet", "bottle", "box", "unit"]),
  })
  .strict();
const voiceCapture = z
  .object({
    language_mode: language,
    source: z.enum(["wispr-desktop", "wispr-api", "browser-mic", "pasted", "sample-phrase"]),
  })
  .strict();
const confirmSchema = z
  .object({
    wholesaler_id: key,
    items: z
      .array(line.extend({ expected_available_quantity: quantity.optional() }))
      .min(1)
      .max(100),
    transcript: text,
    delivery_preference: z.string().max(1000).nullable().optional(),
    delivery_address: z.string().trim().min(1).max(600).optional(),
    remember_delivery_address: z.boolean().optional(),
    additional_instructions: z.array(z.string().max(1000)).max(30).optional(),
    accept_partial: z.boolean(),
    confirmed: z.literal(true),
    idempotency_key: key,
    voice: voiceCapture
      .extend({
        base_order_id: key.optional(),
        clarifications: z
          .array(z.object({ source: text, answer: text.max(150) }).strict())
          .max(20)
          .optional(),
      })
      .optional(),
  })
  .strict()
  .refine(
    (v) => new Set(v.items.map((i) => i.product_id)).size === v.items.length,
    "Duplicate product lines",
  );
export function createApp(
  db,
  {
    secret, io, wisprKey = process.env.WISPR_API_KEY?.trim(), wisprFetch,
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
  app.use("/api", rateLimit({ windowMs: 60000, limit: 200 }));
  const route = (fn) => async (req, res, next) => {
    try {
      const r = await fn(req, res);
      if (!res.headersSent) res.json(r ?? { ok: true });
    } catch (e) {
      next(e);
    }
  };
  const parse = (schema, req) => schema.parse(req.body);
  const refresh = async () => {
    if (io) {
      const orgs = await db.all("SELECT id FROM organizations");
      for (const o of orgs) io.to(o.id).emit("refresh");
    }
  };
  app.get(
    "/api/health",
    route(async () => ({
      ok: true,
      database: db.mysql ? "mysql" : "sqlite-demo",
      prototype: true,
    })),
  );
  app.get("/api/demo-config", route(() => demoMode ? {
    enabled: true,
    accounts: ["retailer", "packer", "admin", "receiver"].map(role => ({
      role, email: role + "@dealproof.demo", password: demoPassword,
    })),
  } : { enabled: false }));
  app.post(
    "/api/login",
    rateLimit({ windowMs: 15 * 60000, limit: 30, skipSuccessfulRequests: true }),
    route(async (req) => {
      const { email, password } = parse(
        z.object({ email: z.email(), password: z.string().min(1).max(200) }),
        req,
      );
      const [user] = await db.all("SELECT * FROM users WHERE email=?", [email]);
      S.ensure(
        user && (await bcrypt.compare(password, user.password_hash)),
        "Invalid credentials",
        401,
      );
      const { password_hash, ...actor } = user;
      return {
        token: jwt.sign({ sub: actor.id }, secret, {
          expiresIn: "8h",
          issuer: "dealproof",
          audience: "procurement",
        }),
        user: actor,
      };
    }),
  );
  app.use("/api", async (req, res, next) => {
    try {
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      S.ensure(token, "Authentication required", 401);
      let claims;
      try {
        claims = jwt.verify(token, secret, {
          issuer: "dealproof",
          audience: "procurement",
          algorithms: ["HS256"],
        });
      } catch {
        throw new S.Fault(401, "Invalid or expired authentication");
      }
      const [u] = await db.all(
        "SELECT id,org_id,email,role FROM users WHERE id=?",
        [claims.sub],
      );
      S.ensure(u, "Unknown user", 401);
      req.actor = u;
      next();
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/demo/reset", route(async req => {
    S.ensure(demoMode, "Demo mode is disabled", 404);
    S.ensure(req.actor.role === "admin", "Administrator role required", 403);
    parse(z.object({ confirmed: z.literal(true) }).strict(), req);
    await resetDemo(db, req.actor);
    await refresh();
    return { ok: true };
  }));
  app.get("/api/orders/:id/ledger", route(req =>
    orderLedger(db, req.actor, key.parse(req.params.id))));
  app.get("/api/ledger", route(req => organizationLedger(db, req.actor)));
  app.get(
    "/api/voice",
    route(async () => ({ wispr_available: Boolean(wisprKey) })),
  );
  app.post(
    "/api/voice/transcribe",
    rateLimit({
      windowMs: 60000,
      limit: 8,
      keyGenerator: (req) => req.actor.id,
    }),
    (req, res, next) => {
      if (!req.is("audio/wav"))
        return next(new S.Fault(415, "Send an audio/wav recording."));
      next();
    },
    express.raw({ type: "audio/wav", limit: maxWavBytes, inflate: false }),
    route(async (req) =>
      transcribeWithWispr(req.body, req.query.language, wisprKey, wisprFetch),
    ),
  );
  app.get(
    "/api/me",
    route(async (req) => req.actor),
  );
  app.get(
    "/api/catalog",
    route(async () => S.catalog(db)),
  );
  app.get(
    "/api/wholesalers",
    route(async () =>
      db.all("SELECT * FROM organizations WHERE kind='wholesaler'"),
    ),
  );
  app.get(
    "/api/inventory",
    route(async (req) => {
      const wid = ["admin", "packer"].includes(req.actor.role)
        ? req.actor.org_id
        : z.string().parse(req.query.wholesaler_id);
      return (await S.inventory(db, wid)).map((i) => ({
        ...i,
        available: S.available(i),
      }));
    }),
  );
  app.get(
    "/api/catalog/confusables",
    route(async (req) => {
      S.ensure(req.actor.role === "admin", "Administrator role required", 403);
      return confusablePairs(await S.catalog(db));
    }),
  );
  app.get(
    "/api/delivery-default",
    route(async (req) => S.deliveryDefault(db, req.actor)),
  );
  app.get(
    "/api/languages",
    route(async () => languageMetadata()),
  );
  app.post(
    "/api/extract",
    route(async (req) => {
      S.ensure(req.actor.role === "retailer", "Retailer role required", 403);
      const { transcript, language_mode, wholesaler_id, base_order_id } = parse(
        transcriptSchema.extend({
          wholesaler_id: key.optional(),
          base_order_id: key.optional(),
        }),
        req,
      );
      const catalog = await S.catalog(db);
      const pack = getPack(language_mode);
      if (pack && reorderAmendments(transcript, pack) !== null) {
        S.ensure(wholesaler_id, "Choose a wholesaler first");
        const eligible =
          "retailer_id=? AND wholesaler_id=? AND status NOT IN ('cancelled','expired')";
        const matches = await db.all(
          "SELECT id,created_at FROM orders WHERE " +
            eligible +
            (base_order_id ? " AND id=?" : "") +
            " ORDER BY created_at DESC, id DESC LIMIT 8",
          [
            req.actor.org_id,
            wholesaler_id,
            ...(base_order_id ? [base_order_id] : []),
          ],
        );
        const base = matches[0];
        S.ensure(
          base,
          "No eligible confirmed order found with this wholesaler",
          422,
        );
        if (matches.length > 1 && !base_order_id)
          return { items: [], reorder_choices: matches, requires_review: true };
        const prior = await db.all(
          "SELECT product_id,requested AS quantity,unit FROM order_items WHERE order_id=? ORDER BY id",
          [base.id],
        );
        return {
          ...reorderDraft(transcript, catalog, pack, prior),
          base_order_id: base.id,
          reorder_baseline: prior,
        };
      }
      const reference = pack
        ? extractLocalized(transcript, catalog, pack)
        : undefined;
      return extract(transcript, catalog, undefined, undefined, reference);
    }),
  );
  app.post(
    "/api/clarify-strength",
    route(async (req) => {
      S.ensure(req.actor.role === "retailer", "Retailer role required", 403);
      const { source, answer, language_mode } = parse(
        z
          .object({
            source: text,
            answer: text.max(150),
            language_mode: language,
          })
          .strict(),
        req,
      );
      const catalog = await S.catalog(db);
      const match = language_mode
        ? localizedStrength(source, answer, catalog, getPack(language_mode))
        : clarifyStrength(source, answer, catalog);
      S.ensure(
        match,
        "Say one of the listed strengths, or choose the exact catalog product.",
        422,
      );
      return { product_id: match.id };
    }),
  );
  app.post(
    "/api/availability",
    route(async (req) => {
      const body = parse(
        z.object({ wholesaler_id: key, items: z.array(line).min(1).max(100) }),
        req,
      );
      return S.preview(db, body.wholesaler_id, body.items);
    }),
  );
  app.post(
    "/api/orders",
    route(async (req) => {
      const oid = await S.confirm(db, req.actor, parse(confirmSchema, req));
      await refresh();
      return S.detail(db, req.actor, oid);
    }),
  );
  app.get(
    "/api/orders",
    route(async (req) =>
      db.all(
        `SELECT * FROM orders WHERE ${["retailer", "receiver"].includes(req.actor.role) ? "retailer_id" : "wholesaler_id"}=? ORDER BY created_at DESC`,
        [req.actor.org_id],
      ),
    ),
  );
  app.get(
    "/api/orders/:id",
    route(async (req) => S.detail(db, req.actor, req.params.id)),
  );
  app.get(
    "/api/orders/:id/voice-receipt",
    route(async (req) => S.voiceReceipt(db, req.actor, req.params.id)),
  );
  const action = (path, schema, fn) =>
    app.post(
      `/api/orders/:id/${path}`,
      route(async (req) => {
        const result = await fn(
          db,
          req.actor,
          req.params.id,
          schema ? parse(schema, req) : undefined,
        );
        await refresh();
        return result ?? S.detail(db, req.actor, req.params.id);
      }),
    );
  action("cancel", null, S.cancel);
  action(
    "pack",
    z
      .object({
        item_id: key,
        reservation_id: key,
        event_key: key,
        barcode: key,
        batch_number: key,
        quantity,
        reason: z.string().max(1000).optional(),
        voice: voiceCapture.optional(),
        confirmed: z.literal(true),
      })
      .strict(),
    S.pack,
  );
  action("finish-packing", null, S.finishPacking);
  action("invoice", null, async (...args) => {
    await S.invoice(...args);
    return S.detail(...args.slice(0, 3));
  });
  action(
    "billing-check",
    z.object({ items: z.array(z.object({ item_id: key, quantity })).max(100) }),
    async (d, a, o, b) => S.billingCheck(d, a, o, b.items),
  );
  action("dispatch", null, async (...args) => {
    await S.dispatch(...args);
    return S.detail(...args.slice(0, 3));
  });
  action(
    "receive",
    z
      .object({
        items: z
          .array(z.object({ item_id: key, quantity, damaged: quantity }))
          .max(100),
        unexpected: z.array(z.string().min(1).max(500)).max(30),
        notes: z.string().max(2000),
        voice: voiceCapture.optional(),
        confirmed: z.literal(true),
      })
      .strict(),
    S.receive,
  );
  app.post(
    "/api/exception-preview",
    route(async (req) => {
      S.ensure(
        ["packer", "admin"].includes(req.actor.role),
        "Warehouse role required",
        403,
      );
      const { transcript, language_mode } = parse(transcriptSchema, req);
      const catalog = await S.catalog(db);
      if (language_mode)
        return localizedCount(
          transcript,
          catalog,
          "packing",
          getPack(language_mode),
          true,
        );
      const spoken = spokenCount(transcript, catalog, "packing");
      return spoken.intent || /\bpack(?:ed)?\b/i.test(transcript)
        ? spoken
        : exceptionProposal(transcript, catalog);
    }),
  );
  app.post(
    "/api/orders/:id/receipt-preview",
    route(async (req) => {
      S.ensure(
        ["retailer", "receiver"].includes(req.actor.role),
        "Receiver role required",
        403,
      );
      const order = await S.detail(db, req.actor, req.params.id);
      S.ensure(
        order.status === "dispatched",
        "Only dispatched orders can be received",
        409,
      );
      const { transcript, language_mode } = parse(transcriptSchema, req);
      const catalog = await S.catalog(db);
      const proposed = language_mode
        ? localizedCount(transcript, catalog, "receipt", getPack(language_mode))
        : spokenCount(transcript, catalog, "receipt");
      const item = order.items.find(
        (line) => line.product_id === proposed.product_id,
      );
      S.ensure(
        item && proposed.quantity !== null && proposed.unit === item.unit,
        "Say the exact catalog product and one count, for example ‘Dolo 650, two strips missing’.",
        422,
      );
      const received =
        proposed.intent === "missing"
          ? item.packed - proposed.quantity
          : proposed.quantity;
      S.ensure(
        received >= 0,
        "Missing quantity exceeds the parcel manifest",
        422,
      );
      return {
        item_id: item.id,
        product_id: item.product_id,
        received,
        ...(proposed.why_asked && { why_asked: proposed.why_asked }),
        requires_review: true,
      };
    }),
  );
  app.post(
    "/api/inventory/:id/adjust",
    route(async (req) => {
      await S.adjust(
        db,
        req.actor,
        req.params.id,
        parse(
          z
            .object({
              on_hand: quantity,
              reason: z.string().trim().min(5).max(1000),
              confirmed: z.literal(true),
            })
            .strict(),
          req,
        ),
      );
      await refresh();
    }),
  );
  app.post(
    "/api/inventory-preview",
    route(async (req) => {
      S.ensure(req.actor.role === "admin", "Admin required", 403);
      const { transcript } = parse(z.object({ transcript: text }), req);
      return {
        ...exceptionProposal(transcript, await S.catalog(db)),
        warning:
          "Proposed total on-hand count only. Select the batch and confirm an adjustment reason.",
      };
    }),
  );
  app.get(
    "/api/outstanding",
    route(async (req) => S.outstanding(db, req.actor)),
  );
  app.get(
    "/api/notifications",
    route(async (req) =>
      db.all("SELECT * FROM notifications WHERE org_id=? ORDER BY at DESC", [
        req.actor.org_id,
      ]),
    ),
  );
  app.get(
    "/api/analytics",
    route(async (req) => {
      const col = ["retailer", "receiver"].includes(req.actor.role)
        ? "retailer_id"
        : "wholesaler_id";
      const orders = await db.all(`SELECT * FROM orders WHERE ${col}=?`, [
        req.actor.org_id,
      ]);
      const ids = new Set(orders.map((o) => o.id));
      const items = (await db.all("SELECT * FROM order_items")).filter((i) =>
        ids.has(i.order_id),
      );
      const discrepancies = (
        await db.all("SELECT * FROM discrepancies")
      ).filter((i) => ids.has(i.order_id));
      const sum = (k) => items.reduce((s, i) => s + (i[k] || 0), 0);
      const finalized = orders.filter((o) =>
        ["packed", "invoiced", "dispatched", "delivered", "disputed"].includes(
          o.status,
        ),
      );
      const finished = new Set(finalized.map((o) => o.id));
      const fitems = items.filter((i) => finished.has(i.order_id));
      const requested = fitems.reduce((s, i) => s + i.requested, 0);
      const invoices = (await db.all("SELECT * FROM invoices")).filter((i) =>
        ids.has(i.order_id),
      );
      const notifications = (
        await db.all(
          "SELECT * FROM notifications WHERE kind IN ('known_shortage','physical_shortage')",
        )
      ).filter((n) => ids.has(n.order_id));
      const latency = notifications.map(
        (n) =>
          new Date(n.at) -
          new Date(orders.find((o) => o.id === n.order_id).created_at),
      );
      return {
        dataset: "Illustrative demo records; not business performance claims",
        total_orders: orders.length,
        finalized_orders: finalized.length,
        fill_rate: requested
          ? fitems.reduce((s, i) => s + i.packed, 0) / requested
          : null,
        known_shortage_rate: items.length
          ? discrepancies.filter((d) => d.kind === "known_shortage").length /
            items.length
          : null,
        physical_stock_discrepancy_rate: items.length
          ? discrepancies.filter((d) => d.kind === "physical_shortage").length /
            items.length
          : null,
        packing_discrepancies: discrepancies.filter(
          (d) => d.kind === "physical_shortage",
        ).length,
        potential_overbilling_prevented_paise: fitems.reduce(
          (s, i) => s + (i.requested - i.packed) * i.price_paise,
          0,
        ),
        verified_invoice_value_paise: invoices.reduce(
          (s, i) => s + i.total_paise,
          0,
        ),
        shortage_notification_latency_ms: latency.length
          ? latency.reduce((a, b) => a + b, 0) / latency.length
          : null,
        delivery_dispute_rate: orders.filter((o) =>
          ["delivered", "disputed"].includes(o.status),
        ).length
          ? orders.filter((o) => o.status === "disputed").length /
            orders.filter((o) => ["delivered", "disputed"].includes(o.status))
              .length
          : null,
        requested_units: sum("requested"),
      };
    }),
  );
  app.get(
    "/api/parcels/:id",
    route(async (req) => {
      const [p] = await db.all("SELECT * FROM parcels WHERE id=?", [
        req.params.id,
      ]);
      S.ensure(p, "Parcel not found", 404);
      const order = await S.detail(db, req.actor, p.order_id);
      S.ensure(
        S.hash(JSON.parse(p.manifest)) === p.digest,
        "Manifest integrity check failed",
        409,
      );
      return { parcel: p, order };
    }),
  );
  app.get(
    "/api/orders/:id/qr",
    route(async (req, res) => {
      const order = await S.detail(db, req.actor, req.params.id);
      S.ensure(order.parcel, "No dispatched parcel", 409);
      res
        .type("image/png")
        .send(
          await QRCode.toBuffer(
            `${process.env.PUBLIC_URL || "http://localhost:3000"}/?parcel=${order.parcel.id}`,
          ),
        );
    }),
  );
  app.get(
    "/api/orders/:id/invoice.pdf",
    route(async (req, res) => {
      const order = await S.detail(db, req.actor, req.params.id);
      S.ensure(order.invoice, "Invoice not generated", 404);
      const lines = await db.all(
        "SELECT * FROM invoice_items WHERE invoice_id=?",
        [order.invoice.id],
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${order.invoice.id}.pdf"`,
      );
      res.flushHeaders();
      const [anchor] = await db.all(
        "SELECT head_hash FROM invoice_chain_anchors WHERE invoice_id=?",
        [order.invoice.id],
      );
      const doc = new PDFDocument({ margin: 45 });
      doc.pipe(res);
      doc.fontSize(22).text("DealProof | Verified invoice");
      doc
        .moveDown()
        .fontSize(10)
        .text(
          "B2B procurement prototype - illustrative demo data. Tax: 0 (demo only).",
        );
      doc
        .text(`Invoice: ${order.invoice.id}`)
        .text(`Order: ${order.id}`)
        .moveDown();
      for (const line of lines) {
        const p = order.items.find((i) => i.id === line.order_item_id);
        doc.text(
          `${p.name} ${p.strength} | ${line.quantity} ${p.unit} | INR ${(line.price_paise / 100).toFixed(2)} each | INR ${((line.quantity * line.price_paise) / 100).toFixed(2)}`,
        );
      }
      doc
        .moveDown()
        .fontSize(15)
        .text(`Total INR ${(order.invoice.total_paise / 100).toFixed(2)}`);
      doc.moveDown().fontSize(10).text(
        anchor ? `SHA-256 hash chain at issue: ${anchor.head_hash.slice(0, 12)}` :
          "SHA-256 hash chain at issue: unavailable for this earlier invoice",
      );
      if (anchor) doc.fontSize(7).text(anchor.head_hash);
      doc.end();
    }),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "API route not found" }),
  );
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    const status =
      e instanceof z.ZodError ? 422 : e.status || e.statusCode || 500;
    if (status === 500) console.error(e);
    res.status(status).json({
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
