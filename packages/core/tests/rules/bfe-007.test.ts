import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bfe007,
  builtinRules,
  createRegistry,
  evaluateStackTraces,
  runRules,
  type StackTracesInput,
} from "../../src/index.js";

const NOW = "2026-01-02T03:04:05.000Z";
const FIXTURE_DIR = new URL("../../../../tests/fixtures/rules/bfe-007/", import.meta.url);

interface Fixture {
  name: string;
  overrides: Record<string, unknown>;
  expected: { status: string; confidence: string };
}

const BASE: StackTracesInput = {
  app: { expressAppFound: true, expressMajor: 5, defaultErrorHandler: "replaced" },
  coverage: { complete: true, limitsHit: [], unresolvedMiddleware: false },
  environment: { production: "declared", nodeEnv: "production" },
  declarations: [],
};

function build(overrides: Record<string, unknown>): StackTracesInput {
  const out: Record<string, unknown> = { ...BASE };
  for (const [key, value] of Object.entries(overrides)) {
    const prev = out[key];
    out[key] =
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof prev === "object"
        ? { ...(prev as object), ...value }
        : value;
  }
  return out as unknown as StackTracesInput;
}

const fixtures: Fixture[] = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, FIXTURE_DIR), "utf8")) as Fixture);

const resp = (over: Record<string, unknown> = {}) => ({
  stack: "not_sent",
  message: "not_sent",
  errorObject: "not_sent",
  errorClass: "unexpected",
  ...over,
});
const decl = (over: Record<string, unknown> = {}) => ({
  kind: "custom-handler",
  scope: "global",
  location: "src/errors.ts:12",
  response: resp(),
  ...over,
});
const run = (overrides: Record<string, unknown>) => evaluateStackTraces(build(overrides));
const detailText = (r: ReturnType<typeof run>) => r.evidence.map((e) => e.detail).join("\n");

describe("BFE-007 fixtures", () => {
  it("covers every JSON fixture", () => {
    expect(fixtures).toHaveLength(34);
  });

  describe.each(fixtures)("$name", (fx) => {
    const input = build(fx.overrides);
    const result = evaluateStackTraces(input);

    it("returns the expected status and confidence", () => {
      expect({ status: result.status, confidence: result.confidence }).toEqual(fx.expected);
    });

    it("has non-empty evidence and is deterministic", () => {
      expect(result.evidence.length).toBeGreaterThan(0);
      expect(evaluateStackTraces(structuredClone(input))).toEqual(result);
    });

    it("is stable under shuffled declaration order", () => {
      const reversed = { ...input, declarations: [...(input.declarations ?? [])].reverse() };
      expect(JSON.stringify(evaluateStackTraces(reversed))).toBe(JSON.stringify(result));
    });

    it("never contains canaries", () => {
      expect(JSON.stringify(result)).not.toMatch(/CANARY\d+/);
    });
  });
});

describe("BFE-007 adversarial inputs", () => {
  it("accepts 200 declarations and itemizes 20", () => {
    const r = run({ declarations: Array.from({ length: 200 }, () => decl()) });
    expect(r.status).toBe("pass");
    expect(r.evidence.filter((e) => e.source === "source")).toHaveLength(20);
    expect(detailText(r)).toContain("and 180 more items");
  });

  it.each([
    ["201 declarations", { declarations: Array.from({ length: 201 }, () => decl()) }],
    ["unknown kind", { declarations: [decl({ kind: "CANARY777" })] }],
    ["unknown sent value", { declarations: [decl({ response: resp({ stack: "CANARY777" }) })] }],
    ["1 MB location", { declarations: [decl({ location: "a".repeat(1_000_000) })] }],
    ["missing response", { declarations: [decl({ response: undefined })] }],
    ["unknown key", { extra: 1 }],
    ["bad nodeEnv", { environment: { production: "declared", nodeEnv: "CANARY777" } }],
  ])("rejects %s as not_assessed without echoing values", (_name, over) => {
    const r = run(over as Record<string, unknown>);
    expect(r.status).toBe("not_assessed");
    expect(r.evidence[0]?.detail).toMatch(/^input invalid: /);
    expect(JSON.stringify(r)).not.toContain("CANARY777");
  });

  it("rejects non-object input", () => {
    expect(evaluateStackTraces(null).status).toBe("not_assessed");
    expect(evaluateStackTraces("CANARY888").status).toBe("not_assessed");
  });

  it("rejects prototype-polluting keys in a response object", () => {
    const polluted = JSON.parse(
      '{"stack":"sent","message":"sent","errorObject":"sent","errorClass":"unexpected","__proto__":{"x":1}}',
    ) as Record<string, unknown>;
    const r = run({ declarations: [decl({ response: polluted })] });
    expect(r.status).toBe("not_assessed");
    expect(r.evidence[0]?.detail).toMatch(/^input invalid: /);
  });

  it("replaces unsafe locations with unknown-location and echoes safe ones", () => {
    const r = run({
      declarations: [
        decl({ response: resp({ stack: "sent" }), location: "CANARY123 secret:1" }),
        decl({ response: resp({ stack: "sent" }), location: "src/app.ts:7" }),
      ],
    });
    expect(r.evidence.map((e) => e.location)).toContain("unknown-location");
    expect(r.evidence.map((e) => e.location)).toContain("src/app.ts:7");
    expect(JSON.stringify(r)).not.toContain("CANARY123");
  });

  it("does not echo limitsHit text, only counts", () => {
    const r = run({ coverage: { complete: false, limitsHit: ["CANARY456", "CANARY789"] } });
    expect(r.status).toBe("not_assessed");
    expect(JSON.stringify(r)).not.toMatch(/CANARY\d+/);
    expect(detailText(r)).toContain("2 limits hit");
  });

  it("uses the singular for one limit hit", () => {
    expect(detailText(run({ coverage: { complete: false, limitsHit: ["x"] } }))).toContain(
      "1 limit hit",
    );
  });

  it("does not read process.env", () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      expect(run({ app: { defaultErrorHandler: "active" } }).status).toBe("pass");
    } finally {
      if (before === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = before;
    }
  });
});

describe("BFE-007 decision branches", () => {
  it("custom handler response combinations", () => {
    const status = (over: Record<string, unknown>) =>
      run({ declarations: [decl({ response: resp(over) })] });
    expect(status({ message: "sent", errorClass: "client-errors-only" }).status).toBe("pass");
    expect(status({ stack: "sent", errorClass: "client-errors-only" }).status).toBe("fail");
    expect(status({ stack: "sent", errorClass: "unknown" }).status).toBe("fail");
    expect(detailText(status({ stack: "sent", errorObject: "sent" }))).toContain(
      "err.stack and the whole error object",
    );
    const unclear = status({ message: "sent", errorObject: "non-literal" });
    expect(unclear.status).toBe("fail");
    expect(unclear.confidence).toBe("low");
    expect(status({ message: "non-literal" }).status).toBe("not_assessed");
    expect(status({ errorObject: "non-literal" }).status).toBe("not_assessed");
    expect(status({ message: "sent", errorClass: "unknown" }).status).toBe("not_assessed");
  });

  it("unresolved scope is not_assessed, route scope is assessed", () => {
    expect(
      run({ declarations: [decl({ scope: "unresolved", response: resp({ stack: "sent" }) })] })
        .status,
    ).toBe("not_assessed");
    expect(
      run({ declarations: [decl({ scope: "route", response: resp({ stack: "sent" }) })] }).status,
    ).toBe("fail");
  });

  it("a gap does not hide a fail but is noted", () => {
    const r = run({
      coverage: { complete: false, limitsHit: [] },
      declarations: [decl({ response: resp({ stack: "sent" }) })],
    });
    expect(r.status).toBe("fail");
    expect(detailText(r)).toContain("result is incomplete");
  });

  it("a gap blocks a pass", () => {
    const r = run({
      coverage: { complete: false, limitsHit: [] },
      declarations: [decl()],
    });
    expect(r.status).toBe("not_assessed");
  });

  it("an unresolved handler blocks a pass", () => {
    const r = run({ declarations: [decl(), decl({ scope: "conditional" })] });
    expect(r.status).toBe("not_assessed");
  });

  it("remediation differs for pass and non-pass without secrets", () => {
    expect(run({ declarations: [decl()] }).remediation).toContain("No change needed");
    expect(
      run({ app: { defaultErrorHandler: "active" }, environment: { nodeEnv: "other" } })
        .remediation,
    ).toContain("NODE_ENV=production");
  });
});

describe("BFE-007 review fixes", () => {
  it("replaced without a global custom handler is not_assessed", () => {
    expect(run({ declarations: [] }).status).toBe("not_assessed");
    expect(run({ declarations: [decl({ scope: "route" })] }).status).toBe("not_assessed");
    expect(run({ declarations: [decl()] }).status).toBe("pass");
  });

  it("sent-outside-production follows the environment", () => {
    const go = (nodeEnv: string, production = "declared") =>
      run({
        environment: { production, nodeEnv },
        declarations: [decl({ response: resp({ stack: "sent-outside-production" }) })],
      });
    expect(go("production").status).toBe("pass");
    expect(go("other").status).toBe("fail");
    expect(go("unset").confidence).toBe("medium");
    expect(go("non-literal").status).toBe("not_assessed");
    expect(go("production", "not_declared").status).toBe("not_assessed");
  });

  it("rejects complete:true with limitsHit", () => {
    const r = run({ coverage: { complete: true, limitsHit: ["x"] } });
    expect(r.status).toBe("not_assessed");
    expect(detailText(r)).toContain("input invalid");
  });
});

// Every combination of facts, checked against a short restatement of the spec. The oracle is
// written separately from the rule on purpose: it catches a false pass no fixture thought of.
describe("BFE-007 never gives a false pass", () => {
  it("passes only when nothing risky or unknown was declared", () => {
    const sent = ["sent", "not_sent", "non-literal", "sent-outside-production"];
    const wrong: string[] = [];
    let passes = 0;
    for (const production of ["declared", "not_declared"])
      for (const nodeEnv of ["production", "other", "unset", "non-literal", "unknown"])
        for (const defaultErrorHandler of ["active", "replaced", "unknown"])
          for (const scope of ["global", "route", "conditional", "unresolved"])
            for (const errorClass of ["unexpected", "client-errors-only", "unknown"])
              for (const stack of sent)
                for (const message of sent)
                  for (const errorObject of sent) {
                    const response = { stack, message, errorObject, errorClass };
                    const facts = { production, nodeEnv, defaultErrorHandler, scope, ...response };
                    const isProd = production === "declared" && nodeEnv === "production";
                    const hidden = (v: string) =>
                      v === "not_sent" || (v === "sent-outside-production" && isProd);
                    const safe =
                      (scope === "global" || scope === "route") &&
                      hidden(stack) &&
                      hidden(errorObject) &&
                      (hidden(message) ||
                        (errorClass === "client-errors-only" &&
                          (message === "sent" || message === "sent-outside-production") &&
                          // Known to be sent or not sent; an unknown environment is not enough.
                          (message === "sent" ||
                            (production === "declared" &&
                              ["other", "unset"].includes(nodeEnv))))) &&
                      (defaultErrorHandler === "active"
                        ? isProd
                        : defaultErrorHandler === "replaced" && scope === "global");
                    const { status } = run({
                      app: { defaultErrorHandler },
                      environment: { production, nodeEnv },
                      declarations: [decl({ scope, response })],
                    });
                    if (status === "pass") passes++;
                    if ((status === "pass") !== safe) wrong.push(JSON.stringify(facts));
                  }
    expect(wrong).toEqual([]);
    expect(passes).toBeGreaterThan(0);
  });
});

describe("BFE-007 rule definition", () => {
  it("is registered in sorted order with the spec metadata", () => {
    expect(builtinRules.map((r) => r.id)).toEqual([...builtinRules.map((r) => r.id)].sort());
    expect(builtinRules).toContain(bfe007);
    expect(bfe007).toMatchObject({ id: "BFE-007", version: "2.0.0", defaultSeverity: "medium" });
    expect(bfe007.references.length).toBeGreaterThan(0);
  });

  it("runs through the engine", () => {
    const findings = runRules(
      createRegistry([bfe007]),
      build({ declarations: [decl({ response: resp({ stack: "sent" }) })] }),
      { now: NOW },
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: "BFE-007",
      severity: "medium",
      status: "fail",
      confidence: "high",
    });
    expect(findings[0]?.references).toHaveLength(4);
  });
});
