import { catalogAliases, normalizeUnicode } from "./language-packs.js";

const groups = {
  b: "1",
  f: "1",
  p: "1",
  v: "1",
  c: "2",
  g: "2",
  j: "2",
  k: "2",
  q: "2",
  s: "2",
  x: "2",
  z: "2",
  d: "3",
  t: "3",
  l: "4",
  m: "5",
  n: "5",
  r: "6",
};
export const normalizedName = (value) =>
  normalizeUnicode(value).replace(/[^a-z0-9]/gu, "");

export function phoneticKey(value) {
  const name = normalizedName(value);
  if (name.length < 4) return "";
  let previous = groups[name[0]];
  let key = name[0];
  for (const letter of name.slice(1)) {
    const group = groups[letter];
    if (group && group !== previous) key += group;
    previous = group;
  }
  return key.length >= 3 ? key : "";
}
function nearName(a, b) {
  if (a.length < 4 || b.length < 4) return false;
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0,
    j = 0,
    differences = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      differences++;
      if (a.length >= b.length) i++;
      if (b.length >= a.length) j++;
    }
  }
  return differences + a.length - i + b.length - j <= 1;
}
function closeMeasure(a, b) {
  const left = normalizeUnicode(a).match(/^(\d+(?:\.\d+)?)\s*(\S+)$/u);
  const right = normalizeUnicode(b).match(/^(\d+(?:\.\d+)?)\s*(\S+)$/u);
  if (!left || !right || left[2] !== right[2]) return false;
  const scale = Math.max(Number(left[1]), Number(right[1]));
  return Math.abs(Number(left[1]) - Number(right[1])) <= scale * 0.1;
}

export function confusablePairs(catalog) {
  const inventory = catalog.map((product) => {
    // Native spellings in the pack are linked to this reviewed English
    // catalog label. Use its Romanized form plus catalog alias spellings.
    const aliases = catalogAliases.products[product.name];
    const variants = [
      product.name,
      ...product.aliases,
      ...(aliases?.Romanized ?? []),
    ];
    return {
      product,
      names: [...new Set(variants.map(normalizedName).filter(Boolean))],
    };
  });
  const pairs = [];
  for (let i = 0; i < inventory.length; i++) {
    for (const b of inventory.slice(i + 1)) {
      const a = inventory[i];
      const sameName =
        normalizedName(a.product.name) === normalizedName(b.product.name);
      const near = a.names.some((name) =>
        b.names.some((other) => nearName(name, other)),
      );
      const sounded = a.names.some(
        (name) =>
          phoneticKey(name) &&
          b.names.some((other) => phoneticKey(name) === phoneticKey(other)),
      );
      if (!sameName && !near && !sounded) continue;
      const reason = sameName
        ? "These catalog variants share the same product name"
        : near
          ? "These catalog spellings are close"
          : "These catalog names have similar phonetic keys";
      const measurements = [
        closeMeasure(a.product.strength, b.product.strength) &&
          "similar strengths",
        closeMeasure(a.product.pack_size, b.product.pack_size) &&
          "similar pack sizes",
      ].filter(Boolean);
      pairs.push({
        product_ids: [a.product.id, b.product.id],
        reason:
          reason +
          (measurements.length
            ? " and have " + measurements.join(" and ")
            : "") +
          ".",
      });
    }
  }
  return pairs;
}
