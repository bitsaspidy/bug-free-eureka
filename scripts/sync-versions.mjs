// Copies each publishable package's package.json version into its `export const version` constant.
// Runs after `changeset version` (root script `version-packages`) so `--version`, report `toolVersion`
// and the exported `version` match the published package. `--check` only reports drift (exit 1).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const targets = [
  ["packages/core", "src/index.ts"],
  ["packages/express", "src/index.ts"],
  ["packages/cli", "src/version.ts"],
];
const check = process.argv.includes("--check");
const pattern = /export const version = "([^"]*)";/;
let drift = 0;

for (const [dir, file] of targets) {
  const { name, version } = JSON.parse(readFileSync(resolve(root, dir, "package.json"), "utf8"));
  const path = resolve(root, dir, file);
  const source = readFileSync(path, "utf8");
  const match = pattern.exec(source);
  if (!match) throw new Error(`${dir}/${file}: no \`export const version = "…";\` line found`);
  if (match[1] === version) continue;
  drift++;
  if (check) {
    console.error(`${name}: ${dir}/${file} says ${match[1]}, package.json says ${version}`);
  } else {
    writeFileSync(path, source.replace(pattern, `export const version = "${version}";`));
    console.log(`${name}: version constant set to ${version}`);
  }
}
if (check && drift > 0) {
  console.error("Run `node scripts/sync-versions.mjs` to fix.");
  process.exit(1);
}
