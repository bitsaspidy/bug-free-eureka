import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bfe008,
  builtinRules,
  createRegistry,
  evaluateSessionCookies,
  runRules,
  type SessionCookiesInput,
} from "../../src/index.js";
import { sessionCookiesInputSchema } from "../../src/rules/bfe-008-input.js";

const NOW = "2026-01-02T03:04:05.000Z";
const FIXTURE_DIR = new URL("../../../../tests/fixtures/rules/bfe-008/", import.meta.url);

interface Fixture {
  name: string;
  overrides: Record<string, unknown>;
  expected: { status: string; confidence: string };
}

const BASE_COOKIE = {
  kind: "express-session",
  scope: "global",
  location: "src/app.ts:10",
  cookieOptions: "literal",
  secure: { state: "literal", value: true },
  httpOnly: { state: "default" },
  sameSite: { state: "literal", value: "lax" },
  maxAge: { state: "literal", ms: 3_600_000 },
  expires: { state: "default" },
  domain: { state: "default" },
  path: { state: "default" },
  proxy: { state: "default" },
  name: { state: "custom" },
  secret: { state: "environment" },
};

const BASE = {
  app: { expressAppFound: true },
  deployment: { https: "yes", tlsTermination: "proxy", trustProxy: "on" },
  cookies: [BASE_COOKIE],
  coverage: { complete: true, limitsHit: [] },
};

type Obj = Record<string, unknown>;

function build(overrides: Obj): SessionCookiesInput {
  const out: Obj = { ...BASE };
  for (const [key, value] of Object.entries(overrides)) {
    if (key === "cookies") {
      out.cookies = (value as Obj[]).map((c) => ({ ...BASE_COOKIE, ...c }));
    } else if (typeof value === "object" && value !== null) {
      out[key] = { ...(out[key] as Obj), ...value };
    } else {
      out[key] = value;
    }
  }
  return out as unknown as SessionCookiesInput;
}

const one = (cookie: Obj, extra: Obj = {}): SessionCookiesInput =>
  build({ cookies: [cookie], ...extra });

const fixtures: Fixture[] = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, FIXTURE_DIR), "utf8")) as Fixture);

// Leak check: no canary value may appear in rule output, in any letter case.
const CANARIES = /CANARY\d|hunter2|<script\b|etc\/passwd/i;

describe("BFE-008 spec fixtures", () => {
  it("loads every fixture", () => {
    expect(fixtures).toHaveLength(46);
  });

  describe.each(fixtures)("$name", (fx) => {
    const input = build(fx.overrides);
    const result = evaluateSessionCookies(input);

    it("returns the expected status and confidence", () => {
      expect({ status: result.status, confidence: result.confidence }).toEqual(fx.expected);
    });

    it("has evidence, no secrets, and is deterministic", () => {
      expect(result.evidence.length).toBeGreaterThan(0);
      expect(JSON.stringify(result)).not.toMatch(CANARIES);
      expect(evaluateSessionCookies(structuredClone(input))).toEqual(result);
    });
  });
});

describe("BFE-008 decision details", () => {
  it("never fails on unknown facts alone", () => {
    const unknowns = [
      one({ secure: { state: "default" } }, { deployment: { https: "unknown" } }),
      one(
        { secure: { state: "literal", value: "auto" } },
        { deployment: { trustProxy: "unknown" } },
      ),
      one({ cookieOptions: "non-literal", secure: { state: "non-literal" } }),
    ];
    for (const input of unknowns) expect(evaluateSessionCookies(input).status).not.toBe("fail");
  });

  it("treats a cookie-session without secure like auto", () => {
    const base = { kind: "cookie-session", secure: { state: "default" } };
    expect(evaluateSessionCookies(one(base, { deployment: { trustProxy: "off" } })).status).toBe(
      "fail",
    );
    expect(evaluateSessionCookies(one(base)).status).toBe("pass");
  });

  it("handles auto on plain HTTP and when TLS is undeclared", () => {
    const auto = { secure: { state: "literal", value: "auto" } };
    expect(evaluateSessionCookies(one(auto, { deployment: { https: "no" } })).status).toBe("pass");
    expect(evaluateSessionCookies(one(auto, { deployment: { https: "unknown" } })).status).toBe(
      "not_assessed",
    );
  });

  it("covers every sameSite=none and absent-sameSite combination", () => {
    const none = { sameSite: { state: "literal", value: "none" } };
    const off = { sameSite: { state: "literal", value: "off" } };
    const insecure = { secure: { state: "literal", value: false } };
    const http = { deployment: { https: "no" } };
    const unknown = { deployment: { https: "unknown" } };
    expect(evaluateSessionCookies(one(none)).status).toBe("warning"); // C2
    expect(
      evaluateSessionCookies(one({ ...none, secure: { state: "default" } }, http)).status,
    ).toBe("warning");
    expect(
      evaluateSessionCookies(one({ ...none, secure: { state: "default" } }, unknown)).status,
    ).toBe("not_assessed");
    expect(evaluateSessionCookies(one(off)).status).toBe("pass");
    expect(
      evaluateSessionCookies(one({ ...off, secure: { state: "default" } }, unknown)).status,
    ).toBe("not_assessed");
    expect(evaluateSessionCookies(one({ ...off, ...insecure })).status).toBe("fail");
  });

  it("reports an explicit non-literal for each option as not_assessed", () => {
    for (const key of ["httpOnly", "sameSite", "maxAge", "secure"]) {
      const r = evaluateSessionCookies(one({ [key]: { state: "non-literal" } }));
      expect(r.status).toBe("not_assessed");
    }
  });

  it("accepts an explicit httpOnly true and passes", () => {
    const r = evaluateSessionCookies(one({ httpOnly: { state: "literal", value: true } }));
    expect(r.status).toBe("pass");
    expect(JSON.stringify(r)).not.toMatch(/is secure|compliant|bug-free/i);
    expect(r.remediation).toContain("not a guarantee");
  });

  it("warns for a 30 to 365 day maxAge at low confidence and a 31 day boundary", () => {
    const day = 86_400_000;
    const at30 = evaluateSessionCookies(one({ maxAge: { state: "literal", ms: 30 * day } }));
    const at31 = evaluateSessionCookies(one({ maxAge: { state: "literal", ms: 31 * day } }));
    expect(at30.status).toBe("pass");
    expect(at31).toMatchObject({ status: "warning", confidence: "low" });
  });

  it("returns neutral remediation per outcome", () => {
    expect(evaluateSessionCookies(build({ app: { expressAppFound: false } })).remediation).toMatch(
      /Non-Express/,
    );
    const fail = evaluateSessionCookies(one({ httpOnly: { state: "literal", value: false } }));
    expect(fail.remediation).toContain("Express:");
    expect(fail.remediation).not.toMatch(/\bconnect\.sid\b/);
  });

  it("is independent of declaration order", () => {
    const a = {};
    const b = { location: "src/b.ts:3", httpOnly: { state: "literal", value: false } };
    expect(evaluateSessionCookies(build({ cookies: [a, b] }))).toEqual(
      evaluateSessionCookies(build({ cookies: [b, a] })),
    );
  });

  it("caps itemized evidence", () => {
    const weak = { secure: { state: "literal", value: false }, secret: { state: "literal" } };
    const many = Array.from({ length: 30 }, (_, i) => ({ ...weak, location: `src/a${i}.ts:1` }));
    const r = evaluateSessionCookies(build({ cookies: many }));
    expect(r.evidence.some((e) => e.detail.startsWith("and "))).toBe(true);
    expect(r.evidence.length).toBeLessThanOrEqual(42);
  });

  it("echoes only a safe file:line location", () => {
    const weak = { httpOnly: { state: "literal", value: false } };
    const good = evaluateSessionCookies(one({ ...weak, location: "src/app.ts:7" }));
    expect(good.evidence.some((e) => e.location === "src/app.ts:7")).toBe(true);
    const bad = evaluateSessionCookies(one({ ...weak, location: "a b:1\n" }));
    expect(bad.evidence.some((e) => e.location === "unknown-location")).toBe(true);
  });
});

describe("BFE-008 review fixes", () => {
  const auto = { secure: { state: "literal", value: "auto" } };
  const details = (r: { evidence: { detail: string }[] }): string =>
    r.evidence.map((e) => e.detail).join("\n");

  it("proxy overrides trust proxy only for express-session auto", () => {
    const off = { deployment: { trustProxy: "off" } };
    // proxy omitted follows trust proxy (S6 fail when off)
    expect(evaluateSessionCookies(one(auto, off)).status).toBe("fail");
    // proxy:true ignored when secure is not auto
    const t = { proxy: { state: "literal", value: true } };
    expect(evaluateSessionCookies(one({ ...t, secure: { state: "default" } }, off)).status).toBe(
      "fail",
    );
  });

  it("maps auto to the secure:true row for res.cookie and cookie-session", () => {
    const off = { deployment: { trustProxy: "off" } };
    const http = { deployment: { https: "unknown" } };
    for (const kind of ["res-cookie", "cookie-session"]) {
      const c = { ...auto, kind, ...(kind === "res-cookie" ? { purpose: "session" } : {}) };
      const hardened = { ...c, httpOnly: { state: "literal", value: true } };
      expect(evaluateSessionCookies(one(hardened, off)).status).toBe("pass");
      expect(evaluateSessionCookies(one(hardened, http)).status).toBe("pass");
    }
  });

  it("does not call an expires-only cookie a browser-session cookie", () => {
    const r = evaluateSessionCookies(
      one({
        maxAge: { state: "default" },
        expires: { state: "literal", ms: 400 * 86_400_000 },
      }),
    );
    expect(details(r)).not.toMatch(/browser-session/);
    const none = evaluateSessionCookies(one({ maxAge: { state: "default" } }));
    expect(details(none)).toMatch(/maxAge/);
    const ok = evaluateSessionCookies(
      one({ maxAge: { state: "default" }, expires: { state: "literal", ms: 3_600_000 } }),
    );
    expect(ok.status).toBe("pass");
    expect(details(ok)).not.toMatch(/browser-session/);
  });

  it("assesses expires non-literal and path", () => {
    const nl = { expires: { state: "non-literal" } };
    expect(evaluateSessionCookies(one(nl)).status).toBe("not_assessed");
    expect(evaluateSessionCookies(one({ path: { state: "non-literal" } })).status).toBe(
      "not_assessed",
    );
    expect(evaluateSessionCookies(one({ path: { state: "literal" } })).status).toBe("pass");
    const opts = evaluateSessionCookies(one({ cookieOptions: "non-literal" }));
    expect(details(opts)).toMatch(/domain D3/);
  });

  it("reports a set domain as evidence without echoing it", () => {
    const r = evaluateSessionCookies(one({ domain: { state: "literal" } }));
    expect(details(r)).toMatch(/domain P1 warning \(low\).*subdomain/);
  });

  it("an https-unknown auto declaration is S4 not_assessed", () => {
    const r = evaluateSessionCookies(one(auto, { deployment: { https: "unknown" } }));
    expect(details(r)).toMatch(/secure S4/);
  });
});

describe("BFE-008 input schema", () => {
  const reject = (input: unknown): void => {
    expect(sessionCookiesInputSchema.safeParse(input).success).toBe(false);
    const r = evaluateSessionCookies(input);
    expect(r.status).toBe("not_assessed");
    expect(r.evidence[0]?.detail).toMatch(/^input invalid: /);
  };

  it("rejects non-objects, pollution keys and oversize input", () => {
    reject(null);
    reject("x");
    reject({ ...BASE, __proto__x: 1 });
    reject({ ...BASE, cookies: Array.from({ length: 51 }, () => BASE_COOKIE) });
    reject({ ...BASE, coverage: { complete: true, limitsHit: Array(201).fill("x") } });
    reject(one({ location: "x".repeat(501) }));
  });

  it("rejects bad numbers and purpose misuse", () => {
    for (const ms of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
      reject(one({ maxAge: { state: "literal", ms } }));
    }
    reject(one({ purpose: "other" })); // purpose other on a non-res-cookie
    reject(one({ kind: "res-cookie" })); // res-cookie without purpose
  });

  it("rejects option values on cookieOptions absent and proxy outside express-session", () => {
    reject(one({ cookieOptions: "absent" })); // base carries literal secure/sameSite/maxAge
    reject(one({ proxy: { state: "literal", value: true }, kind: "cookie-session" }));
    const bare = {
      cookieOptions: "absent",
      secure: { state: "default" },
      sameSite: { state: "default" },
      maxAge: { state: "default" },
    };
    expect(sessionCookiesInputSchema.safeParse(one(bare)).success).toBe(true);
  });

  it("accepts purpose session on a non-res-cookie declaration", () => {
    expect(evaluateSessionCookies(one({ purpose: "session" })).status).toBe("pass");
  });
});

describe("BFE-008 registry integration", () => {
  it("is registered, sorted and runs through the engine", () => {
    expect(builtinRules.map((r) => r.id)).toEqual([...builtinRules.map((r) => r.id)].sort());
    expect(builtinRules).toContain(bfe008);
    expect(bfe008).toMatchObject({ id: "BFE-008", version: "3.1.0", defaultSeverity: "high" });
    const findings = runRules(createRegistry([bfe008]), build({}), { now: NOW });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ ruleId: "BFE-008", severity: "high", status: "pass" });
  });
});
