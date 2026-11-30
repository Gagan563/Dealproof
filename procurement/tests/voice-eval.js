import { readFile } from "node:fs/promises";
import { database } from "../server/db.js";
import { seed } from "../server/seed.js";
import { catalog } from "../server/service.js";
import {
  clarifyStrength,
  fallbackExtract,
  spokenCount,
} from "../server/extraction.js";
import { getPack, packs } from "../server/language-packs.js";
import {
  extractLocalized,
  localizedCount,
  localizedStrength,
} from "../server/localized-extraction.js";
import { reorderDraft } from "../server/reorder.js";
import { languageCases } from "./language-cases.js";
import { voiceCases } from "./voice-cases.js";

const recordings = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], "utf8"))
  : {};
const db = await database("sqlite::memory:");
try {
  await db.migrate();
  await seed(db);
  const products = await catalog(db);
  function evaluate(kind, text) {
    if (kind === "order")
      return fallbackExtract(text, products).items.map(
        ({ product_id, quantity, unit }) => [product_id, quantity, unit],
      );
    if (kind === "strength")
      return (
        clarifyStrength("Dolo ke das strips bhejo", text, products)?.id ?? null
      );
    const result = spokenCount(text, products, kind);
    return [result.product_id, result.quantity, result.intent ?? null];
  }
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const normalized = (value) => value.trim().toLowerCase().replace(/\s+/g, " ");
  const errors = {
    reference_extraction: 0,
    transcription: 0,
    recorded_extraction: 0,
  };
  let recorded = 0;
  voiceCases.forEach(([kind, reference, expected], index) => {
    const id = index + 1;
    const actual = evaluate(kind, reference);
    if (!equal(actual, expected)) {
      errors.reference_extraction++;
      console.log(JSON.stringify({ id, kind, reference, expected, actual }));
    }
    if (typeof recordings[id] === "string") {
      recorded++;
      if (normalized(recordings[id]) !== normalized(reference))
        errors.transcription++;
      if (!equal(evaluate(kind, recordings[id]), expected)) {
        errors.recorded_extraction++;
        console.log(
          JSON.stringify({ id, recorded_transcript: recordings[id], expected }),
        );
      }
    }
  });
  console.log(
    JSON.stringify({
      fixtures: voiceCases.length,
      recorded,
      ...errors,
      note: recorded
        ? "Transcription counts any wording change, including formatting punctuation."
        : "No audio transcripts supplied. Extraction only.",
    }),
  );
  const demoItems = [
    ["p1", 20, "strip"],
    ["p2", 10, "strip"],
    ["p3", 5, "bottle"],
    ["p4", 30, "strip"],
    ["p5", 15, "strip"],
  ];
  for (const pack of packs) {
    const example = languageCases.find(({ id }) => id === pack.id + "-1");
    if (!example || example.reference !== pack.exampleTranscript)
      throw Error(`Starter utterance is missing an authored fixture for ${pack.id}`);
    const demo = extractLocalized(pack.demoTranscript, products, pack);
    const items = demo.items.map(({ product_id, quantity, unit }) => [
      product_id,
      quantity,
      unit,
    ]);
    if (
      !equal(items, demoItems) ||
      demo.issues.length > 0 ||
      !demo.delivery_preference ||
      demo.additional_instructions.length !== 1
    ) {
      process.exitCode = 1;
      console.log(JSON.stringify({
        demo: pack.id,
        items,
        issues: demo.issues,
        delivery: demo.delivery_preference,
        instructions: demo.additional_instructions,
      }));
    }
  }

  const rows = packs.map((pack) => ({
    language: pack.displayName,
    fixtures: 0,
    extractionErrors: 0,
    recorded: 0,
    transcriptDifferences: 0,
    recordedExtractionErrors: 0,
  }));
  function evaluatePack(fixture, input) {
    const pack = getPack(fixture.pack);
    if (fixture.kind === "strength")
      return (
        localizedStrength(fixture.source, input, products, pack)?.id ?? null
      );
    if (["packing", "receipt"].includes(fixture.kind)) {
      const result = localizedCount(input, products, fixture.kind, pack);
      return [result.product_id, result.quantity, result.intent ?? null];
    }
    const result =
      fixture.kind === "reorder"
        ? reorderDraft(input, products, pack, [
            { product_id: "p1", quantity: 10, unit: "strip" },
          ])
        : extractLocalized(input, products, pack);
    if (!result) return null;
    if (fixture.kind === "cancel")
      return [result.items.length, result.removals.map(({ index }) => index)];
    if (fixture.kind === "issues")
      return [result.items.length, result.issues.length];
    return result.items.map(({ product_id, quantity, unit }) => [
      product_id,
      quantity,
      unit,
    ]);
  }
  for (const fixture of languageCases) {
    const row = rows[packs.findIndex((pack) => pack.id === fixture.pack)];
    row.fixtures++;
    const actual = evaluatePack(fixture, fixture.reference);
    if (!equal(actual, fixture.expected)) {
      row.extractionErrors++;
      console.log(
        JSON.stringify({
          fixture: fixture.id,
          reference: fixture.reference,
          expected: fixture.expected,
          actual,
        }),
      );
    }
    const recordedTranscript = recordings[fixture.id];
    if (typeof recordedTranscript === "string") {
      row.recorded++;
      if (normalized(recordedTranscript) !== normalized(fixture.reference))
        row.transcriptDifferences++;
      if (!equal(evaluatePack(fixture, recordedTranscript), fixture.expected))
        row.recordedExtractionErrors++;
    }
  }
  console.table(rows);
  if (
    rows.some(
      (row, index) =>
        row.extractionErrors || row.fixtures !== packs[index].fixtureCount,
    )
  )
    process.exitCode = 1;
  if (errors.reference_extraction) process.exitCode = 1;
} finally {
  await db.close();
}
