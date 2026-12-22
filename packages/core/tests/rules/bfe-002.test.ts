import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bfe002,
  builtinRules,
  createRegistry,
  evaluateCors,
  runRules,
  type CorsInput,
} from "../../src/index.js";
import { classifyOriginPattern } from "../../src/rules/bfe-002-cors.js";

const NOW = "2026-01-02T03:04:05.000Z";
const FIXTURE_DIR = new URL("../../../../tests/fixtures/rules/bfe-002/", import.meta.url);

interface Fixture {
  name: string;
  description: string;
  overrides: Record<string, unknown>;
  expected: { status: string; confidence: string };
}

const BASE: CorsInput = {
  app: { expressAppFound: true },
  cors: { state: "not_set", configs: [] },
  edge: { addsCorsHeaders: "no" },
  coverage: { complete: true, limitsHit: [] },
};

function build(overrides: Record<string, unknown>): CorsInput {
  return { ...BASE, ...overrides } as unknown as CorsInput;
}

const cfg = (origin: unknown, credentials: string, sensitive: string) => ({
  scope: "global",
  sensitive,
  origin,
  credentials,
});

const fixtures: Fixture[] = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, FIXTURE_DIR), "utf8")) as Fixture);

// Leak check: no canary value may appear in rule output, in any letter case.
const CANARIES = /CANARY|evil\.test|<script\b|etc\/passwd/i;

describe("BFE-002 spec fixtures", () => {
  it("loads every fixture", () => {
    expect(fixtures).toHaveLength(52);
  });

  describe.each(fixtures)("$name", (fx) => {
    const input = build(fx.overrides);
    const result = evaluateCors(input);

    it("returns the expected status and confidence", () => {
      expect({ status: result.status, confidence: result.confidence }).toEqual(fx.expected);
      expect(result.evidence[0]?.detail ?? "").not.toBe("");
    });

    it("names the decision-table row", () => {
      if (fx.description.length === 2 || fx.description.length === 3) {
        expect(JSON.stringify(result.evidence)).toContain(
          `${fx.description} ${fx.expected.status}`,
        );
      }
    });

    it("has evidence, no secrets, and is deterministic", () => {
      expect(result.evidence.length).toBeGreaterThan(0);
      expect(JSON.stringify(result)).not.toMatch(CANARIES);
      expect(evaluateCors(structuredClone(input))).toEqual(result);
    });
  });
});

describe("BFE-002 decision details", () => {
  it("never fails on unknown or absent facts alone", () => {
    const origins = [
      { kind: "any" },
      { kind: "reflect" },
      { kind: "function", alwaysAllows: false },
      { kind: "allowlist", entries: ["null"], patterns: [] },
    ];
    for (const origin of origins) {
      const r = evaluateCors(
        build({ cors: { state: "set", configs: [cfg(origin, "unknown", "unknown")] } }),
      );
      expect(r.status).toBe("not_assessed");
    }
  });

  it("treats a wildcard or reflected origin on a sensitive route as a fail without credentials", () => {
    for (const origin of [{ kind: "any" }, { kind: "reflect" }]) {
      const r = evaluateCors(
        build({ cors: { state: "set", configs: [cfg(origin, "no", "yes")] } }),
      );
      expect(r).toMatchObject({ status: "fail", confidence: "medium" });
    }
  });

  it("ranks fail over not_assessed over warning over pass, and picks the highest confidence", () => {
    const good = cfg(
      { kind: "allowlist", entries: ["https://a.example.com"], patterns: [] },
      "yes",
      "yes",
    );
    const http = cfg(
      { kind: "allowlist", entries: ["http://a.example.com"], patterns: [] },
      "yes",
      "yes",
    );
    const unknown = cfg({ kind: "any" }, "unknown", "unknown");
    const wildcardCreds = cfg({ kind: "any" }, "yes", "yes");
    const reflectCreds = cfg({ kind: "reflect" }, "yes", "yes");
    const run = (...configs: unknown[]) => evaluateCors(build({ cors: { state: "set", configs } }));
    expect(run(good, http).status).toBe("warning");
    expect(run(http, unknown).status).toBe("not_assessed");
    expect(run(http, unknown, wildcardCreds).status).toBe("fail");
    expect(run(wildcardCreds, reflectCreds)).toMatchObject({ status: "fail", confidence: "high" });
  });

  it("does not let a declared absent proxy hide a failing app declaration, or an unknown one downgrade it", () => {
    const input = build({
      cors: { state: "set", configs: [cfg({ kind: "reflect" }, "yes", "yes")] },
      edge: { addsCorsHeaders: "unknown" },
    });
    expect(evaluateCors(input).status).toBe("fail");
  });

  it("keeps a warning when a proxy is unknown (only pass is downgraded)", () => {
    const input = build({
      cors: {
        state: "set",
        configs: [
          cfg({ kind: "allowlist", entries: ["http://a.example.com"], patterns: [] }, "yes", "yes"),
        ],
      },
      edge: { addsCorsHeaders: "unknown" },
    });
    expect(evaluateCors(input).status).toBe("warning");
  });

  it("does not warn on http origins when credentials are declared off", () => {
    const input = build({
      cors: {
        state: "set",
        configs: [
          cfg({ kind: "allowlist", entries: ["http://a.example.com"], patterns: [] }, "no", "yes"),
        ],
      },
    });
    expect(evaluateCors(input).status).toBe("pass");
  });

  it.each([
    "https://a.example.com/path",
    "https://*.example.com",
    "ftp://a.example.com",
    "https://",
    "a.example.com",
    "https://user@a.example.com",
  ])("does not pass the unevaluable origin entry %j", (entry) => {
    const input = build({
      cors: {
        state: "set",
        configs: [cfg({ kind: "allowlist", entries: [entry], patterns: [] }, "yes", "yes")],
      },
    });
    expect(evaluateCors(input).status).toBe("not_assessed");
  });

  it.each(["^https://a\\.example\\.com", "https://a\\.example\\.com$", ".*", "^.+$", "^(.*)$"])(
    "treats the pattern %j as weak",
    (pattern) => {
      const input = build({
        cors: {
          state: "set",
          configs: [cfg({ kind: "allowlist", entries: [], patterns: [pattern] }, "yes", "yes")],
        },
      });
      expect(evaluateCors(input).status).toBe("fail");
    },
  );

  it("reports counts only, plus a safe location", () => {
    const input = build({
      cors: {
        state: "set",
        configs: [
          { ...cfg({ kind: "reflect" }, "yes", "yes"), location: "src/app.ts:12" },
          { ...cfg({ kind: "any" }, "no", "no"), location: "C:\\secret\\app.ts:1" },
        ],
      },
      coverage: { complete: true, limitsHit: [] },
    });
    const text = JSON.stringify(evaluateCors(input));
    expect(text).toContain("src/app.ts:12");
    expect(text).toContain("unknown-location");
    expect(text).not.toContain("secret");
  });

  it("counts distinct scan limits when coverage is incomplete", () => {
    const one = evaluateCors(build({ coverage: { complete: false, limitsHit: ["a", "a"] } }));
    expect(JSON.stringify(one)).toContain("1 limit hit");
    const two = evaluateCors(build({ coverage: { complete: false, limitsHit: ["a", "b"] } }));
    expect(JSON.stringify(two)).toContain("2 limits hit");
  });

  it("covers remediation variants without echoing values", () => {
    const pass = evaluateCors(
      build({
        cors: {
          state: "set",
          configs: [
            cfg(
              { kind: "allowlist", entries: ["https://a.example.com"], patterns: [] },
              "yes",
              "yes",
            ),
          ],
        },
      }),
    );
    expect(pass.remediation).toMatch(/No change needed/);
    expect(pass.remediation).not.toMatch(/secure\b(?!\s+origins)/i);
    expect(evaluateCors(build({ app: { expressAppFound: false } })).remediation).toMatch(
      /Express project/,
    );
    expect(evaluateCors(build({ cors: { state: "unresolved", configs: [] } })).remediation).toMatch(
      /literals/,
    );
    expect(
      evaluateCors(
        build({ cors: { state: "set", configs: [cfg({ kind: "reflect" }, "yes", "yes")] } }),
      ).remediation,
    ).toMatch(/cors\(/);
  });
});

describe("BFE-002 input validation", () => {
  const invalid: [string, unknown][] = [
    ["non-object", "BFE_CANARY_PASS"],
    ["null", null],
    ["unknown key", { ...BASE, BFE_CANARY_OTP_448120: 1 }],
    ["set without configs", { ...BASE, cors: { state: "set", configs: [] } }],
    [
      "configs without set",
      {
        ...BASE,
        cors: { state: "not_set", configs: [cfg({ kind: "any" }, "no", "no")] },
      },
    ],
    [
      "bad origin kind",
      { ...BASE, cors: { state: "set", configs: [cfg({ kind: "regex" }, "no", "no")] } },
    ],
    [
      "too many entries",
      {
        ...BASE,
        cors: {
          state: "set",
          configs: [
            cfg(
              { kind: "allowlist", entries: Array.from({ length: 65 }, () => "x"), patterns: [] },
              "no",
              "no",
            ),
          ],
        },
      },
    ],
    [
      "oversized entry",
      {
        ...BASE,
        cors: {
          state: "set",
          configs: [
            cfg({ kind: "allowlist", entries: ["x".repeat(201)], patterns: [] }, "no", "no"),
          ],
        },
      },
    ],
  ];

  it.each(invalid)("returns not_assessed for %s without echoing values", (_name, raw) => {
    const r = evaluateCors(raw);
    expect(r.status).toBe("not_assessed");
    expect(r.evidence[0]?.detail).toMatch(/^input invalid: /);
    expect(JSON.stringify(r)).not.toMatch(/CANARY/);
  });

  it("handles huge nested input without throwing", () => {
    const nested: Record<string, unknown> = {};
    let cur = nested;
    for (let i = 0; i < 2000; i++) {
      const next: Record<string, unknown> = {};
      cur["BFE_CANARY_DEEP"] = next;
      cur = next;
    }
    expect(evaluateCors(nested).status).toBe("not_assessed");
  });
});

describe("BFE-002 registry", () => {
  it("is registered, sorted, and runs through the engine", () => {
    const ids = builtinRules.map((r) => r.id);
    expect(ids).toContain("BFE-002");
    expect(ids).toEqual([...ids].sort());
    const findings = runRules(createRegistry([bfe002]), build({}), { now: NOW });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: "BFE-002",
      severity: "high",
      status: "pass",
    });
    expect(
      bfe002.evaluate({ input: { app: { expressAppFound: "CANARY999" } }, now: NOW }).status,
    ).toBe("not_assessed");
    expect(bfe002.references.every((u) => u.startsWith("https://"))).toBe(true);
  });
});

describe("BFE-002 origin-pattern grammar", () => {
  const safe = [
    String.raw`^https://app\.example\.com$`,
    String.raw`^https://([a-z0-9-]+\.)?example\.com$`,
    String.raw`^https?://(?:[a-z0-9-]+\.)+example\.com(?::\d+)?$`,
    String.raw`^https://[a-z0-9-]+\.example\.com(?::[0-9]+)?$`,
    String.raw`^http://localhost:3000$`,
    String.raw`^http://localhost$`,
    String.raw`^https://my\-app\.example\.com$`,
    String.raw`^https://app[0-9]+\.example\.com$`,
    String.raw`^https://[a-c0-3-]+\.example\.com$`,
  ];
  const weak = [
    "example.com",
    String.raw`^https://example\.com`,
    String.raw`^https://example\.com\$`,
    String.raw`^https://example\.com\\$`.replace("\\\\$", "\\$"),
    "^$",
    String.raw`^https://.*$`,
    String.raw`^https?://.+$`,
    String.raw`^https://.*example\.com$`,
    String.raw`^https://a\.com|b\.com$`,
    String.raw`^https://app.example.com$`,
    String.raw`^https://[^/]+$`,
    String.raw`^\S+$`,
    String.raw`^[\s\S]*$`,
    String.raw`^(?:.*)$`,
    String.raw`^https://[a-z0-9-]+\.com$`,
    String.raw`^https://[a-z0-9-]*example\.com$`,
    String.raw`^[\w`,
    String.raw`^https://example\.[a-z]+$`,
    String.raw`^https://[a-z0-9-]+example\.com$`,
    String.raw`^https://[a-z0-9-]+$`,
    String.raw`^https://([a-z]+)\.example\.com$`,
    String.raw`^https://[a-z]`,
  ];
  const unevaluable = [
    String.raw`^https://(a|b)\.example\.com$`,
    String.raw`^example\.com$`,
    String.raw`^https://Example\.com$`,
    String.raw`^https://example\.com/path$`,
    String.raw`^https://example\.com{2}$`,
    String.raw`^https://[0-z]+\.example\.com$`,
    String.raw`^https://[z-a]+\.example\.com$`,
    String.raw`^https://[a-z-9]+\.example\.com$`,
    String.raw`^https://([a-z]+\.example\.com$`,
    String.raw`^https://(([a-z]+\.)?)\.example\.com$`,
    String.raw`^https://\.example\.com$`,
    String.raw`^https://a\.\.example\.com$`,
    String.raw`^https://example\.com:abc$`,
    String.raw`^https://example\.com:123456$`,
    String.raw`^https://[a-z\\]+\.example\.com$`,
    String.raw`^https://example\.com\n$`,
    String.raw`^httpx://example\.com$`,
    String.raw`^https:example\.com$`,
    String.raw`^https://[]\.example\.com$`,
  ];

  it.each(safe)("accepts %s", (p) => expect(classifyOriginPattern(p)).toBe("safe"));
  it.each(weak)("flags %s as weak", (p) => expect(classifyOriginPattern(p)).toBe("weak"));
  it.each(unevaluable)("cannot evaluate %s", (p) =>
    expect(classifyOriginPattern(p)).toBe("unevaluable"),
  );

  it("bounds the pattern length and never runs a RegExp", () => {
    const long = "^https://" + "a".repeat(300) + String.raw`\.com$`;
    expect(classifyOriginPattern(long)).toBe("unevaluable");
    // A catastrophic-backtracking shape is only read as text, so this returns at once.
    const evil = "^(a+)+$" + "a".repeat(150) + "!";
    const t = Date.now();
    classifyOriginPattern(evil);
    expect(Date.now() - t).toBeLessThan(100);
  });

  it("compares entries case-sensitively like the cors package", () => {
    const run = (entries: string[]) =>
      evaluateCors(
        build({
          cors: {
            state: "set",
            configs: [cfg({ kind: "allowlist", entries, patterns: [] }, "yes", "yes")],
          },
        }),
      );
    expect(run(["NULL"]).status).toBe("not_assessed");
    expect(run(["HTTPS://a.example.com"]).status).toBe("not_assessed");
    expect(run([" null "]).status).toBe("fail");
  });
});
