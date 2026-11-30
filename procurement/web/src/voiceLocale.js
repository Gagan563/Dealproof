// Mixed modes use one base locale for capture and their own parser vocabulary.
const locales = {
  en: ["English (India)", "en-IN", "en"],
  hi: ["Hindi", "hi-IN", "hi"],
  kn: ["Kannada", "kn-IN", "kn"],
  ml: ["Malayalam", "ml-IN", ""],
  ta: ["Tamil", "ta-IN", ""],
  te: ["Telugu", "te-IN", ""],
};
const baseModes = { hinglish: "hi", kanglish: "kn", manglish: "ml", tanglish: "ta", tenglish: "te" };

export function voiceLocale(mode) {
  const [label, browserTag, wisprCode] = locales[baseModes[mode] ?? mode] ?? locales.en;
  return { label, browserTag, wisprCode };
}
