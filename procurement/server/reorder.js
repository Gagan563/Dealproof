import { extractLocalized } from "./localized-extraction.js";
import { canonicalVoice, normalizeUnicode } from "./language-packs.js";

function normalizedPrefix(input, term) {
  return (
    input === term ||
    input.startsWith(term + " ") ||
    [",", ";", ":", "—", "…", "."].some((punctuation) =>
      input.startsWith(term + punctuation),
    )
  );
}

export function reorderAmendments(transcript, pack) {
  const normalized = normalizeUnicode(transcript);
  const trigger = pack.reorder
    .map(normalizeUnicode)
    .sort((a, b) => b.length - a.length)
    .find((term) => normalizedPrefix(normalized, term));
  if (!trigger) return null;
  return normalized
    .slice(trigger.length)
    .replace(/^[,;:.…—\s]+/u, "")
    .replace(/^(?:but|except|par|lekin)\s+/u, "");
}

function baselineItem(product, line) {
  return {
    product_id: product.id,
    product_name: product.name,
    brand: product.brand,
    strength: product.strength,
    formulation: product.formulation,
    pack_size: product.pack_size,
    quantity: line.quantity,
    unit: line.unit,
    match_status: "matched",
    evidence: [],
  };
}

export function reorderDraft(transcript, catalog, pack, prior) {
  const amendments = reorderAmendments(transcript, pack);
  if (amendments === null) return null;
  const valid = prior.filter((line) =>
    catalog.some(
      (product) => product.id === line.product_id && product.unit === line.unit,
    ),
  );
  const previous = valid.map((line) =>
    baselineItem(
      catalog.find((product) => product.id === line.product_id),
      line,
    ),
  );
  const priorById = new Map(previous.map((line) => [line.product_id, line]));

  // In a reorder, a name plus a bare count can refer to the exact item
  // from the chosen past order. Never infer a unit or strength for a new SKU.
  const spoken = canonicalVoice(amendments, pack).split(/[,;.!।]+|\band\b/u);
  const expanded = spoken
    .map((clause) => {
      const words = clause.trim();
      const bare = words.match(/^(.+?)\s+(\d+)$/u);
      if (!bare) return words;
      const matches = previous.filter(
        (item) => normalizeUnicode(item.product_name) === bare[1],
      );
      if (
        matches.length !== 1 ||
        catalog.some(
          (candidate) =>
            normalizeUnicode(candidate.name) === bare[1] &&
            [candidate.strength, candidate.pack_size].some(
              (measure) => parseFloat(measure) === Number(bare[2]),
            ),
        )
      )
        return words;
      const item = matches[0];
      return `${bare[2]} ${item.unit} of ${item.product_name} ${item.strength}`;
    })
    .filter(Boolean)
    .join("; ");
  // Parsing the prior lines separately keeps reviewable removal proposals able
  // to refer to carried lines, even when the spoken amendment is removal-only.
  const reviewed = extractLocalized(expanded, catalog, pack, { previous });
  reviewed.issues.push(
    ...prior
      .filter((line) => !priorById.has(line.product_id))
      .map((line) => ({
        phrase: line.product_id,
        question:
          "This prior SKU or sale unit is no longer in the catalog. Choose a current exact SKU.",
      })),
  );
  // Expanded phrases are synthesized for parsing. Store only the real input as evidence.
  for (const item of reviewed.items) {
    if (item.evidence.length) item.evidence = [transcript];
    for (const correction of item.corrections ?? [])
      correction.phrase = transcript;
  }
  for (const removal of reviewed.removals) removal.phrase = transcript;
  reviewed.diff = reviewed.items.flatMap((line, index) => {
    const old = priorById.get(line.product_id);
    if (reviewed.removals.some((removal) => removal.index === index))
      return [
        {
          kind: "removed",
          name: line.product_name,
          before: old?.quantity ?? line.quantity,
          after: 0,
          unit: line.unit,
        },
      ];
    if (!line.product_id || line.quantity === null) return [];
    if (!old || old.quantity !== line.quantity)
      return [
        {
          kind: old ? "changed" : "added",
          name: line.product_name,
          before: old?.quantity ?? 0,
          after: line.quantity,
          unit: line.unit,
        },
      ];
    return [];
  });
  return reviewed;
}
