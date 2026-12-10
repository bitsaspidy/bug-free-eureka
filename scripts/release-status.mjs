// Decides whether the release workflow should publish: true when any publishable package has a
// version (other than the 0.0.0 placeholder) that is not on the npm registry yet. That happens only
// after a Changesets version PR is merged. Read-only: it queries the public registry, no auth.
// Writes `publish=true|false` to $GITHUB_OUTPUT when set. Run with `npm run release:status`.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const npmCli = process.env.npm_execpath;
if (!npmCli || !/npm-cli\.c?js$/.test(npmCli))
  throw new Error("Run this through npm: `npm run release:status`.");

const pending = [];
for (const dir of ["packages/core", "packages/express", "packages/cli"]) {
  const {
    name,
    version,
    private: isPrivate,
  } = JSON.parse(readFileSync(resolve(root, dir, "package.json"), "utf8"));
  if (isPrivate || version === "0.0.0") {
    console.log(`${name}@${version}: placeholder or private, not published`);
    continue;
  }
  const view = spawnSync(
    process.execPath,
    [npmCli, "view", `${name}@${version}`, "version", "--json"],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  const notFound = view.status !== 0 && /E404|404 Not Found/.test(`${view.stdout}${view.stderr}`);
  if (view.status !== 0 && !notFound) {
    throw new Error(
      `npm view ${name}@${version} failed:\n${view.stderr.trim().split("\n").slice(-5).join("\n")}`,
    );
  }
  // `npm view name@range` prints nothing (exit 0) when the package exists but the version doesn't.
  const published = view.status === 0 && view.stdout.trim() !== "";
  console.log(`${name}@${version}: ${published ? "already on npm" : "not on npm yet"}`);
  if (!published) pending.push(`${name}@${version}`);
}

const publish = pending.length > 0;
console.log(publish ? `To publish: ${pending.join(", ")}` : "Nothing to publish.");
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `publish=${publish}\n`);
