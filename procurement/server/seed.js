import "dotenv/config";
import bcrypt from "bcryptjs";
import { database } from "./db.js";
export async function seed(db) {
  if ((await db.all("SELECT id FROM users")).length) return;
  const password = process.env.DEMO_PASSWORD || "DealProof-demo-2026!";
  await db.transaction(async (d) => {
    const orgs = [
      ["w1", "MedTrust Distribution", "wholesaler"],
      ["w2", "CareLink Wholesale", "wholesaler"],
      ["w3", "City Pharma Supply", "wholesaler"],
      ["r1", "Green Cross Pharmacy", "retailer"],
      ["r2", "Community Medicals", "retailer"],
    ];
    for (const o of orgs)
      await d.run("INSERT INTO organizations VALUES (?,?,?)", o);
    for (const [id, org, email, role] of [
      ["u1", "r1", "retailer@dealproof.demo", "retailer"],
      ["u2", "w1", "admin@dealproof.demo", "admin"],
      ["u3", "w1", "packer@dealproof.demo", "packer"],
      ["u4", "r1", "receiver@dealproof.demo", "receiver"],
      ["u5", "r2", "retailer2@dealproof.demo", "retailer"],
      ["u6", "w2", "admin2@dealproof.demo", "admin"],
      ["u7", "w3", "admin3@dealproof.demo", "admin"],
      ["u8", "w2", "packer2@dealproof.demo", "packer"],
      ["u9", "w3", "packer3@dealproof.demo", "packer"],
    ])
      await d.run("INSERT INTO users VALUES (?,?,?,?,?)", [
        id,
        org,
        email,
        await bcrypt.hash(password, 10),
        role,
      ]);
    const examples = [
      ["Dolo", "650 mg", "tablet", "15 tablets", "strip", 30, 50],
      ["Azithral", "500 mg", "tablet", "3 tablets", "strip", 100, 0],
      ["Benadryl", "", "syrup", "100 ml", "bottle", 120, 12],
      ["Cetirizine", "10 mg", "tablet", "10 tablets", "strip", 20, 60],
      ["Pantop", "40 mg", "tablet", "10 tablets", "strip", 80, 25],
      ["Dolo", "500 mg", "tablet", "15 tablets", "strip", 25, 40],
    ];
    const more = [
      "Amoxyl",
      "Calpol",
      "Allegra",
      "Montair",
      "Crocin",
      "Omez",
      "Telma",
      "Glycomet",
      "Amlong",
      "Atorva",
      "Shelcal",
      "Becosules",
      "ORS",
      "Betadine",
      "Digene",
      "Volini",
      "Ascoril",
      "Zincovit",
      "Electral",
    ];
    for (const name of more)
      examples.push([name, "", "illustrative", "1 unit", "unit", 50, 30]);
    for (let i = 0; i < examples.length; i++) {
      const [name, strength, form, pack, unit, price, stock] = examples[i],
        pid = `p${i + 1}`,
        bid = `b${i + 1}`;
      await d.run("INSERT INTO products VALUES (?,?,?,?,?,?,?,?)", [
        pid,
        name,
        name,
        strength,
        form,
        pack,
        unit,
        `DP${String(i + 1).padStart(5, "0")}`,
      ]);
      await d.run("INSERT INTO product_aliases VALUES (?,?,?)", [
        `a${i + 1}`,
        pid,
        name.toLowerCase(),
      ]);
      if (name === "Benadryl")
        await d.run("INSERT INTO product_aliases VALUES (?,?,?)", [
          "a-cough",
          pid,
          "cough syrup",
        ]);
      await d.run("INSERT INTO batches VALUES (?,?,?,?)", [
        bid,
        pid,
        `DEMO-${i + 1}`,
        "2030-12-31",
      ]);
      for (const wid of ["w1", "w2", "w3"])
        await d.run("INSERT INTO inventory VALUES (?,?,?,?,?,?,?,?,?,?)", [
          `${wid}-${pid}`,
          wid,
          bid,
          wid === "w1" ? stock : 40,
          0,
          0,
          0,
          price * 100,
          0,
          new Date().toISOString(),
        ]);
    }
  });
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const db = await database();
  await db.migrate();
  await seed(db);
  await db.close();
  console.log("Illustrative catalog and demo accounts seeded.");
}
