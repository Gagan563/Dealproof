import "dotenv/config";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { database } from "./db.js";
import { createRuntime } from "./runtime.js";
import { seed } from "./seed.js";
const secret = process.env.JWT_SECRET ||
  (process.env.GENERATE_DEMO_JWT_SECRET === "true" ? randomBytes(32).toString("hex") : "");
if (!secret || secret.length < 32)
  throw Error("Set JWT_SECRET (32+ characters) in .env before starting.");
const db = await database();
await db.migrate();
if (process.env.SEED_DEMO === "true") await seed(db);
const { app, server, io } = createRuntime(db, secret);
const dist = fileURLToPath(new URL("../dist", import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("/{*path}", (req, res) => res.sendFile(`${dist}/index.html`));
} else {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({
    root: fileURLToPath(new URL("../web", import.meta.url)),
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
server.listen(Number(process.env.PORT || 3000), process.env.BIND_HOST || "127.0.0.1", () =>
  console.log(
    `DealProof procurement: http://localhost:${process.env.PORT || 3000} (${db.mysql ? "MySQL" : "SQLite demo"})`,
  ),
);

async function shutdown() {
  await new Promise((resolve) => io.close(resolve));
  await db.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
