// Release check for the publishable packages (WO-010). Run after `npm run build`:
//   npm run verify:packages              # pack, contents, publint, attw, clean install
//   npm run verify:packages -- --no-install
// 1. Packs core, express and cli into .pack/ (the real tarballs, LICENSE included).
// 2. Allows only dist/, README.md, LICENSE, package.json (+ cli schema/) in each tarball,
//    rejects tests, fixtures and sources, rejects build-machine paths in any file or source map,
//    and rejects Zod in the published types.
// 3. Runs publint and @arethetypeswrong/cli on each tarball.
// 4. Installs the three tarballs into a fresh temp project and checks ESM import, CJS require,
//    `bug-free-eureka --version` and `bug-free-eureka audit` (examples/quickstart).
// Spawns node directly (no shell), so paths with spaces work on Windows, macOS and Linux.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const outDir = join(root, ".pack");
const packages = [
  { dir: "packages/core", extra: [] },
  { dir: "packages/express", extra: [] },
  { dir: "packages/cli", extra: ["schema/"] },
];
const failures = [];
const fail = (msg) => {
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
};

function npm(args, cwd) {
  // `npm run` sets npm_execpath to npm's JS entry point; running it with node avoids a shell.
  const npmCli = process.env.npm_execpath;
  if (!npmCli || !/npm-cli\.c?js$/.test(npmCli)) {
    throw new Error("Run this through npm: `npm run verify:packages`.");
  }
  return spawnSync(process.execPath, [npmCli, ...args], { cwd, encoding: "utf8" });
}
function nodeBin(pkg, bin, args, cwd = root) {
  const manifest = JSON.parse(
    readFileSync(join(root, "node_modules", pkg, "package.json"), "utf8"),
  );
  const entry = join(
    root,
    "node_modules",
    pkg,
    typeof manifest.bin === "string" ? manifest.bin : manifest.bin[bin],
  );
  return spawnSync(process.execPath, [entry, ...args], { cwd, encoding: "utf8" });
}
function show(result) {
  return `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n").slice(-15).join("\n");
}

// Path fragments that must never appear in a published file.
const leakNeedles = [
  ...new Set(
    [root, homedir()].flatMap((p) => [p, p.replaceAll("\\", "/"), p.replaceAll("\\", "\\\\")]),
  ),
]
  .filter((p) => p.length > 3)
  .map((p) => p.toLowerCase());
const forbiddenPath =
  /(^|\/)(src|tests?|__tests__|fixtures?|coverage)\/|\.(test|spec)\.|\.tsbuildinfo$/;
const textFile = /\.(c?js|mjs|d\.c?ts|map|json|md)$|^LICENSE$/;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const tarballs = [];

for (const { dir, extra } of packages) {
  const pkgDir = join(root, dir);
  const { name, version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  console.log(`\n${name}@${version}`);
  copyFileSync(join(root, "LICENSE"), join(pkgDir, "LICENSE"));

  // Scripts are skipped: the build already ran, and prepack's build output would corrupt --json.
  const packed = npm(["pack", "--json", "--ignore-scripts", "--pack-destination", outDir], pkgDir);
  if (packed.status !== 0) {
    fail(`${name}: npm pack failed\n${show(packed)}`);
    continue;
  }
  const [info] = JSON.parse(packed.stdout);
  const tgz = join(outDir, info.filename);
  tarballs.push({ name, version, tgz });
  const files = info.files.map((f) => f.path.replaceAll("\\", "/"));
  console.log(`  ${files.length} files, ${(info.size / 1024).toFixed(1)} kB packed`);

  // 1. Contents allowlist.
  for (const must of ["package.json", "README.md", "LICENSE"]) {
    if (!files.includes(must)) fail(`${name}: tarball is missing ${must}`);
  }
  for (const file of files) {
    const allowed =
      ["package.json", "README.md", "LICENSE"].includes(file) ||
      file.startsWith("dist/") ||
      extra.some((prefix) => file.startsWith(prefix));
    if (!allowed) fail(`${name}: unexpected file in tarball: ${file}`);
    if (forbiddenPath.test(file)) fail(`${name}: test/source/fixture file in tarball: ${file}`);
  }

  // 2. No build-machine paths, and source maps only point inside the package.
  for (const file of files.filter((f) => textFile.test(f.split("/").pop()))) {
    const abs = join(pkgDir, file);
    const text = readFileSync(abs, "utf8");
    const lower = text.toLowerCase();
    if (leakNeedles.some((needle) => lower.includes(needle)))
      fail(`${name}: ${file} contains a build-machine path`);
    // Zod is an implementation detail: in a published type, its major version would become ours.
    if (/\.d\.c?ts$/.test(file) && /["']zod/.test(text)) fail(`${name}: ${file} exposes Zod types`);
    if (!file.endsWith(".map")) continue;
    const { sources = [] } = JSON.parse(text);
    for (const source of sources) {
      const target = resolve(dirname(abs), source);
      const rel = relative(pkgDir, target);
      if (isAbsolute(source) || /^[a-z]+:/i.test(source))
        fail(`${name}: ${file} has an absolute source path`);
      else if (rel.startsWith("..") || isAbsolute(rel))
        fail(`${name}: ${file} has a source outside the package`);
      else if (
        forbiddenPath.test(
          rel
            .split(sep)
            .join("/")
            .replace(/^src\//, ""),
        )
      ) {
        fail(`${name}: ${file} maps a test or fixture file: ${source}`);
      }
    }
  }

  // 3. Package metadata and type resolution (ESM + CJS).
  const lint = nodeBin("publint", "publint", ["run", tgz, "--strict"]);
  if (lint.status !== 0) fail(`${name}: publint failed\n${show(lint)}`);
  else console.log("  publint: ok");
  const types = nodeBin("@arethetypeswrong/cli", "attw", [tgz, "--format", "table-flipped"]);
  if (types.status !== 0) fail(`${name}: @arethetypeswrong/cli failed\n${show(types)}`);
  else console.log("  attw: ok");
}

// 4. Clean install of the tarballs into a fresh project.
if (!process.argv.includes("--no-install") && tarballs.length === packages.length) {
  console.log("\nClean install");
  const project = mkdtempSync(join(tmpdir(), "bfe-install-"));
  try {
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({ name: "bfe-install-test", version: "1.0.0", private: true }),
    );
    const install = npm(
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--ignore-scripts",
        "--no-package-lock",
        ...tarballs.map((t) => t.tgz),
        // Same exact express as the adapter tests use, so the check is repeatable.
        `express@${JSON.parse(readFileSync(join(root, "packages/express/package.json"), "utf8")).devDependencies.express}`,
      ],
      project,
    );
    if (install.status !== 0) throw new Error(`npm install failed\n${show(install)}`);
    console.log("  installed the three tarballs + express");

    const v = Object.fromEntries(tarballs.map((t) => [t.name, t.version]));
    const checks = `
      const core = M["@bug-free-eureka/core"], express = M["@bug-free-eureka/express"], cli = M["@bug-free-eureka/cli"];
      const want = ${JSON.stringify(v)};
      if (core.version !== want["@bug-free-eureka/core"]) throw new Error("core version " + core.version);
      if (express.version !== want["@bug-free-eureka/express"]) throw new Error("express version " + express.version);
      if (cli.version !== want["@bug-free-eureka/cli"]) throw new Error("cli version " + cli.version);
      if (!Array.isArray(core.builtinRules) || core.builtinRules.length === 0) throw new Error("core.builtinRules missing");
      if (typeof express.createRateLimiter !== "function") throw new Error("express.createRateLimiter missing");
      if (typeof cli.run !== "function") throw new Error("cli.run missing");
      console.log("  " + KIND + ": ok");`;
    const ids = ["@bug-free-eureka/core", "@bug-free-eureka/express", "@bug-free-eureka/cli"];
    writeFileSync(
      join(project, "esm.mjs"),
      `${ids.map((id, i) => `import * as m${i} from "${id}";`).join("\n")}\nconst M = {${ids.map((id, i) => `"${id}": m${i}`).join(", ")}};\nconst KIND = "ESM import";\n${checks}\n`,
    );
    writeFileSync(
      join(project, "cjs.cjs"),
      `const M = {${ids.map((id) => `"${id}": require("${id}")`).join(", ")}};\nconst KIND = "CJS require";\n${checks}\n`,
    );
    for (const script of ["esm.mjs", "cjs.cjs"]) {
      const r = spawnSync(process.execPath, [script], { cwd: project, encoding: "utf8" });
      if (r.status !== 0) fail(`${script} failed\n${show(r)}`);
      else process.stdout.write(r.stdout);
    }

    // The CLI through its installed bin (npm creates the .cmd shim on Windows).
    const exec = (args, cwd) => npm(["exec", "--no", "--", "bug-free-eureka", ...args], cwd);
    const ver = exec(["--version"], project);
    if (ver.status !== 0 || ver.stdout.trim() !== v["@bug-free-eureka/cli"]) {
      fail(`bug-free-eureka --version: expected ${v["@bug-free-eureka/cli"]}\n${show(ver)}`);
    } else console.log(`  bug-free-eureka --version: ${ver.stdout.trim()}`);

    const example = join(project, "quickstart");
    cpSync(join(root, "examples", "quickstart"), example, { recursive: true });
    for (const [config, code] of [
      ["bug-free-eureka.config.json", 1],
      ["bug-free-eureka.fixed.json", 0],
    ]) {
      const r = exec(["audit", "--config", config, "--format", "json"], example);
      let report;
      try {
        report = JSON.parse(r.stdout);
      } catch {
        report = undefined;
      }
      if (
        r.status !== code ||
        report?.schemaVersion !== "1.0" ||
        !Array.isArray(report?.findings)
      ) {
        fail(
          `bug-free-eureka audit --config ${config}: expected exit ${code} and a JSON report\n${show(r)}`,
        );
      } else
        console.log(
          `  bug-free-eureka audit (${config}): exit ${code}, ${report.findings.length} findings`,
        );
    }
  } catch (error) {
    fail(error.message);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} package check(s) failed.`);
  process.exit(1);
}
console.log("\nAll package checks passed.");
