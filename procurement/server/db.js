import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";
const migrations = new URL("../migrations/", import.meta.url);
const schema = readdirSync(migrations)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(new URL(file, migrations), "utf8"))
  .join("\n");
export async function database(
  url = process.env.DATABASE_URL || "sqlite:dealproof-procurement.db",
) {
  if (url.startsWith("mysql:")) {
    const pool = mysql.createPool(url);
    const wrap = (c) => ({
      mysql: true,
      all: async (q, p = []) => (await c.execute(q, p))[0],
      run: async (q, p = []) => (await c.execute(q, p))[0],
    });
    return {
      ...wrap(pool),
      migrate: async () => {
        for (const q of schema
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean)) {
          try {
            await pool.query(q);
          } catch (e) {
            if (e.code !== "ER_DUP_KEYNAME") throw e;
          }
        }
      },
      transaction: async (fn) => {
        for (let attempt = 0; ; attempt++) {
          const c = await pool.getConnection();
          try {
            await c.beginTransaction();
            const result = await fn(wrap(c));
            await c.commit();
            return result;
          } catch (e) {
            await c.rollback();
            if (
              attempt >= 2 ||
              ![
                "ER_LOCK_DEADLOCK",
                "ER_LOCK_WAIT_TIMEOUT",
                "ER_DUP_ENTRY",
              ].includes(e.code)
            )
              throw e;
          } finally {
            c.release();
          }
        }
      },
      close: () => pool.end(),
    };
  }
  const c = new DatabaseSync(url.replace(/^sqlite:/, ""));
  c.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;",
  );
  const wrap = {
    mysql: false,
    all: async (q, p = []) => c.prepare(q).all(...p),
    run: async (q, p = []) => c.prepare(q).run(...p),
  };
  let tail = Promise.resolve();
  return {
    mysql: false,
    all: (q, p) => tail.then(() => wrap.all(q, p)),
    run: (q, p) => tail.then(() => wrap.run(q, p)),
    migrate: async () => {
      for (const q of schema
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean)) {
        try {
          c.exec(q);
        } catch (e) {
          if (!e.message.includes("already exists")) throw e;
        }
      }
    },
    transaction: (fn) => {
      const task = tail.then(async () => {
        c.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(wrap);
          c.exec("COMMIT");
          return result;
        } catch (e) {
          c.exec("ROLLBACK");
          throw e;
        }
      });
      tail = task.catch(() => {});
      return task;
    },
    close: async () => {
      await tail;
      c.close();
    },
  };
}
export const lock = (db) => (db.mysql ? " FOR UPDATE" : "");
