// Shared with the authoritative backend. All arithmetic remains integer paise.
export function sumMinorUnits(items, field = "proposed") {
  const total = items.reduce(
    (sum, item) => sum + item[field] * item.price_paise,
    0,
  );
  if (!Number.isSafeInteger(total) || total < 0)
    throw new RangeError("Amount exceeds safe integer range");
  return total;
}
export function parseRupees(value) {
  if (!/^\d+(?:\.\d{0,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) && minor <= 100000000 ? minor : null;
}
export function rupeesText(minor) {
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}
export function formatMoney(minor) {
  return `₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100)}`;
}
