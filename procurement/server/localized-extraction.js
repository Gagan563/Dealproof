import {
  fallbackExtract,
  clarifyStrength,
  exceptionProposal,
  spokenCount,
} from "./extraction.js";
import { confusablePairs } from "./confusables.js";
import {
  canonicalVoice,
  normalizeUnicode,
  voicePhrases,
} from "./language-packs.js";

const maxQuantity = 1_000_000;
const saleUnit = "(strip|tablet|bottle|box|unit)";
const catalogName = (text, product) =>
  [product.name, ...product.aliases].some((name) => {
    const token = normalizeUnicode(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(
      "(?<![\\p{L}\\p{M}\\p{N}])" + token + "(?![\\p{L}\\p{M}\\p{N}])",
      "u",
    ).test(text);
  });

// The existing deterministic parser does catalog/strength resolution. Here we
// only interpret reviewable intent and attach the source words to its results.
function explicitStrength(text, product) {
  if (!product.strength) return true;
  const quantity = parseFloat(product.strength);
  if (!Number.isFinite(quantity)) return false;
  const numeric = String(quantity).replace(".", "\\.");
  return new RegExp(
    "(?<![\\w.])" +
      numeric +
      "(?![\\d.]|\\s*(?:strip|tablet|bottle|box|unit)\\b)",
    "u",
  ).test(text);
}
function whyAsked(catalog, ids) {
  return [
    ...new Set(
      confusablePairs(catalog)
        .filter((pair) => pair.product_ids.some((id) => ids.has(id)))
        .map(({ reason }) => reason),
    ),
  ].join(" ");
}

export function extractLocalized(text, catalog, pack, { previous = [] } = {}) {
  const draft = {
    items: previous.map((line) => ({ ...line })),
    issues: [],
    removals: [],
    delivery_preference: null,
    additional_instructions: [],
    requires_review: true,
    mode: "deterministic-fallback",
    warnings: [
      "Review catalog products, quantities and units before confirming.",
    ],
  };
  const issue = (phrase, question) => draft.issues.push({ phrase, question });
  const removalClauses = [];
  let correctionTarget;
  const carried = new Set(previous.map((item) => item.product_id));
  const phrases = [];
  for (const phrase of voicePhrases(text, pack)) {
    const previous = phrases.at(-1);
    if (
      previous &&
      new RegExp("^\\d+\\s+" + saleUnit + "\\b").test(phrase.canonical) &&
      !new RegExp("\\b" + saleUnit + "\\b").test(previous.canonical) &&
      catalog.some((product) => catalogName(previous.canonical, product))
    ) {
      previous.raw += ", " + phrase.raw;
      previous.canonical += " " + phrase.canonical;
    } else {
      phrases.push(phrase);
    }
  }
  for (const { raw, canonical } of phrases) {
    for (const part of canonical.split(/\s+and\s+/u)) {
      const clause = part.trim();
      if (!clause) continue;
      if (/\bremove\b/u.test(clause)) {
        correctionTarget = undefined;
        removalClauses.push({
          raw,
          clause: clause.replace(/\bremove\b/gu, "").trim(),
        });
        continue;
      }
      const base = clause.split(/\bactually\b/u, 1)[0].trim();
      if (base) {
        correctionTarget = undefined;
        const named = catalog.filter((product) => catalogName(base, product));
        if (new Set(named.map((product) => product.name)).size > 1) {
          issue(
            raw,
            "Dictate one product per phrase so the count can be matched to the exact SKU.",
          );
          continue;
        }
        const counts = [
          ...base.matchAll(
            new RegExp("(?<![\\w.,-])(\\d+)\\s*" + saleUnit + "\\b", "gu"),
          ),
        ];
        const count = counts.length === 1 ? counts[0] : null;
        const prefix = count ? base.slice(0, count.index).trimEnd() : "";
        const precedingNumber = prefix.match(/(?<![\w.])([0-9]+)$/u);
        const precedingStrength =
          precedingNumber &&
          named.some(
            (product) =>
              [product.strength, product.pack_size].some(
                (measure) => parseFloat(measure) === Number(precedingNumber[1]),
              ) && catalogName(prefix.slice(0, precedingNumber.index), product),
          );
        const validCount =
          count &&
          (!precedingNumber || precedingStrength) &&
          Number(count[1]) > 0 &&
          Number(count[1]) <= maxQuantity &&
          !/(?:[-−–]|\bminus|\bnegative|\bpoint)$/iu.test(prefix) &&
          !named.some(
            (product) =>
              Number(count[1]) === parseFloat(product.strength) &&
              catalogName(prefix, product),
          );
        const identity = validCount
          ? (
              base.slice(0, count.index) +
              " " +
              base.slice(count.index + count[0].length)
            ).trim()
          : base;
        const result = fallbackExtract(
          validCount && named.length ? count[0] + " of " + identity : base,
          catalog,
        );
        if (result.delivery_preference) draft.delivery_preference = raw;
        if (result.additional_instructions.length)
          draft.additional_instructions.push(raw);
        if (
          !named.length &&
          !result.delivery_preference &&
          !result.additional_instructions.length
        ) {
          issue(raw, "Say the exact catalog product and quantity.");
          continue;
        }
        for (const item of result.items) {
          if (!validCount) {
            item.quantity = null;
            item.clarification_required = true;
            item.clarification_question =
              "Say one order quantity with its sale unit, separately from the strength.";
          }
          const mentioned = new Set(named.map((product) => product.id));
          const product = catalog.find((entry) => entry.id === item.product_id);
          const missingStrength =
            product && !explicitStrength(identity, product);
          const warning = [
            whyAsked(catalog, mentioned),
            missingStrength && "The medicine strength was not stated.",
          ]
            .filter(Boolean)
            .join(" ");
          const line = {
            ...item,
            evidence: [raw],
            clarification_source: identity,
            ...(warning && { exact_choice_required: true, why_asked: warning }),
          };
          const previousIndex = item.product_id
            ? draft.items.findIndex(
                (current) => current.product_id === item.product_id,
              )
            : -1;
          if (previousIndex >= 0) {
            if (carried.delete(item.product_id) && validCount) {
              draft.items.splice(previousIndex, 1);
            } else {
              issue(
                raw,
                "This SKU appears more than once. Combine the quantities or dictate an explicit correction.",
              );
              continue;
            }
          }
          draft.items.push(line);
          correctionTarget = line;
        }
      }
      for (const correction of clause.split(/\bactually\b/u).slice(1)) {
        const value = correction
          .trim()
          .replace(/[?。]+$/u, "")
          .trim();
        if (!value) continue; // A trailing tag question has no replacement count.
        const match = value.match(
          new RegExp(
            "^(\\d+)(?:\\s+" +
              saleUnit +
              ")?(?:\\s+(?:bhejo|chahiye|instead)(?:\\s+of\\s+\\d+)?)?$",
          ),
        );
        const line = correctionTarget;
        const count = Number(match?.[1]);
        if (
          !match ||
          !line?.unit ||
          count < 1 ||
          count > maxQuantity ||
          (match[2] && match[2] !== line.unit)
        ) {
          issue(
            raw,
            "Repeat the correction as a single new quantity and the same sale unit.",
          );
          continue;
        }
        (line.corrections ??= []).push({
          before: line.quantity,
          after: count,
          unit: line.unit,
          phrase: raw,
        });
        line.quantity = count;
        if (
          line.product_id &&
          catalog.find((product) => product.id === line.product_id)?.unit ===
            line.unit
        ) {
          line.clarification_required = false;
          line.clarification_question = "";
        }
        if (!line.evidence.includes(raw)) line.evidence.push(raw);
      }
    }
  }

  for (const { raw, clause } of removalClauses) {
    const mentioned = fallbackExtract(clause, catalog).items[0];
    const targets = draft.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) =>
        mentioned?.product_id
          ? item.product_id === mentioned.product_id
          : mentioned?.product_name &&
            mentioned.product_name === item.product_name,
      );
    if (targets.length !== 1 || mentioned?.match_status === "unmatched") {
      issue(
        raw,
        "Clarify which draft line should be removed, or remove it manually.",
      );
      continue;
    }
    const { item, index } = targets[0];
    draft.removals.push({
      index,
      product_name: item.product_name,
      phrase: raw,
    });
  }
  return draft;
}

export function localizedStrength(source, answer, catalog, pack) {
  return clarifyStrength(
    canonicalVoice(source, pack),
    canonicalVoice(answer, pack),
    catalog,
  );
}

export function localizedCount(
  raw,
  catalog,
  kind,
  pack,
  allowPhysical = false,
) {
  const [initial, ...revisions] = canonicalVoice(raw, pack).split(
    /\bactually\b/u,
  );
  const text = initial
    .trim()
    .replace(/[,;.!?…—–]+$/u, "")
    .trim();
  const parsed = spokenCount(text, catalog, kind);
  const result =
    allowPhysical &&
    !parsed.intent &&
    !/\b(?:packed|received)\b/u.test(text) &&
    (!/\bmissing\b/u.test(text) || /\bphysically available\b/u.test(text))
      ? exceptionProposal(text, catalog)
      : parsed;
  let quantity = result.quantity;
  for (const revision of revisions) {
    const value = revision.replace(/^[,;:\s]+|[,;.!?।…\s]+$/gu, "").trim();
    if (!value) continue;
    const match = value.match(new RegExp("^(\\d+)(?:\\s+" + saleUnit + ")?$"));
    const count = Number(match?.[1]);
    if (
      quantity === null ||
      !match ||
      count > maxQuantity ||
      (match[2] && match[2] !== result.unit)
    ) {
      quantity = null;
      break;
    }
    quantity = count;
  }
  if (/\bremove\b/u.test(canonicalVoice(raw, pack))) quantity = null;
  const product = catalog.find((entry) => entry.id === result.product_id);
  const missingStrength = product && !explicitStrength(text, product);
  const warning = missingStrength
    ? "Say the medicine strength."
    : product && whyAsked(catalog, new Set([product.id]));
  return {
    ...result,
    quantity: missingStrength ? null : quantity,
    ...(warning && { why_asked: warning }),
    transcript: raw,
  };
}
