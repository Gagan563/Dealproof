import { readdirSync, readFileSync } from "node:fs";

const directory = new URL("../languages/", import.meta.url);
const read = (file) =>
  JSON.parse(readFileSync(new URL(file, directory), "utf8"));
export const catalogAliases = read("catalog-aliases.json");
export const packs = readdirSync(directory)
  .filter((file) => file.endsWith(".json") && file !== "catalog-aliases.json")
  .map(read);

const byId = new Map(packs.map((pack) => [pack.id, pack]));
export const getPack = (id) => byId.get(id);

export function languageMetadata() {
  return packs.map(
    ({
      id,
      displayName,
      scriptsHandled,
      wisprSetting,
      wisprSettingVerified,
      fixtureCount,
      authored,
      nativeSpeakerVerified,
      readAloudTested,
      exampleTranscript,
      demoTranscript,
    }) => ({
      id,
      displayName,
      scriptsHandled,
      wisprSetting,
      wisprSettingVerified,
      fixtureCount,
      authored,
      nativeSpeakerVerified,
      readAloudTested,
      exampleTranscript,
      demoTranscript,
      readiness: nativeSpeakerVerified
        ? "Verified"
        : fixtureCount
          ? "Experimental"
          : "Untested",
    }),
  );
}

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const boundary = "\\p{L}\\p{M}\\p{N}_";
const digitStarts = [0x966, 0xce6, 0xd66, 0xbe6, 0xc66];
const digitPattern = /[०-९೦-೯൦-൯௦-௯౦-౯]/gu;

export function normalizeUnicode(value) {
  return value
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .normalize("NFC")
    .replace(/−/gu, "-")
    .replace(digitPattern, (digit) => {
      const code = digit.codePointAt(0);
      return String(
        code - digitStarts.find((start) => code >= start && code <= start + 9),
      );
    })
    .toLowerCase()
    .replace(/\p{White_Space}+/gu, " ")
    .trim();
}

function compile(pack) {
  const entries = new Map();
  const set = (term, value) => entries.set(normalizeUnicode(term), value);
  for (const [number, terms] of Object.entries(pack.numberWords)) {
    for (const term of terms) {
      const existing = entries.get(normalizeUnicode(term));
      if (existing !== undefined && existing !== number)
        throw new Error(`Ambiguous number vocabulary in ${pack.id}: ${term}`);
      set(term, number);
    }
  }
  for (const [term, unit] of Object.entries(pack.units)) set(term, unit);
  for (const [term, unit] of Object.entries(pack.strengthUnits))
    set(term, unit);
  for (const term of pack.negativeWords) set(term, "negative");
  for (const term of pack.conjunctions) set(term, "and");
  for (const term of pack.didNotArrive) set(term, "missing");
  for (const term of pack.shortage) set(term, "missing");
  for (const term of pack.packing) set(term, "packed");
  for (const term of pack.receiving) set(term, "received");
  for (const term of pack.cancel) set(term, "remove");
  for (const term of pack.corrections) set(term, "actually");
  for (const [term, strength] of Object.entries(pack.strengthSpeech))
    set(term, String(strength));
  for (const [phrase, intent] of Object.entries(pack.deliveryPhrases ?? {}))
    set(phrase, intent);
  const aliases = new Map();
  for (const [brand, scripts] of Object.entries(catalogAliases.products)) {
    for (const script of pack.scriptsHandled) {
      const keys = script === "Latin" ? ["Latin", "Romanized"] : [script];
      for (const aliasScript of keys) {
        for (const term of scripts[aliasScript] ?? []) {
          const key = normalizeUnicode(term);
          if (!aliases.has(key)) aliases.set(key, new Set());
          aliases.get(key).add(brand.toLowerCase());
        }
      }
    }
  }
  for (const [term, brands] of aliases) {
    if (brands.size === 1) set(term, [...brands][0]);
  }
  const terms = [...entries.keys()].sort((a, b) => b.length - a.length);
  return {
    entries,
    token: new RegExp(
      "(?<![" +
        boundary +
        "])(?:" +
        terms.map(escape).join("|") +
        ")(?![" +
        boundary +
        "])",
      "gu",
    ),
  };
}
const compiled = new Map(packs.map((pack) => [pack.id, compile(pack)]));

// Lexical matching uses complete Unicode words and longest phrases. Preserve decimal
// punctuation and sentence boundaries so "1.5" cannot be read as "5".
export function canonicalVoice(text, pack) {
  const { entries, token } = compiled.get(pack.id);
  return normalizeUnicode(text)
    .replace(token, (word) => entries.get(word))
    .replace(/[।॥]/gu, ";")
    .replace(/[“”‘’"()؟]/gu, " ");
}

const splitPhrases = /[;\n!।॥…]+|(?<!\d)[,.]|[,.](?!\d)|[—–]/gu;

export function voicePhrases(text, pack) {
  const clauses = [];
  for (const raw of text
    .split(splitPhrases)
    .map((part) => part.trim())
    .filter(Boolean)) {
    const canonical = canonicalVoice(raw, pack);
    if (
      clauses.length &&
      /^(?:actually|remove)$/.test(clauses.at(-1).canonical)
    ) {
      clauses.at(-1).raw += ", " + raw;
      clauses.at(-1).canonical += " " + canonical;
    } else {
      clauses.push({ raw, canonical });
    }
  }
  return clauses;
}
