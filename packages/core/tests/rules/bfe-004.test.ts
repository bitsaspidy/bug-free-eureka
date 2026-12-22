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
    expect(fixtures).toHaveLength(46);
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
    ["window option 0", { options: { warnAttemptsPerWindow: 0 } }],
    ["window option float", { options: { warnAttemptsPerWindow: 1.5 } }],
    ["warn option above the default fail", { options: { warnAttemptsPerMinute: 61 } }],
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

  // Limits are "above": the threshold itself does not trigger. 1 s = 1000 ms, 30 days = 2.592e9 ms.
  it.each([
    ["30 per minute", 30, 60_000, "pass"],
    ["31 per minute", 31, 60_000, "warning"],
    ["60 per minute", 60, 60_000, "warning"],
    ["61 per minute", 61, 60_000, "fail"],
    ["100 per hour", 100, 3_600_000, "pass"],
    ["101 per hour", 101, 3_600_000, "warning"],
    ["1,000,000 per 30 days", 1_000_000, 2_592_000_000, "warning"],
    ["a large window that is also above the fail rate", 1_000_000, 3_600_000, "fail"],
  ])("default thresholds: %s gives the same result for a limiter and a gateway", (...c) => {
    const [, max, windowMs, status] = c;
    const policy = { max: L(max), windowMs: L(windowMs) };
    expect(run({ authRoutes: [route()], limiters: [lim(policy)] }).status).toBe(status);
    const viaGateway = run({
      authRoutes: [route({ limiterIds: [] })],
      deployment: gwDep({ declaredPolicy: { covers: "all", key: "ip", ...policy } }),
    });
    expect(viaGateway.status).toBe(status);
  });

  it("names the window budget in the evidence", () => {
    const l = lim({ max: L(1_000_000), windowMs: L(2_592_000_000) });
    const r = run({ authRoutes: [route()], limiters: [l] });
    expect(text(r)).toContain("allows 1000000 attempts per key in one window, above 100");
  });

  it("honours a custom warnAttemptsPerWindow and keeps the other defaults", () => {
    const at = (max: number, warnAttemptsPerWindow: number) =>
      run({
        authRoutes: [route()],
        limiters: [lim({ max: L(max), windowMs: L(86_400_000) })],
        options: { warnAttemptsPerWindow },
      }).status;
    expect(at(10, 10)).toBe("pass");
    expect(at(11, 10)).toBe("warning");
    expect(at(1000, 1000)).toBe("pass");
  });

  it("lets a project raise failAttemptsPerMinute back to the old default", () => {
    const l = lim({ max: L(100), windowMs: L(60_000) });
    const options = { failAttemptsPerMinute: 600 };
    expect(run({ authRoutes: [route()], limiters: [l], options }).status).toBe("warning");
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

// Every combination of limiter and deployment facts, checked against a short restatement of the
// spec. The oracle is written separately from the rule on purpose: it catches a false pass no
// fixture thought of. L(101) per 900000 ms is a low rate but a burst above the window default; other
// rates are covered by the threshold tests above.
describe("BFE-004 never gives a false pass", () => {
  it("passes only when every fact about the limiter is known and safe", () => {
    const literalOr = (value: number, other: string) => [L(value), { state: other }];
    const wrong: string[] = [];
    let passes = 0;
    for (const max of [...literalOr(5, "unbounded"), L(101), { state: "non-literal" }])
      for (const windowMs of literalOr(900_000, "non-literal"))
        for (const key of [
          "ip",
          "account",
          "ip-and-account",
          "spoofable-header",
          "default",
          "non-literal",
        ])
          for (const source of ["bfe-express", "other"])
            for (const store of ["memory", "shared", "unknown"])
              for (const storeFailMode of ["fail-open", "fail-closed", "unknown"])
                for (const skipPresent of [false, true])
                  for (const instances of ["single", "multiple", "unknown"])
                    for (const trustProxy of ["none", "all", "unknown"])
                      for (const present of ["no", "unknown"]) {
                        const l = { max, windowMs, key, source, store, storeFailMode, skipPresent };
                        const single = instances === "single";
                        const byReqIp =
                          key === "ip" ||
                          key === "ip-and-account" ||
                          (key === "default" && source === "bfe-express");
                        const safe =
                          "value" in max &&
                          max.value <= 100 &&
                          windowMs.state === "literal" &&
                          !skipPresent &&
                          (byReqIp || key === "account") &&
                          // req.ip is only the client when trust proxy is known, or no proxy exists.
                          (!byReqIp ||
                            trustProxy === "none" ||
                            (trustProxy === "unknown" && present === "no")) &&
                          (store === "shared"
                            ? storeFailMode === "fail-closed" ||
                              (storeFailMode === "unknown" && instances !== "multiple")
                            : single);
                        const { status } = run({
                          authRoutes: [route()],
                          limiters: [lim(l)],
                          deployment: {
                            instances,
                            trustProxy,
                            gateway: {
                              present,
                              rateLimitConfig: "not_supplied",
                              appReachableDirectly: "unknown",
                            },
                          },
                        });
                        if (status === "pass") passes++;
                        if ((status === "pass") !== safe)
                          wrong.push(JSON.stringify({ ...l, instances, trustProxy, present }));
                      }
    expect(wrong).toEqual([]);
    expect(passes).toBeGreaterThan(0);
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

describe("BFE-004 review findings", () => {
  const rt = (id: string, limiterIds: string[]) => route({ id, limiterIds });

  it("rejects duplicate limiter ids and duplicate route ids without echoing them", () => {
    for (const o of [
      { authRoutes: [route()], limiters: [lim(), lim({ key: "spoofable-header" })] },
      { authRoutes: [route(), route()], limiters: [lim()] },
    ]) {
      const r = run(o);
      expect(r.status).toBe("not_assessed");
      expect(text(r)).toContain("input invalid:");
      expect(text(r)).not.toContain("l1");
    }
  });

  it("gives deep-equal results for every ordering of limiters and routes", () => {
    const limiters = [
      lim({ id: "a" }),
      lim({ id: "b", key: "spoofable-header" }),
      lim({ id: "c", max: L(9999) }),
    ];
    const routes = [rt("r1", ["a", "b"]), rt("r2", ["b", "c"]), rt("r3", ["c"])];
    const perms = <T>(a: T[]): T[][] =>
      a.length <= 1
        ? [a]
        : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
    const results = perms(limiters).flatMap((ls) =>
      perms(routes).map((rs) => JSON.stringify(run({ authRoutes: rs, limiters: ls }))),
    );
    expect(new Set(results).size).toBe(1);
  });

  it.each([
    ["unknown store, instances unknown", lim({ store: "unknown" }), "unknown"],
    [
      "shared, unknown fail mode, multiple",
      lim({ store: "shared", storeFailMode: "unknown" }),
      "multiple",
    ],
  ])("is not_assessed for %s", (_n, l, instances) => {
    const r = run({
      authRoutes: [route()],
      limiters: [l],
      deployment: {
        instances,
        gateway: {
          present: "no",
          rateLimitConfig: "not_supplied",
          appReachableDirectly: "unknown",
        },
      },
    });
    expect(r.status).toBe("not_assessed");
    expect(r.confidence).toBe("low");
  });

  const trustDep = (trustProxy: string | undefined, present: string) => ({
    instances: "single",
    ...(trustProxy === undefined ? {} : { trustProxy }),
    gateway: { present, rateLimitConfig: "not_supplied", appReachableDirectly: "unknown" },
  });
  it.each([
    ["all", "no", "ip", "fail"],
    ["all", "no", "ip-and-account", "fail"],
    ["all", "no", "account", "pass"],
    ["unknown", "yes", "ip", "not_assessed"],
    [undefined, "unknown", "ip", "not_assessed"],
    [undefined, "no", "ip", "pass"],
    ["none", "yes", "ip", "pass"],
    ["exact-hops", "yes", "ip", "pass"],
  ])("trustProxy=%s gateway=%s key=%s gives %s", (tp, gw, key, status) => {
    const r = run({
      authRoutes: [route()],
      limiters: [lim({ key })],
      deployment: trustDep(tp, gw),
    });
    expect(r.status).toBe(status);
  });

  it("keys a bfe-express default on req.ip for trust proxy purposes", () => {
    const r = run({
      authRoutes: [route()],
      limiters: [lim({ key: "default" })],
      deployment: trustDep("all", "no"),
    });
    expect(r.status).toBe("fail");
  });
});
