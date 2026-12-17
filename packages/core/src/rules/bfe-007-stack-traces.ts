import { issuePaths } from "../engine/schemas.js";
import { compare } from "../engine/sort.js";
import { safeLocation as sharedSafeLocation } from "./shared/safe-location.js";
import type { Confidence, Evidence, Rule, RuleResult } from "../types/index.js";
import {
  stackTracesInputSchema,
  type ErrorHandlerDeclaration,
  type StackTracesInput,
} from "./bfe-007-input.js";

// Evidence contains only fixed enums, fixed verdict phrases and a location accepted by
// safeLocation (shared/safe-location.ts). Error text, route paths and source never reach the output.

const UNKNOWN_LOCATION = "unknown-location";
const MAX_ITEMIZED = 20;

const LEVELS: readonly Confidence[] = ["low", "medium", "high"];
function minConf(list: readonly Confidence[]): Confidence {
  let out: Confidence = "high";
  for (const c of list) if (LEVELS.indexOf(c) < LEVELS.indexOf(out)) out = c;
  return out;
}

type Status = "pass" | "fail" | "not_assessed";

interface Judgement {
  status: Status;
  confidence: Confidence;
  reason: string;
}

interface Item extends Judgement {
  label: string;
  location: string;
}

const judge = (status: Status, confidence: Confidence, reason: string): Judgement => ({
  status,
  confidence,
  reason,
});

function safeLocation(location: string): string {
  return sharedSafeLocation(location) ?? UNKNOWN_LOCATION;
}

// ---------------------------------------------------------------- per-declaration (spec 3.1)

type FieldValue = "sent" | "not_sent" | "non-literal";

/**
 * Resolves `sent-outside-production` against the declared environment: sent unless NODE_ENV is
 * exactly "production"; unknown environments become `non-literal` (cannot be verified).
 * Returns the field values plus the confidence cap of the resolution.
 */
function resolveEnvFields(
  r: NonNullable<ErrorHandlerDeclaration["response"]>,
  env: StackTracesInput["environment"],
): { fields: Record<"stack" | "message" | "errorObject", FieldValue>; cap: Confidence } {
  let value: FieldValue;
  let cap: Confidence = "high";
  if (env.production === "not_declared") value = "non-literal";
  else if (env.nodeEnv === "production") value = "not_sent";
  else if (env.nodeEnv === "other") value = "sent";
  else if (env.nodeEnv === "unset") {
    value = "sent";
    cap = "medium";
  } else value = "non-literal";
  const fix = (v: typeof r.stack): FieldValue => (v === "sent-outside-production" ? value : v);
  const fields = { stack: fix(r.stack), message: fix(r.message), errorObject: fix(r.errorObject) };
  const used = [r.stack, r.message, r.errorObject].includes("sent-outside-production");
  return { fields, cap: used ? cap : "high" };
}

function judgeCustom(d: ErrorHandlerDeclaration, env: StackTracesInput["environment"]): Judgement {
  const resp = d.response;
  /* c8 ignore next -- the schema guarantees `response` for custom handlers */
  if (resp === undefined) return judge("not_assessed", "low", "handler response details missing");
  const { fields, cap } = resolveEnvFields(resp, env);
  const j = judgeFields({ ...fields, errorClass: resp.errorClass });
  return { ...j, confidence: minConf([j.confidence, cap]) };
}

function judgeFields(r: {
  stack: FieldValue;
  message: FieldValue;
  errorObject: FieldValue;
  errorClass: "unexpected" | "client-errors-only" | "unknown";
}): Judgement {
  const leaks: string[] = [];
  let confidence: Confidence = "high";
  if (r.stack === "sent") leaks.push("err.stack");
  if (r.errorObject === "sent") {
    leaks.push("the whole error object");
    confidence = "medium";
  }
  if (leaks.length > 0) {
    return judge("fail", confidence, `handler sends ${leaks.join(" and ")} to the client`);
  }
  const unclear = r.stack === "non-literal" || r.errorObject === "non-literal";
  if (r.message === "sent") {
    if (r.errorClass === "unexpected") {
      return unclear
        ? judge("fail", "low", "handler sends err.message of unexpected errors; stack unverified")
        : judge("fail", "medium", "handler sends err.message of unexpected errors to the client");
    }
    if (r.errorClass === "unknown") {
      return judge("not_assessed", "low", "handler sends err.message; error class unknown");
    }
  }
  if (unclear || r.message === "non-literal") {
    return judge("not_assessed", "low", "response content is not a literal; it cannot be verified");
  }
  return judge(
    "pass",
    "medium",
    r.message === "sent"
      ? "handler sends err.message of client errors only; no stack or error object"
      : "handler sends no stack, message or error object",
  );
}

function judgeDeclaration(
  d: ErrorHandlerDeclaration,
  env: StackTracesInput["environment"],
): Judgement {
  if (d.scope === "conditional" || d.scope === "unresolved") {
    return judge(
      "not_assessed",
      "low",
      "declared inside a condition or an unresolved module; production behavior unknown",
    );
  }
  if (d.kind === "errorhandler-package") {
    return judge("fail", "high", "errorhandler package mounted without a condition");
  }
  return judgeCustom(d, env);
}

// ---------------------------------------------------------------- default handler (spec 3.2)

function judgeDefault(input: StackTracesInput): Item | undefined {
  const { defaultErrorHandler } = input.app;
  const label = "default Express error handler";
  const item = (j: Judgement): Item => ({ ...j, label, location: UNKNOWN_LOCATION });
  if (defaultErrorHandler === "replaced") {
    // "replaced" is a claim that a global catch-all handler exists; without one declared, unknown is not pass.
    const hasGlobal = input.declarations.some(
      (d) => d.kind === "custom-handler" && d.scope === "global",
    );
    if (hasGlobal) return undefined;
    return item(
      judge(
        "not_assessed",
        "low",
        "default handler reported as replaced but no global custom handler is declared",
      ),
    );
  }
  if (defaultErrorHandler === "unknown") {
    return item(judge("not_assessed", "low", "cannot tell which handler answers unhandled errors"));
  }
  const { production, nodeEnv } = input.environment;
  if (production === "not_declared") {
    return item(
      judge("not_assessed", "low", "no production environment declared; NODE_ENV is unknown"),
    );
  }
  switch (nodeEnv) {
    case "production":
      return item(judge("pass", "high", "NODE_ENV=production hides stacks in the default handler"));
    case "other":
      return item(
        judge("fail", "high", "default handler sends stacks: NODE_ENV is not production"),
      );
    case "unset":
      return item(
        judge(
          "fail",
          "medium",
          "default handler sends stacks: NODE_ENV is unset in the environment",
        ),
      );
    case "non-literal":
      return item(judge("not_assessed", "low", "NODE_ENV is not a literal; it cannot be verified"));
    case "unknown":
      return item(judge("not_assessed", "low", "NODE_ENV is not declared"));
  }
}

// ---------------------------------------------------------------- text and aggregation

const STATUS_ORDER: Readonly<Record<Status, number>> = { fail: 0, not_assessed: 1, pass: 2 };

function itemEvidence(s: Item): Evidence {
  return {
    source: "source",
    detail: `${s.label}: ${s.status} (${s.confidence}) - ${s.reason}`,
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
    return "No change needed for the checked declarations: no handler was observed sending stacks, and the default handler runs with NODE_ENV=production. This is not a guarantee about the application. Re-run the audit after changing error handlers or deployment environment.";
  }
  return [
    "Send clients a generic body for unexpected errors (for example a fixed message and a request id) and log the error, including its stack, server-side with redaction. Return err.message only for errors you raised on purpose for the client (4xx).",
    "Set NODE_ENV=production in the production process environment: Express's default handler hides stacks only then. Mount the errorhandler package in development only, behind an explicit environment check.",
    'Express: app.use((err, req, res, next) => { if (res.headersSent) return next(err); log(err); res.status(500).json({ error: "Internal Server Error" }); }); register it last.',
  ].join("\n");
}

export function evaluateStackTraces(raw: unknown): RuleResult {
  const parsed = stackTracesInputSchema.safeParse(raw);
  if (!parsed.success) {
    return notAssessed(
      [{ source: "input", detail: `input invalid: ${issuePaths(parsed.error)}` }],
      "Provide input matching the StackTracesInput schema (see docs/rules/BFE-007.md section 2.1).",
    );
  }
  const input = parsed.data;

  const missing: string[] = [];
  if (!input.app.expressAppFound) missing.push("no Express app was resolved");
  const resolved = input.declarations.filter(
    (d) => d.scope === "global" || d.scope === "route",
  ).length;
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
      "Point the audit at an Express project, resolve the scan limits and unresolved middleware, or declare the deployment environment. Non-Express frameworks are not assessed by this rule.",
    );
  }

  const items: Item[] = input.declarations.map((d) => ({
    ...judgeDeclaration(d, input.environment),
    label: d.kind,
    location: safeLocation(d.location),
  }));
  const fallback = judgeDefault(input);
  if (fallback !== undefined) items.push(fallback);
  items.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      compare(a.location, b.location) ||
      compare(itemEvidence(a).detail, itemEvidence(b).detail),
  );

  const of = (st: Status): Item[] => items.filter((s) => s.status === st);
  const fails = of("fail");
  const unresolved = of("not_assessed");
  const passes = of("pass");
  const gap =
    unresolved.length > 0 || !input.coverage.complete || input.coverage.unresolvedMiddleware;

  const evidence: Evidence[] = items.slice(0, MAX_ITEMIZED).map(itemEvidence);
  if (items.length > MAX_ITEMIZED) {
    evidence.push({
      source: "input",
      detail: `and ${items.length - MAX_ITEMIZED} more items`,
    });
  }
  const { app, environment } = input;
  evidence.push({
    source: "input",
    detail: `context: express.major=${app.expressMajor}, declarations=${input.declarations.length}, app.defaultErrorHandler=${app.defaultErrorHandler}, environment.production=${environment.production}, environment.nodeEnv=${environment.nodeEnv}, limits.hit=${input.coverage.limitsHit.length}`,
  });

  let status: Status;
  let confidence: Confidence;
  if (fails.length > 0) {
    status = "fail";
    confidence = minConf(fails.map((s) => s.confidence));
    if (gap) {
      evidence.push({
        source: "input",
        detail: `result is incomplete: ${unresolved.length} unresolved items, coverage complete=${input.coverage.complete}, unresolved middleware=${input.coverage.unresolvedMiddleware}`,
      });
    }
  } else if (gap) {
    status = "not_assessed";
    confidence = "low";
    evidence.push({
      source: "input",
      detail: `${unresolved.length} items could not be assessed, or scan coverage is incomplete; not seen is not absent`,
    });
  } else {
    // Every path yields at least one item (a declaration or the default handler), so passes is non-empty.
    status = "pass";
    confidence = minConf(passes.map((s) => s.confidence));
    evidence.push({
      source: "input",
      detail: "no stack-sending error handling was observed in the supplied evidence",
    });
  }

  return {
    status,
    confidence,
    evidence: evidence.sort(compareEvidence),
    remediation: buildRemediation(status),
  };
}

export const bfe007: Rule<unknown> = {
  id: "BFE-007",
  version: "2.0.0",
  title: "Stack traces in production error handling",
  description:
    "Checks the supplied evidence for error handlers that send stacks, messages or error objects to clients, and for production environments where Express's default handler would expose stacks. A pass does not mean the application is secure.",
  defaultSeverity: "medium",
  references: [
    "https://expressjs.com/en/guide/error-handling.html",
    "https://expressjs.com/en/advanced/best-practice-security.html",
    "https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html",
    "https://cwe.mitre.org/data/definitions/209.html",
  ],
  evaluate: (ctx) => evaluateStackTraces(ctx.input),
};
