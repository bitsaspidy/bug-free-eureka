import { issuePaths } from "../engine/schemas.js";
import { compare } from "../engine/sort.js";
import { safeLocation as sharedSafeLocation } from "./shared/safe-location.js";
import type { Confidence, Evidence, Rule, RuleResult } from "../types/index.js";
import {
  loginRateLimitInputSchema,
  rateLimitOptionsSchema,
  type AuthRoute,
  type CountValue,
  type LimiterDeclaration,
  type ParsedLoginRateLimitInput,
  type ParsedLoginRateLimitOptions,
} from "./bfe-004-input.js";

// Evidence contains only fixed enums, normalized integers, fixed verdict phrases and a
// location accepted by safeLocation. Route paths, option expressions, ids, limitsHit text
// and raw source never reach the output.

const UNKNOWN_LOCATION = "unknown-location";
const MAX_ITEMIZED = 20;
/** @bug-free-eureka/express createRateLimiter defaults (limit 100 per 60000 ms, key req.ip). */
const BFE_DEFAULT_MAX = 100;
const BFE_DEFAULT_WINDOW_MS = 60_000;

type Status = "pass" | "warning" | "fail" | "not_assessed";

const LEVELS: readonly Confidence[] = ["low", "medium", "high"];
function minConf(list: readonly Confidence[]): Confidence {
  let out: Confidence = "high";
  for (const c of list) if (LEVELS.indexOf(c) < LEVELS.indexOf(out)) out = c;
  return list.length === 0 ? "low" : out;
}

interface Outcome {
  status: Status;
  reason: string;
  confidence: Confidence;
}

const out = (status: Status, reason: string, confidence: Confidence = "medium"): Outcome => ({
  status,
  reason,
  confidence,
});

/** Subset of a limiter judged by judgePolicy (limiters and declared gateway policies). */
interface Policy {
  source: LimiterDeclaration["source"] | "gateway";
  max: CountValue;
  windowMs: CountValue;
  key: LimiterDeclaration["key"];
  store: LimiterDeclaration["store"] | "not-applicable";
  storeFailMode: LimiterDeclaration["storeFailMode"];
  skipPresent: boolean;
}

function safeLocation(location: string): string {
  return sharedSafeLocation(location) ?? UNKNOWN_LOCATION;
}

// ---------------------------------------------------------------- policy (spec 3.1)

function resolve(
  v: CountValue,
  source: Policy["source"],
  dflt: number,
): number | "unbounded" | "na" {
  if (v.state === "literal") return v.value;
  if (v.state === "unbounded") return "unbounded";
  if (v.state === "default" && source === "bfe-express") return dflt;
  return "na"; // non-literal, or a library default that is not pinned by this rule
}

type Deployment = ParsedLoginRateLimitInput["deployment"];

/** True when the limiter counts per req.ip, so Express `trust proxy` decides who the client is. */
function usesReqIp(p: Policy): boolean {
  if (p.source === "gateway") return false; // a gateway keys on its own view of the client
  return (
    p.key === "ip" ||
    p.key === "ip-and-account" ||
    (p.key === "default" && p.source === "bfe-express")
  );
}

function judgePolicy(p: Policy, dep: Deployment, opts: ParsedLoginRateLimitOptions): Outcome {
  const { instances } = dep;
  const trust = dep.trustProxy ?? "unknown";
  const max = resolve(p.max, p.source, BFE_DEFAULT_MAX);
  // L1-L3: definite failures first; a non-literal elsewhere cannot rescue them.
  if (max === "unbounded") return out("fail", "limit is unbounded");
  if (p.key === "spoofable-header") {
    return out(
      "fail",
      "limiter is keyed on a client-controlled header, so each attempt can use a fresh key",
    );
  }
  if (p.store === "memory" && instances === "multiple") {
    return out(
      "fail",
      "in-memory counters with multiple instances declared; each instance counts separately",
    );
  }
  if (usesReqIp(p) && trust === "all") {
    return out(
      "fail",
      "limiter is keyed on req.ip while trust proxy trusts every hop, so the client controls the key through X-Forwarded-For",
    );
  }
  // L4: anything not verifiable.
  const windowMs = resolve(p.windowMs, p.source, BFE_DEFAULT_WINDOW_MS);
  if (p.skipPresent)
    return out(
      "not_assessed",
      "a skip function is configured; its effect cannot be verified",
      "low",
    );
  if (p.key === "non-literal" || (p.key === "default" && p.source !== "bfe-express")) {
    return out(
      "not_assessed",
      "key is not a literal or relies on an unpinned default; value cannot be verified",
      "low",
    );
  }
  if (usesReqIp(p) && trust === "unknown" && dep.gateway.present !== "no") {
    return out(
      "not_assessed",
      "limiter is keyed on req.ip, a proxy or gateway may be present and trust proxy is not known; the key may be client-controlled",
      "low",
    );
  }
  if (p.store === "unknown" && instances !== "single") {
    return out(
      "not_assessed",
      "store is not identified and the instance count is not single",
      "low",
    );
  }
  if (p.store === "shared" && p.storeFailMode === "unknown" && instances === "multiple") {
    return out(
      "not_assessed",
      "shared store with multiple instances and an unknown store-failure mode",
      "low",
    );
  }
  if (max === "na" || windowMs === "na" || windowMs === "unbounded") {
    return out("not_assessed", "limit or window is not a literal; value cannot be verified", "low");
  }
  // L5: rate.
  const perMinute = (max * 60_000) / windowMs;
  if (perMinute > opts.failAttemptsPerMinute) {
    return out(
      "fail",
      `allows about ${Math.floor(perMinute)} attempts per minute per key, above ${opts.failAttemptsPerMinute}`,
    );
  }
  if (perMinute > opts.warnAttemptsPerMinute) {
    return out(
      "warning",
      `allows about ${Math.floor(perMinute)} attempts per minute per key, above ${opts.warnAttemptsPerMinute}`,
    );
  }
  // L9a: burst. A long window hides a large budget behind a low average rate, yet a client can
  // spend the whole budget at once (for example 1,000,000 attempts per 30 days).
  if (max > opts.warnAttemptsPerWindow) {
    return out(
      "warning",
      `allows ${max} attempts per key in one window, above ${opts.warnAttemptsPerWindow}; all of them can be used at once`,
    );
  }
  // L6: store caveats.
  if (p.store === "memory" && instances === "unknown") {
    return out("warning", "in-memory counters and the number of instances is not declared", "low");
  }
  if (p.store === "shared" && p.storeFailMode === "fail-open") {
    return out(
      "warning",
      "limiter fails open when its store errors; login attempts are then unlimited",
    );
  }
  return out("pass", `bounded at about ${Math.ceil(perMinute)} attempts per minute per key`);
}

// ---------------------------------------------------------------- per-route

/** Better outcome wins: a protecting limiter is not undone by a weaker one stacked beside it. */
const BEST_ORDER: Readonly<Record<Status, number>> = {
  pass: 0,
  not_assessed: 1,
  warning: 2,
  fail: 3,
};

function judgeRoute(
  r: AuthRoute,
  byId: ReadonlyMap<string, LimiterDeclaration>,
  input: ParsedLoginRateLimitInput,
  opts: ParsedLoginRateLimitOptions,
): Outcome {
  if (r.scope !== "resolved") {
    return out(
      "not_assessed",
      "registered inside a condition or an unresolved module; production behavior unknown",
      "low",
    );
  }
  const dep = input.deployment;
  const { gateway } = dep;
  const candidates: Outcome[] = [];
  for (const id of r.limiterIds) {
    const l = byId.get(id);
    candidates.push(
      l === undefined
        ? out("not_assessed", "a referenced limiter was not resolved", "low")
        : judgePolicy(l, dep, opts),
    );
  }
  if (gateway.present === "yes") {
    const gp = gateway.declaredPolicy;
    if (gp === undefined && gateway.rateLimitConfig === "not_supplied") {
      candidates.push(
        out(
          "not_assessed",
          "a gateway or proxy is declared and its rate-limit config was not supplied (supply the config or declare the policy)",
          "low",
        ),
      );
    } else if (gp !== undefined) {
      candidates.push(judgeGateway(gp, gateway.appReachableDirectly, dep, opts));
    }
  }
  const conf = r.detection === "declared" ? "medium" : "low";
  if (candidates.length === 0) {
    return out(
      "fail",
      gateway.present === "unknown"
        ? "no rate-limit policy is declared for this route (a gateway was not described to this tool)"
        : "no rate-limit policy is declared for this route",
      gateway.present === "unknown" ? "low" : conf,
    );
  }
  let best = candidates[0] as Outcome;
  for (const c of candidates) if (BEST_ORDER[c.status] < BEST_ORDER[best.status]) best = c;
  return { ...best, confidence: minConf([best.confidence, conf]) };
}

function judgeGateway(
  gp: NonNullable<ParsedLoginRateLimitInput["deployment"]["gateway"]["declaredPolicy"]>,
  reachable: "yes" | "no" | "unknown",
  dep: Deployment,
  opts: ParsedLoginRateLimitOptions,
): Outcome {
  if (gp.covers === "partial") {
    return out(
      "not_assessed",
      "the declared gateway policy covers only part of the app; whether it covers this route is unknown",
      "low",
    );
  }
  const o = judgePolicy(
    {
      source: "gateway",
      max: gp.max,
      windowMs: gp.windowMs,
      key: gp.key,
      store: "not-applicable",
      storeFailMode: "unknown",
      skipPresent: false,
    },
    dep,
    opts,
  );
  if (o.status === "pass" && reachable !== "no") {
    return out(
      "warning",
      `${o.reason}; the gateway policy can be bypassed or reachability is not declared`,
      "low",
    );
  }
  return o;
}

// ---------------------------------------------------------------- text and aggregation

interface RState extends Outcome {
  kind: string;
  detection: string;
  location: string;
}

const STATUS_ORDER: Readonly<Record<Status, number>> = {
  fail: 0,
  warning: 1,
  not_assessed: 2,
  pass: 3,
};

function routeEvidence(s: RState): Evidence {
  return {
    source: "source",
    detail: `${s.kind} route (${s.detection}): ${s.status} (${s.confidence}) - ${s.reason}`,
    location: s.location,
  };
}

function compareEvidence(a: Evidence, b: Evidence): number {
  return (
    compare(a.source, b.source) ||
    compare(a.location ?? "", b.location ?? "") ||
    compare(a.detail, b.detail)
  );
}

function notAssessed(evidence: Evidence[], remediation: string): RuleResult {
  return {
    status: "not_assessed",
    confidence: "low",
    evidence: evidence.sort(compareEvidence),
    remediation,
  };
}

function buildRemediation(status: Status): string {
  if (status === "pass") {
    return "No change needed for the checked routes: each had a declared rate-limit policy within the default thresholds in the supplied evidence. This is not a guarantee against credential stuffing or brute force. Re-run the audit after changing routes, limiters or gateway configuration.";
  }
  return [
    "Rate-limit login, token, password-reset and OTP-verification routes with a small bounded budget per key (for example 5 to 10 attempts per 15 minutes), keyed on the client IP and, where possible, the account identifier. Never key on a client-controlled header such as X-Forwarded-For unless a trusted proxy sets it (see BFE-006). Use a shared store when you run more than one instance, and prefer failing closed on store errors for login. If a gateway or proxy enforces the limit, declare its policy in the deployment block or supply its config so the next scan can see it. Rate limiting does not replace strong password hashing, MFA or account lockout design.",
    'Express: import { createRateLimiter } from "@bug-free-eureka/express"; app.use("/login", createRateLimiter({ name: "login", limit: 5, windowMs: 900_000, onStoreError: "fail-closed", store: sharedStore })); or express-rate-limit with a literal limit and windowMs and a shared store.',
  ].join("\n");
}

export function evaluateLoginRateLimit(raw: unknown): RuleResult {
  const parsed = loginRateLimitInputSchema.safeParse(raw);
  if (!parsed.success) {
    return notAssessed(
      [{ source: "input", detail: `input invalid: ${issuePaths(parsed.error)}` }],
      "Provide input matching the LoginRateLimitInput schema (see docs/rules/BFE-004.md section 2.1).",
    );
  }
  const input = parsed.data;
  const opts = input.options ?? rateLimitOptionsSchema.parse({});
  const byId = new Map(input.limiters.map((l) => [l.id, l]));

  const states: RState[] = input.authRoutes.map((r) => ({
    ...judgeRoute(r, byId, input, opts),
    kind: r.kind,
    detection: r.detection,
    location: safeLocation(r.location),
  }));
  states.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      compare(a.location, b.location) ||
      compare(routeEvidence(a).detail, routeEvidence(b).detail),
  );

  const resolved = input.authRoutes.filter((r) => r.scope === "resolved").length;
  const missing: string[] = [];
  if (!input.app.expressAppFound) missing.push("no Express app was resolved");
  if (input.coverage.unresolvedMiddleware && resolved === 0) {
    missing.push("middleware is built dynamically or has unresolved aliases");
  }
  if (!input.coverage.complete && resolved === 0) {
    const n = input.coverage.limitsHit.length;
    missing.push(
      `scan coverage incomplete; not seen is not absent (${n} limit${n === 1 ? "" : "s"} hit)`,
    );
  }
  if (missing.length > 0) {
    return notAssessed(
      missing.map((detail) => ({ source: "input", detail })),
      "Point the audit at an Express project, resolve the scan limits and unresolved middleware, or declare the authentication routes and rate-limit policy. Non-Express frameworks are not assessed by this rule.",
    );
  }

  const count = (st: Status): RState[] => states.filter((s) => s.status === st);
  const fails = count("fail");
  const warnings = count("warning");
  const unresolved = count("not_assessed");
  const passes = count("pass");
  const gap =
    unresolved.length > 0 || !input.coverage.complete || input.coverage.unresolvedMiddleware;

  const evidence: Evidence[] = states.slice(0, MAX_ITEMIZED).map(routeEvidence);
  if (states.length > MAX_ITEMIZED) {
    evidence.push({ source: "input", detail: `and ${states.length - MAX_ITEMIZED} more routes` });
  }
  const { deployment, app } = input;
  evidence.push({
    source: "input",
    detail: `context: express.major=${app.expressMajor}, routes=${states.length}, limiters=${input.limiters.length}, instances=${deployment.instances}, trustProxy=${deployment.trustProxy ?? "unset"}, gateway.present=${deployment.gateway.present}, gateway.rateLimitConfig=${deployment.gateway.rateLimitConfig}, limits.hit=${input.coverage.limitsHit.length}`,
  });
  if (gap && (fails.length > 0 || warnings.length > 0)) {
    evidence.push({
      source: "input",
      detail: `result is incomplete: ${unresolved.length} unresolved routes, coverage complete=${input.coverage.complete}, unresolved middleware=${input.coverage.unresolvedMiddleware}`,
    });
  }

  let status: Status;
  let confidence: Confidence;
  if (fails.length > 0) {
    status = "fail";
    confidence = minConf([...fails.map((s) => s.confidence), "medium"]);
  } else if (warnings.length > 0) {
    status = "warning";
    confidence = minConf(warnings.map((s) => s.confidence));
  } else if (gap) {
    status = "not_assessed";
    confidence = "low";
    evidence.push({
      source: "input",
      detail: `${unresolved.length} routes could not be assessed, or scan coverage is incomplete; not seen is not absent`,
    });
  } else if (passes.length > 0) {
    status = "pass";
    confidence = minConf(passes.map((s) => s.confidence));
    evidence.push({
      source: "input",
      detail:
        "authentication-like routes were observed with a declared rate-limit policy within the default thresholds in the supplied evidence",
    });
  } else {
    status = "pass";
    confidence = "low";
    evidence.push({
      source: "input",
      detail: "no authentication-like route observed; nothing to rate-limit in the analyzed code",
    });
  }

  return {
    status,
    confidence,
    evidence: evidence.sort(compareEvidence),
    remediation: buildRemediation(status),
  };
}

export const bfe004: Rule<unknown> = {
  id: "BFE-004",
  version: "4.1.0",
  title: "Missing declared login rate-limit policy",
  description:
    "Checks that authentication-like routes (login, token, password reset, OTP verification) have a declared, effective rate-limit policy in the supplied evidence. A pass does not mean the application is secure or resistant to credential stuffing or brute force.",
  defaultSeverity: "high",
  references: [
    "https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html",
    "https://github.com/express-rate-limit/express-rate-limit",
    "https://api-security.owasp.org/editions/2023/en/0xa2-broken-authentication",
  ],
  evaluate: (ctx) => evaluateLoginRateLimit(ctx.input),
};
