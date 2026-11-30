import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
const directory = new URL(
  "../node_modules/.cache/dealproof-ui-tests/",
  import.meta.url,
);
export async function loadComponent(name) {
  await mkdir(directory, { recursive: true });
  const output = new URL(`${name}-${process.pid}.mjs`, directory);
  const result = await build({
    entryPoints: [
      fileURLToPath(new URL(`../web/src/${name}.jsx`, import.meta.url)),
    ],
    bundle: true,
    format: "esm",
    platform: "node",
    packages: "external",
    write: false,
    jsx: "automatic",
  });
  await writeFile(output, result.outputFiles[0].text);
  return import(output.href);
}
