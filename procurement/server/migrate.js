import "dotenv/config";
import { database } from "./db.js";
const db = await database();
await db.migrate();
await db.close();
console.log("Migration complete.");
