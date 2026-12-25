// Public evidence types vs. the internal Zod schemas, `schemaVersion`, and validateRuleInput.
import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import {
  builtinRules,
  InputInvalidError,
  runRules,
  validateRuleInput,
  type RuleInputs,
} from "../src/index.js";
import type { securityHeadersInputSchema } from "../src/rules/bfe-001-input.js";
import type { corsInputSchema } from "../src/rules/bfe-002-input.js";
import type { requestSizeInputSchema } from "../src/rules/bfe-003-input.js";
import type { loginRateLimitInputSchema } from "../src/rules/bfe-004-input.js";
import type { sensitiveLoggingInputSchema } from "../src/rules/bfe-005-input.js";
import type { trustedProxyInputSchema } from "../src/rules/bfe-006-input.js";
import type { stackTracesInputSchema } from "../src/rules/bfe-007-input.js";
import type { sessionCookiesInputSchema } from "../src/rules/bfe-008-input.js";

const NOW = "2026-01-02T03:04:05.000Z";
const IDS = builtinRules.map((r) => r.id) as (keyof RuleInputs)[];

const seen = { complete: true, limitsHit: [] };
const seenAll = { ...seen, unresolvedMiddleware: false };

/** One small valid input per rule, typed the way a user would write it. */
const VALID: RuleInputs = {
  "BFE-001": {
    app: { kind: "api", expressAppFound: true },
    transport: { https: "app" },
    proxy: { present: "no", headerConfig: "not_supplied" },
    coverage: seenAll,
    settings: { poweredBy: "disabled" },
    helmet: { dependency: "present", mounts: [] },
    headers: [],
  },
  "BFE-002": {
    app: { expressAppFound: true },
    cors: { state: "not_set", configs: [] },
    edge: { addsCorsHeaders: "no" },
    coverage: seen,
  },
  "BFE-003": {
    app: { expressAppFound: true, expressMajor: 5, legacyBodyParser: false },
    coverage: seenAll,
    declarations: [],
    proxy: { present: "no", bodyLimitConfig: "not_supplied", appReachableDirectly: "yes" },
  },
  "BFE-004": {
    app: { expressAppFound: true, expressMajor: 5 },
    coverage: seenAll,
    authRoutes: [],
    limiters: [],
    deployment: {
      instances: "single",
      gateway: { present: "no", rateLimitConfig: "not_supplied", appReachableDirectly: "yes" },
    },
  },
  "BFE-005": { app: { expressAppFound: true }, loggers: [], coverage: seen },
  "BFE-006": {
    app: { expressAppFound: true },
    deployment: {
      topology: "none",
      proxyAddresses: [],
      directExposure: "yes",
      forwardedHeaderHandling: "unknown",
    },
    trustProxy: { state: "not_set" },
    coverage: seen,
  },
  "BFE-007": {
    app: { expressAppFound: true, expressMajor: 5, defaultErrorHandler: "active" },
    coverage: seenAll,
    environment: { production: "declared", nodeEnv: "production" },
    declarations: [],
  },
  "BFE-008": {
    app: { expressAppFound: true },
    deployment: { https: "yes", tlsTermination: "app", trustProxy: "off" },
    cookies: [],
    coverage: seen,
  },
};

describe("public evidence types", () => {
  // Checked by `npm run typecheck`: a type that differs from its schema does not compile.
  it("match the Zod schemas exactly", () => {
    expectTypeOf<RuleInputs["BFE-001"]>().toEqualTypeOf<
      z.input<typeof securityHeadersInputSchema>
    >();
    expectTypeOf<RuleInputs["BFE-002"]>().toEqualTypeOf<z.input<typeof corsInputSchema>>();
    expectTypeOf<RuleInputs["BFE-003"]>().toEqualTypeOf<z.input<typeof requestSizeInputSchema>>();
    expectTypeOf<RuleInputs["BFE-004"]>().toEqualTypeOf<
      z.input<typeof loginRateLimitInputSchema>
    >();
    expectTypeOf<RuleInputs["BFE-005"]>().toEqualTypeOf<
      z.input<typeof sensitiveLoggingInputSchema>
    >();
    expectTypeOf<RuleInputs["BFE-006"]>().toEqualTypeOf<z.input<typeof trustedProxyInputSchema>>();
    expectTypeOf<RuleInputs["BFE-007"]>().toEqualTypeOf<z.input<typeof stackTracesInputSchema>>();
    expectTypeOf<RuleInputs["BFE-008"]>().toEqualTypeOf<
      z.input<typeof sessionCookiesInputSchema>
    >();
  });
});

describe.each(IDS)("%s evidence schemaVersion", (id) => {
  const rule = builtinRules.find((r) => r.id === id)!;
  const evaluate = (input: unknown) => runRules([rule], input, { now: NOW })[0]!;

  it("may be omitted or 1, with the same result", () => {
    const input = VALID[id];
    const without = evaluate(input);
    expect(without.evidence[0]?.detail).not.toMatch(/input invalid/);
    expect(evaluate({ ...input, schemaVersion: 1 })).toEqual(without);
  });

  it.each([2, 0, "1", "1.0", null, "BFE_CANARY_TOKEN_7f3a91"])(
    "%j is not assessed and the value is not echoed",
    (schemaVersion) => {
      const finding = evaluate({ ...VALID[id], schemaVersion });
      expect(finding.status).toBe("not_assessed");
      expect(finding.evidence[0]?.detail).toBe("input invalid: schemaVersion");
      expect(JSON.stringify(finding)).not.toContain("BFE_CANARY");
    },
  );
});

describe("validateRuleInput", () => {
  it.each(IDS)("%s: accepts valid evidence, names invalid fields only", (id) => {
    const input = VALID[id];
    expect(validateRuleInput(id, input).ok).toBe(true);
    const bad = validateRuleInput(id, { ...input, app: "BFE_CANARY_TOKEN_7f3a91" });
    expect(bad).toEqual({ ok: false, problem: "input invalid: app" });
  });

  it("fills in default options", () => {
    const input = { ...VALID["BFE-004"], options: { failAttemptsPerMinute: 90 } };
    const result = validateRuleInput("BFE-004", input);
    expect(result.ok && result.input.options).toEqual({
      warnAttemptsPerMinute: 30,
      failAttemptsPerMinute: 90,
      warnAttemptsPerWindow: 100,
    });
  });

  it.each(["BFE-999", "constructor", "__proto__", "BFE_CANARY_TOKEN_7f3a91"])(
    "throws a typed error for unknown rule %s without echoing it",
    (id) => {
      const call = () => validateRuleInput(id as "BFE-001", {});
      expect(call).toThrow(InputInvalidError);
      expect(call).not.toThrow(id);
    },
  );
});
