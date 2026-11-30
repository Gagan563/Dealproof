import { readFile, writeFile } from "node:fs/promises";
import { languageMetadata } from "../server/language-packs.js";
const table = [
  "| Mode | Readiness | Fixtures | Authored |",
  "| --- | --- | ---: | --- |",
  ...languageMetadata().map(p => `| ${p.displayName} | ${p.readiness} | ${p.fixtureCount} | ${p.authored} |`),
].join("\n");
for (const file of ["../../README.md", "../docs/LANGUAGES.md"]) {
  const url = new URL(file, import.meta.url);
  const text = await readFile(url, "utf8");
  await writeFile(url, text.replace(
    /<!-- language-readiness:start -->[\s\S]*?<!-- language-readiness:end -->/,
    `<!-- language-readiness:start -->\n${table}\n<!-- language-readiness:end -->`,
  ));
}
