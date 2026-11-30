import { writeFile } from "node:fs/promises";
import { packs, catalogAliases } from "../server/language-packs.js";
import { languageCases } from "../tests/language-cases.js";

const fields = [
  "corrections",
  "cancel",
  "shortage",
  "didNotArrive",
  "units",
  "strengthSpeech",
  "strengthUnits",
  "reorder",
  "packing",
  "receiving",
  "conjunctions",
  "negativeWords",
  "deliveryPhrases",
];
const glossary = new Map();
function add(pack, category, input, meaning = "") {
  const row = JSON.stringify([category, input, meaning]);
  if (!glossary.has(row)) glossary.set(row, new Set());
  glossary.get(row).add(pack);
}
for (const pack of packs) {
  for (const [value, variants] of Object.entries(pack.numberWords))
    for (const term of variants) add(pack.id, "number", term, value);
  for (const field of fields) {
    if (Array.isArray(pack[field]))
      for (const term of pack[field]) add(pack.id, field, term);
    else
      for (const [term, value] of Object.entries(pack[field] ?? {}))
        add(pack.id, field, term, value);
  }
}
const output = [
  "# Human language verification",
  "",
  "All items below are machine-authored and unverified. This checklist is generated from the current language data and authored fixtures. Record sign-off in the test notes before regenerating the list.",
  "",
  "1. Have a fluent speaker check natural phrasing, spelling, number meanings, correction versus negation, exact product names, and unit distinctions. Check every term used by the pack. A disputed entry remains unverified or should be removed.",
  "2. In the intended Wispr platform, select the pack's proposed setting manually. Record each tested utterance and collect its actual transcript as documented in LANGUAGES.md. Check native and Romanized variants and verify the returned draft quantities and product IDs.",
  "3. Test read-aloud separately in the intended browser and voice. Only set `readAloudTested` after checking that the spoken SKU and quantities are correct.",
  "4. Document reviewer, platform, date, and results. Only after a fluent reviewer signs off on the pack may a human set `nativeSpeakerVerified: true`. Independently set `wisprSettingVerified: true` only after a human checks that setting in Wispr. The authored fixture count does not substitute for either sign-off.",
  "5. Rerun the fixture harness and review the UI status for the changed pack.",
  "",
  "## Settings",
  "",
  ...packs.map(
    (pack) => `- [ ] ${pack.displayName}: select ${pack.wisprSetting} in Wispr`,
  ),
  "",
  "## Vocabulary",
  "",
  ...[...glossary].map(([identity, modes]) => {
    const [category, input, meaning] = JSON.parse(identity);
    return `- [ ] ${category}: **${input}**${meaning ? " → " + meaning : ""} (${[...modes].join(", ")})`;
  }),
  "",
  "## Catalog aliases",
  "",
  ...Object.entries(catalogAliases.products).flatMap(([brand, scripts]) =>
    Object.entries(scripts).flatMap(([script, aliases]) =>
      aliases.map((alias) => `- [ ] ${brand} · ${script}: **${alias}**`),
    ),
  ),
  "",
  "## Full demo samples",
  "",
  ...packs.map((pack) => `- [ ] ${pack.id}: ${pack.demoTranscript}`),
  "",
  "## Authored fixtures",
  "",
  ...languageCases.map(
    (fixture) =>
      `- [ ] ${fixture.id} (${fixture.kind}): **${fixture.reference}**${fixture.source ? " · source: " + fixture.source : ""} → \`${JSON.stringify(fixture.expected)}\``,
  ),
  "",
];
await writeFile(
  new URL("../docs/LANGUAGE_VERIFICATION.md", import.meta.url),
  output.join("\n"),
);
