import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bfe004,
  builtinRules,
  createRegistry,
  evaluateLoginRateLimit,
  runRules,
  type LoginRateLimitInput,
} from "../../src/index.js";

const NOW = "2026-01-02T03:04:05.000Z";
const FIXTURE_DIR = new URL("../../../../tests/fixtures/rules/bfe-004/", import.meta.url);

interface Fixture {
  name: string;
  overrides: Record<string, unknown>;
  expected: { status: string; confidence: string };
}

const BASE: LoginRateLimitInput = {
  app: { expressAppFound: true, expressMajor: 5 },
  coverage: { complete: true, limitsHit: [], unresolvedMiddleware: false },
  authRoutes: [],
  limiters: [],
  deployment: {
    instances: "single",
    gateway: { present: "no", rateLimitConfig: "not_supplied", appReachableDirectly: "unknown" },
  },
};

const build = (o: Record<string, unknown>): LoginRateLimitInput =>
  ({ ...BASE, ...o }) as unknown as LoginRateLimitInput;

const fixtures: Fixture[] = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, FIXTURE_DIR), "utf8")) as Fixture);

const L = (value: number) => ({ state: "literal", value }) as const;
const route = (o: Record<string, unknown> = {}) => ({
  id: "r1",
  kind: "login",
  detection: "declared",
  scope: "resolved",
  location: "src/auth.ts:12",
  limiterIds: ["l1"],
  ...o,
});
const lim = (o: Record<string, unknown> = {}) => ({
  id: "l1",
  source: "bfe-express",
  location: "src/auth.ts:10",
  max: L(5),
  windowMs: L(900000),
  key: "ip",
  store: "memory",
  storeFailMode: "fail-closed",
  skipPresent: false,
  ...o,
});
const run = (o: Record<string, unknown>) => evaluateLoginRateLimit(build(o));
const text = (r: ReturnType<typeof run>) => r.evidence.map((e) => e.detail).join("\n");
const gwDep = (g: Record<string, unknown>, instances = "single") => ({
  instances,
  gateway: { present: "yes", rateLimitConfig: "supplied", appReachableDirectly: "no", ...g },
});

describe("BFE-004 spec fixtures", () => {
  it("covers every JSON fixture", () => {
    expect(fixtures).toHaveLength(31);
  });

  describe.each(fixtures)("$name", (fx) => {
    const input = build(fx.overrides);
    const result = evaluateLoginRateLimit(input);

    it("returns the expected status and confidence", () => {
      expect({ status: result.status, confidence: result.confidence }).toEqual(fx.expected);
    });

    it("has evidence, is deterministic and stable under shuffled order", () => {
      expect(result.evidence.length).toBeGreaterThan(0);
      expect(evaluateLoginRateLimit(structuredClone(input))).toEqual(result);
      const shuffled = {
        ...input,
        authRoutes: [...input.authRoutes].reverse(),
        limiters: [...input.limiters].reverse(),
      };
      expect(JSON.stringify(evaluateLoginRateLimit(shuffled))).toBe(JSON.stringify(result));
    });

    it("never contains canaries", () => {
      expect(JSON.stringify(result)).not.toMatch(/CANARY\d+/);
    });
  });
});

describe("BFE-004 caps and invalid input", () => {
  it("accepts 200 routes and itemizes 20", () => {
    const routes = Array.from({ length: 200 }, (_, i) => route({ id: `r${i}` }));
    const r = run({ authRoutes: routes, limiters: [lim()] });
    expect(r.status).toBe("pass");
    expect(r.evidence.filter((e) => e.source === "source")).toHaveLength(20);
    expect(text(r)).toContain("and 180 more routes");
  });

  it.each([
    ["201 routes", { authRoutes: Array.from({ length: 201 }, () => route()) }],
    ["max 0", { limiters: [lim({ max: L(0) })] }],
    ["max NaN", { limiters: [lim({ max: L(Number.NaN) })] }],
    ["max float", { limiters: [lim({ max: L(1.5) })] }],
    ["max above safe int", { limiters: [lim({ max: L(2 ** 53) })] }],
    ["unknown kind", { authRoutes: [route({ kind: "CANARY777" })] }],
    ["bad id", { authRoutes: [route({ id: "CANARY 888!" })] }],
    ["1 MB location", { authRoutes: [route({ location: "a".repeat(1_000_000) })] }],
    ["unknown key", { extra: 1 }],
    ["__proto__ key", { authRoutes: [JSON.parse('{"__proto__": {"x": 1}}')] }],
    ["options unordered", { options: { warnAttemptsPerMinute: 10, failAttemptsPerMinute: 5 } }],
  ])("rejects %s as not_assessed without echoing values", (_n, over) => {
    const r = run(over as Record<string, unknown>);
    expect(r.status).toBe("not_assessed");
    expect(JSON.stringify(r)).not.toMatch(/CANARY\d+/);
    expect(r.evidence[0]?.detail).toMatch(/^input invalid: /);
  });

  it("maps a bad location to unknown-location", () => {
    const r = run({ authRoutes: [route({ limiterIds: [], location: "a b:1" })] });
    expect(r.evidence.find((e) => e.source === "source")?.location).toBe("unknown-location");
  });
});

describe("BFE-004 policy branches", () => {
  it("honours custom thresholds", () => {
    const strict = { warnAttemptsPerMinute: 1, failAttemptsPerMinute: 2 };
    const l = lim({ max: L(10), windowMs: L(60000) });
    expect(run({ authRoutes: [route()], limiters: [l], options: strict }).status).toBe("fail");
    const mid = { warnAttemptsPerMinute: 1, failAttemptsPerMinute: 100 };
    expect(run({ authRoutes: [route()], limiters: [l], options: mid }).status).toBe("warning");
  });

  it("passes a window of one hour at a literal max", () => {
    const l = lim({ max: L(20), windowMs: L(3_600_000) });
    expect(run({ authRoutes: [route()], limiters: [l] }).status).toBe("pass");
  });

  it.each([
    ["non-literal window", { windowMs: { state: "non-literal" } }],
    ["unbounded window", { windowMs: { state: "unbounded" } }],
    ["non-literal key", { key: "non-literal" }],
    ["default key on third-party limiter", { source: "other", key: "default" }],
  ])("is not_assessed for %s", (_n, over) => {
    expect(run({ authRoutes: [route()], limiters: [lim(over)] }).status).toBe("not_assessed");
  });

  it("does not let a non-literal field hide an unbounded limit", () => {
    const l = lim({ max: { state: "unbounded" }, windowMs: { state: "non-literal" } });
    expect(run({ authRoutes: [route()], limiters: [l] }).status).toBe("fail");
  });

  it("accepts account and ip-and-account keys", () => {
    for (const key of ["account", "ip-and-account"]) {
      expect(run({ authRoutes: [route()], limiters: [lim({ key })] }).status).toBe("pass");
    }
  });

  it("uses a declared gateway policy as a candidate beside a failing limiter", () => {
    const r = run({
      authRoutes: [route()],
      limiters: [lim({ max: { state: "unbounded" } })],
      deployment: gwDep({
        declaredPolicy: { covers: "all", max: L(10), windowMs: L(60000), key: "ip" },
      }),
    });
    expect(r.status).toBe("pass");
  });

  it("judges a gateway policy for multiple instances without a store", () => {
    const r = run({
      authRoutes: [route({ limiterIds: [] })],
      deployment: gwDep(
        { declaredPolicy: { covers: "all", max: L(10), windowMs: L(60000), key: "ip" } },
        "multiple",
      ),
    });
    expect(r.status).toBe("pass");
  });

  it("is not_assessed for an unresolved gateway policy value", () => {
    const r = run({
      authRoutes: [route({ limiterIds: [] })],
      deployment: gwDep({
        declaredPolicy: {
          covers: "all",
          max: { state: "non-literal" },
          windowMs: L(60000),
          key: "ip",
        },
      }),
    });
    expect(r.status).toBe("not_assessed");
  });
});

describe("BFE-004 aggregation", () => {
  it("is not_assessed when middleware is unresolved and no route resolved", () => {
    const r = run({ coverage: { complete: true, limitsHit: [], unresolvedMiddleware: true } });
    expect(r.status).toBe("not_assessed");
    expect(text(r)).toContain("unresolved aliases");
  });

  it("singular limit wording when one limit was hit", () => {
    const r = run({ coverage: { complete: false, limitsHit: ["x"], unresolvedMiddleware: false } });
    expect(text(r)).toContain("(1 limit hit)");
  });

  it("flags an incomplete result when a fail coexists with a gap", () => {
    const r = run({
      authRoutes: [route({ limiterIds: [] }), route({ id: "r2", scope: "unresolved" })],
    });
    expect(r.status).toBe("fail");
    expect(text(r)).toContain("result is incomplete");
  });

  it("pass is not outranked by an incomplete scan that still resolved routes", () => {
    const r = run({
      coverage: { complete: false, limitsHit: ["x"], unresolvedMiddleware: false },
      authRoutes: [route()],
      limiters: [lim()],
    });
    expect(r.status).toBe("not_assessed");
  });

  it("warning outranks not_assessed and keeps low confidence", () => {
    const r = run({
      authRoutes: [route(), route({ id: "r2", scope: "conditional", location: "src/b.ts:1" })],
      limiters: [lim({ store: "shared", storeFailMode: "fail-open" })],
    });
    expect(r.status).toBe("warning");
  });

  it("never passes with a non-literal, conditional or unresolved route", () => {
    for (const scope of ["conditional", "unresolved"]) {
      expect(run({ authRoutes: [route({ scope })], limiters: [lim()] }).status).not.toBe("pass");
    }
  });

  it("makes no security guarantee in text", () => {
    const r = run({ authRoutes: [route()], limiters: [lim()] });
    expect(`${r.remediation} ${text(r)}`).not.toMatch(
      /compliant|bug-free|\bis secure\b|brute-force-proof/i,
    );
  });
});

describe("BFE-004 rule metadata and engine integration", () => {
  it("is registered, sorted by id, and produces one high-severity finding", () => {
    const ids = builtinRules.map((r) => r.id);
    expect(ids).toContain("BFE-004");
    expect(ids).toEqual([...ids].sort());
    const findings = runRules(
      createRegistry([bfe004]),
      build({ authRoutes: [route({ limiterIds: [] })] }),
      {
        now: NOW,
      },
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: "BFE-004",
      severity: "high",
      status: "fail",
      confidence: "medium",
    });
    expect(findings[0]?.references).toHaveLength(3);
  });

  it("reports invalid input via the rule entry point", () => {
    const r = bfe004.evaluate({ input: { app: { expressAppFound: "CANARY999" } }, now: NOW });
    expect(r.status).toBe("not_assessed");
    expect(JSON.stringify(r)).not.toContain("CANARY999");
  });
});
