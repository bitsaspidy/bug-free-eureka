import { issuePaths } from "../engine/schemas.js";
import { compare } from "../engine/sort.js";
import { safeLocation as sharedSafeLocation } from "./shared/safe-location.js";
import type { Confidence, Evidence, Rule, RuleResult } from "../types/index.js";
import {
  sessionCookiesInputSchema,
  type SessionCookieDeclaration,
  type SessionCookiesInput,
} from "./bfe-008-input.js";

// Evidence is built only from fixed phrases, kinds, scopes, row ids, counts and a validated
// "file:line" location. Cookie names, secrets, keys and limit text are never echoed (spec 2.3).

type Status = RuleResult["status"];
type Deployment = SessionCookiesInput["deployment"];

interface Factor {
  factor: string;
  row: string;
  status: Status;
  confidence: Confidence;
  reason: string;
}

const UNKNOWN_LOCATION = "unknown-location";
const MAX_ITEMIZED = 40;
const DAY_MS = 86_400_000;
const LONG_MS = 30 * DAY_MS;
const VERY_LONG_MS = 365 * DAY_MS;

const f = (
  factor: string,
  row: string,
  status: Status,
  confidence: Confidence,
  reason: string,
): Factor => ({ factor, row, status, confidence, reason });

const CONF_ORDER: Readonly<Record<Confidence, number>> = { low: 0, medium: 1, high: 2 };
const minConf = (list: readonly Confidence[]): Confidence =>
  list.reduce<Confidence>((a, b) => (CONF_ORDER[b] < CONF_ORDER[a] ? b : a), "high");

/** How the Secure attribute ends up on an HTTPS deployment. */
type SecureOutcome = "secure" | "insecure" | "unknown" | "http";

interface SecureResult {
  factor: Factor;
  outcome: SecureOutcome;
}

function secureAuto(dep: Deployment, row: string, trust: Deployment["trustProxy"]): SecureResult {
  if (dep.https === "unknown") {
    return {
      outcome: "unknown",
      factor: f(
        "secure",
        "S4",
        "not_assessed",
        "low",
        "whether the app is served over HTTPS was not declared",
      ),
    };
  }
  if (dep.https === "no") {
    return {
      outcome: "http",
      factor: f(
        "secure",
        "S3",
        "pass",
        "medium",
        "the deployment is declared as plain HTTP, so Secure does not apply",
      ),
    };
  }
  if (dep.tlsTermination === "app") {
    return {
      outcome: "secure",
      factor: f(
        "secure",
        row,
        "pass",
        "medium",
        "Secure follows the connection and TLS ends in the app",
      ),
    };
  }
  if (dep.tlsTermination === "unknown") {
    return {
      outcome: "unknown",
      factor: f(
        "secure",
        "S5",
        "not_assessed",
        "low",
        "automatic Secure depends on where TLS ends, which was not declared",
      ),
    };
  }
  if (trust === "on") {
    return {
      outcome: "secure",
      factor: f(
        "secure",
        row,
        "pass",
        "medium",
        "automatic Secure follows X-Forwarded-Proto through trust proxy; the proxy must set it itself",
      ),
    };
  }
  if (trust === "off") {
    return {
      outcome: "insecure",
      factor: f(
        "secure",
        "S6",
        "fail",
        "high",
        "automatic Secure sees plain HTTP behind the TLS-terminating proxy because trust proxy is off, so the cookie is sent without Secure",
      ),
    };
  }
  return {
    outcome: "unknown",
    factor: f(
      "secure",
      "S5",
      "not_assessed",
      "low",
      "automatic Secure behind a proxy depends on trust proxy, which is not known",
    ),
  };
}

/**
 * express-session "auto": the proxy option overrides the app trust proxy setting for the
 * secure check (true trusts X-Forwarded-Proto, false ignores it, omitted follows trust proxy).
 */
function secureAutoSession(d: SessionCookieDeclaration, dep: Deployment): SecureResult {
  if (d.proxy.state === "non-literal") {
    return {
      outcome: "unknown",
      factor: f(
        "secure",
        "D3",
        "not_assessed",
        "low",
        "the express-session proxy option is not a literal",
      ),
    };
  }
  let trust = dep.trustProxy;
  if (d.proxy.state === "literal") trust = d.proxy.value ? "on" : "off";
  return secureAuto(dep, "S7", trust);
}

function secureFactor(d: SessionCookieDeclaration, dep: Deployment): SecureResult {
  if (d.cookieOptions === "non-literal" || d.secure.state === "non-literal") {
    return {
      outcome: "unknown",
      factor: f("secure", "D3", "not_assessed", "low", "the cookie options are not literals"),
    };
  }
  if (d.secure.state === "literal" && d.secure.value === true) {
    return {
      outcome: "secure",
      factor: f("secure", "S1", "pass", "high", "Secure is set to true"),
    };
  }
  // "auto" is an express-session feature. res.cookie and cookie-session treat it as a truthy
  // value, so it maps to the secure:true row (S1).
  if (d.secure.state === "literal" && d.secure.value === "auto") {
    if (d.kind !== "express-session") {
      return {
        outcome: "secure",
        factor: f("secure", "S1", "pass", "high", "Secure is set (auto counts as true here)"),
      };
    }
    return secureAutoSession(d, dep);
  }
  // cookie-session without a value decides per connection, like "auto"; others omit Secure.
  if (d.secure.state === "default" && d.kind === "cookie-session") {
    return secureAuto(dep, "S7", dep.trustProxy);
  }
  const how = d.secure.state === "default" ? "Secure is not set" : "Secure is false";
  if (dep.https === "yes") {
    return {
      outcome: "insecure",
      factor: f("secure", "S2", "fail", "high", `${how} on a deployment declared as HTTPS`),
    };
  }
  if (dep.https === "no") {
    return {
      outcome: "http",
      factor: f(
        "secure",
        "S3",
        "pass",
        "medium",
        "the deployment is declared as plain HTTP, so Secure does not apply",
      ),
    };
  }
  return {
    outcome: "unknown",
    factor: f(
      "secure",
      "S4",
      "not_assessed",
      "low",
      `${how}, and whether the app is served over HTTPS was not declared`,
    ),
  };
}

function httpOnlyFactor(d: SessionCookieDeclaration): Factor {
  if (d.cookieOptions === "non-literal" || d.httpOnly.state === "non-literal") {
    return f("httpOnly", "D3", "not_assessed", "low", "the cookie options are not literals");
  }
  if (d.httpOnly.state === "literal") {
    return d.httpOnly.value
      ? f("httpOnly", "H3", "pass", "high", "HttpOnly is set to true")
      : f(
          "httpOnly",
          "H1",
          "fail",
          "high",
          "HttpOnly is false, so page scripts can read the session cookie",
        );
  }
  return d.kind === "res-cookie"
    ? f(
        "httpOnly",
        "H2",
        "fail",
        "high",
        "res.cookie does not set HttpOnly by default, so page scripts can read the session cookie",
      )
    : f("httpOnly", "H3", "pass", "high", "HttpOnly is on by default for this middleware");
}

function sameSiteFactor(d: SessionCookieDeclaration, secure: SecureOutcome): Factor {
  if (d.cookieOptions === "non-literal" || d.sameSite.state === "non-literal") {
    return f("sameSite", "D3", "not_assessed", "low", "the cookie options are not literals");
  }
  const value = d.sameSite.state === "literal" ? d.sameSite.value : "off";
  if (value === "lax" || value === "strict") {
    return f("sameSite", "C1", "pass", "high", `SameSite is ${value}`);
  }
  if (value === "none") {
    if (secure === "secure") {
      return f(
        "sameSite",
        "C2",
        "warning",
        "medium",
        "SameSite=None sends the cookie on cross-site requests; CSRF defenses are needed",
      );
    }
    if (secure === "unknown") {
      return f(
        "sameSite",
        "C3",
        "not_assessed",
        "low",
        "SameSite=None needs Secure, and whether Secure applies is unknown",
      );
    }
    return secure === "insecure"
      ? f(
          "sameSite",
          "C4",
          "fail",
          "high",
          "SameSite=None without Secure: browsers reject the cookie or it travels cross-site over HTTP",
        )
      : f(
          "sameSite",
          "C5",
          "warning",
          "low",
          "SameSite=None requires Secure, but the deployment is declared as plain HTTP",
        );
  }
  if (secure === "secure") {
    return f(
      "sameSite",
      "C6",
      "pass",
      "medium",
      "no SameSite attribute is set; browsers apply their own default, and Secure is on",
    );
  }
  if (secure === "unknown") {
    return f(
      "sameSite",
      "C3",
      "not_assessed",
      "low",
      "no SameSite attribute is set, and whether Secure applies is unknown",
    );
  }
  return f(
    "sameSite",
    "C7",
    "warning",
    "medium",
    "no SameSite attribute and no Secure; the cookie relies on browser defaults against CSRF",
  );
}

/** Lifetime of one option (maxAge or expires); "none" means the option is omitted. */
function lifetimeFactor(
  d: SessionCookieDeclaration,
  key: "maxAge" | "expires",
): Factor | undefined {
  const opt = d[key];
  if (d.cookieOptions === "non-literal" || opt.state === "non-literal") {
    return f(key, "D3", "not_assessed", "low", "the cookie options are not literals");
  }
  if (opt.state === "unbounded") {
    return f(
      key,
      "M1",
      "fail",
      "medium",
      `${key} is unbounded, so the session cookie never expires on its own`,
    );
  }
  if (opt.state === "default") {
    // Only a cookie with neither maxAge nor expires is a browser-session cookie.
    const other = d[key === "maxAge" ? "expires" : "maxAge"];
    if (key === "expires" || other.state !== "default") return undefined;
    return f(key, "M4", "pass", "high", "no maxAge or expires: a browser-session cookie");
  }
  if (opt.ms > VERY_LONG_MS) {
    return f(key, "M2", "warning", "medium", `${key} is longer than 365 days`);
  }
  return opt.ms > LONG_MS
    ? f(key, "M3", "warning", "low", `${key} is longer than 30 days`)
    : f(key, "M4", "pass", "high", `${key} is within 30 days`);
}

/** Domain widens the cookie to every subdomain; Path is informational. Neither carries a value. */
function scopeFactors(d: SessionCookieDeclaration): Factor[] {
  const out: Factor[] = [];
  for (const key of ["domain", "path"] as const) {
    const state = d.cookieOptions === "non-literal" ? "non-literal" : d[key].state;
    if (state === "non-literal") {
      out.push(f(key, "D3", "not_assessed", "low", "the cookie options are not literals"));
    } else if (state === "literal" && key === "domain") {
      out.push(
        f(
          key,
          "P1",
          "warning",
          "low",
          "Domain is set, so the cookie is also sent to every subdomain; one weak subdomain exposes the session",
        ),
      );
    } else if (state === "literal") {
      out.push(f(key, "P2", "pass", "high", "Path is set"));
    }
  }
  return out;
}

function nameFactor(d: SessionCookieDeclaration): Factor | undefined {
  if (d.kind === "res-cookie") return undefined;
  if (d.name.state === "non-literal") {
    return f("name", "N2", "not_assessed", "low", "the cookie name is not a literal");
  }
  return d.name.state === "default"
    ? f(
        "name",
        "N1",
        "warning",
        "low",
        "the default cookie name identifies the framework; a hint, not a vulnerability",
      )
    : f("name", "N3", "pass", "high", "a non-default cookie name is set");
}

function secretFactor(d: SessionCookieDeclaration): Factor | undefined {
  if (d.kind === "res-cookie") return undefined;
  switch (d.secret.state) {
    case "environment":
      return f(
        "secret",
        "K4",
        "pass",
        "medium",
        "the secret is read from the environment (strength not assessed)",
      );
    case "literal":
      return f(
        "secret",
        "K1",
        "fail",
        "high",
        "the secret is a hard-coded literal in source (value not shown)",
      );
    case "literal-fallback":
      return f(
        "secret",
        "K2",
        "fail",
        "medium",
        "the secret falls back to a hard-coded literal in source (value not shown)",
      );
    case "absent":
      return f("secret", "K3", "warning", "medium", "no secret is declared");
    default:
      return f(
        "secret",
        "K5",
        "not_assessed",
        "low",
        "the secret is not a literal or environment read",
      );
  }
}

interface DState {
  d: SessionCookieDeclaration;
  factors: Factor[];
  status: Status;
  confidence: Confidence;
}

const STATUS_ORDER: Readonly<Record<Status, number>> = {
  fail: 0,
  warning: 1,
  not_assessed: 2,
  pass: 3,
};

function worst(factors: readonly Factor[]): { status: Status; confidence: Confidence } {
  let status: Status = "pass";
  for (const x of factors) if (STATUS_ORDER[x.status] < STATUS_ORDER[status]) status = x.status;
  const same = factors.filter((x) => x.status === status);
  const confidence = status === "not_assessed" ? "low" : minConf(same.map((x) => x.confidence));
  return { status, confidence: status === "pass" && confidence === "high" ? "medium" : confidence };
}

/** Returns undefined for a declaration that is not a session cookie (ignored). */
function assess(d: SessionCookieDeclaration, dep: Deployment): DState | undefined {
  if (d.kind === "res-cookie" && d.purpose === "other") return undefined;
  let factors: Factor[];
  if (d.scope === "conditional" || d.scope === "unresolved") {
    factors = [
      f(
        "scope",
        "D1",
        "not_assessed",
        "low",
        `the declaration is ${d.scope}; it may not be the one in effect`,
      ),
    ];
  } else if (d.kind === "res-cookie" && d.purpose === "unknown") {
    factors = [
      f(
        "purpose",
        "D2",
        "not_assessed",
        "low",
        "it is not known whether this cookie carries a session",
      ),
    ];
  } else {
    const secure = secureFactor(d, dep);
    factors = [secure.factor, httpOnlyFactor(d), sameSiteFactor(d, secure.outcome)];
    for (const lt of [lifetimeFactor(d, "maxAge"), lifetimeFactor(d, "expires")]) {
      if (lt) factors.push(lt);
    }
    factors.push(...scopeFactors(d));
    for (const extra of [nameFactor(d), secretFactor(d)]) if (extra) factors.push(extra);
  }
  return { d, factors, ...worst(factors) };
}

function safeLocation(location: string): string {
  return sharedSafeLocation(location) ?? UNKNOWN_LOCATION;
}

function compareEvidence(a: Evidence, b: Evidence): number {
  return (
    compare(a.source, b.source) ||
    compare(a.location ?? "", b.location ?? "") ||
    compare(a.detail, b.detail)
  );
}

function stateEvidence(s: DState): Evidence[] {
  const location = safeLocation(s.d.location);
  const out: Evidence[] = [];
  const passed: string[] = [];
  for (const x of s.factors) {
    if (x.status === "pass") {
      passed.push(x.factor);
      continue;
    }
    out.push({
      source: "source",
      location,
      detail: `${s.d.kind} (${s.d.scope}) ${x.factor} ${x.row} ${x.status} (${x.confidence}): ${x.reason}`,
    });
  }
  if (passed.length > 0) {
    out.push({
      source: "source",
      location,
      detail: `${s.d.kind} (${s.d.scope}) checks without findings: ${passed.join(", ")}`,
    });
  }
  return out;
}

const REMEDIATION_NEUTRAL = [
  "1. Serve the app over HTTPS only and set Secure on the session cookie. Behind a TLS-terminating proxy, set trust proxy to the exact proxy hop count so Express sees req.secure, and make the proxy set X-Forwarded-Proto itself.",
  "2. Set HttpOnly so page scripts cannot read the session cookie, and set SameSite to Lax or Strict. Use SameSite=None only for cross-site flows, and then only together with Secure and CSRF defenses.",
  "3. Keep the session lifetime short (a browser-session cookie, or a bounded maxAge), and expire idle sessions on the server.",
  "4. Load the session secret from the environment or a secret manager, never from source, and rotate it by listing the new secret first. Do not keep a hard-coded fallback.",
  "5. Use a non-default cookie name, ideally with the __Host- prefix (Secure, Path=/, no Domain). Hiding the framework is a minor hardening step, not a control.",
  "6. Declare the deployment block (https, tlsTermination, trustProxy) so the next scan can confirm the settings.",
].join("\n");

const REMEDIATION_EXPRESS = [
  "Express:",
  '  app.set("trust proxy", 1);  // exactly the proxies you control; see BFE-006',
  "  app.use(session({",
  '    name: "__Host-sid",',
  "    secret: process.env.SESSION_SECRET,  // never a literal",
  "    resave: false, saveUninitialized: false,",
  '    cookie: { secure: true, httpOnly: true, sameSite: "lax", maxAge: 8 * 60 * 60 * 1000 },',
  "  }));",
  'res.cookie() does not set HttpOnly by default: pass { httpOnly: true, secure: true, sameSite: "lax" }. The default MemoryStore is for development only; use a production store.',
].join("\n");

function buildRemediation(status: Status, gate: boolean): string {
  if (status === "pass") {
    return "No change needed: the declared session-cookie properties passed in the supplied evidence. This is not a guarantee about the application. Re-run the audit after changes to the session setup, the proxy chain or the deployment.";
  }
  if (gate) {
    return "Point the audit at an Express project. Non-Express frameworks are not assessed by this rule.";
  }
  return `${REMEDIATION_NEUTRAL}\n${REMEDIATION_EXPRESS}`;
}

function result(
  status: Status,
  confidence: Confidence,
  evidence: Evidence[],
  remediation: string,
): RuleResult {
  return { status, confidence, evidence: evidence.sort(compareEvidence), remediation };
}

export function evaluateSessionCookies(raw: unknown): RuleResult {
  const parsed = sessionCookiesInputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "not_assessed",
      confidence: "low",
      evidence: [{ source: "input", detail: `input invalid: ${issuePaths(parsed.error)}` }],
      remediation:
        "Provide input matching the SessionCookiesInput schema (see docs/rules/BFE-008.md section 2.1).",
    };
  }
  const input = parsed.data;
  if (!input.app.expressAppFound) {
    return result(
      "not_assessed",
      "low",
      [{ source: "input", detail: "G1: no Express app was resolved" }],
      buildRemediation("not_assessed", true),
    );
  }

  const states = input.cookies
    .map((d) => assess(d, input.deployment))
    .filter((s): s is DState => s !== undefined);
  const ignored = input.cookies.length - states.length;
  const count = (st: Status): DState[] => states.filter((s) => s.status === st);
  const fails = count("fail");
  const warnings = count("warning");
  const unresolved = count("not_assessed");
  const gap = unresolved.length > 0 || !input.coverage.complete;

  const lines = states.flatMap(stateEvidence).sort(compareEvidence);
  const evidence = lines.slice(0, MAX_ITEMIZED);
  if (lines.length > MAX_ITEMIZED) {
    evidence.push({
      source: "input",
      detail: `and ${lines.length - MAX_ITEMIZED} more evidence lines`,
    });
  }
  const dep = input.deployment;
  evidence.push({
    source: "declared",
    detail: `deployment: https=${dep.https}, tlsTermination=${dep.tlsTermination}, trustProxy=${dep.trustProxy}; session cookies assessed: ${states.length}, ignored non-session cookies: ${ignored}`,
  });
  if (gap && (fails.length > 0 || warnings.length > 0)) {
    evidence.push({
      source: "input",
      detail: `result is incomplete: ${unresolved.length} unresolved declarations, coverage complete=${input.coverage.complete}`,
    });
  }

  let status: Status;
  let confidence: Confidence;
  if (fails.length > 0) {
    status = "fail";
    confidence = minConf(fails.map((s) => s.confidence));
  } else if (warnings.length > 0) {
    status = "warning";
    confidence = minConf(warnings.map((s) => s.confidence));
  } else if (gap) {
    status = "not_assessed";
    confidence = "low";
    evidence.push({
      source: "input",
      detail: `${unresolved.length} declarations could not be assessed, or scan coverage is incomplete; not seen is not absent`,
    });
  } else if (states.length > 0) {
    status = "pass";
    confidence = minConf(states.map((s) => s.confidence));
  } else {
    status = "pass";
    confidence = "low";
    evidence.push({
      source: "input",
      detail: "no session cookie declaration observed; nothing to check in the analyzed code",
    });
  }
  return result(status, confidence, evidence, buildRemediation(status, false));
}

export const bfe008: Rule<unknown> = {
  id: "BFE-008",
  version: "3.1.0",
  title: "Insecure session-cookie properties",
  description:
    "Checks declared session-cookie options (Secure, HttpOnly, SameSite, lifetime, name, secret source) for express-session, cookie-session and res.cookie. A pass means the declared properties passed in the supplied evidence, not that sessions are secure.",
  defaultSeverity: "high",
  references: [
    "https://github.com/expressjs/session#cookie",
    "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie",
    "https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
  ],
  evaluate: (ctx) => evaluateSessionCookies(ctx.input),
};
