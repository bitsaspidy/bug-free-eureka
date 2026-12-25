import { issuePaths } from "../engine/schemas.js";
import { compare } from "../engine/sort.js";
import { safeLocation as sharedSafeLocation } from "./shared/safe-location.js";
import type { Confidence, Evidence, Rule, RuleResult } from "../types/index.js";
import { corsInputSchema, type CorsConfig, type CorsInput } from "./bfe-002-input.js";

// Evidence is built only from fixed phrases, class names, counts and a validated
// "file:line" location. Origins, patterns and entry text are never echoed (spec 2.3).

const UNKNOWN_LOCATION = "unknown-location";

function safeLocation(location: string | undefined): string | undefined {
  if (location === undefined) return undefined;
  return sharedSafeLocation(location) ?? UNKNOWN_LOCATION;
}

type Status = RuleResult["status"];

interface Verdict {
  status: Status;
  confidence: Confidence;
  rows: string;
  reason: string;
}

const verdict = (
  status: Status,
  confidence: Confidence,
  rows: string,
  reason: string,
): Verdict => ({ status, confidence, rows, reason });

/** Origin classes of spec section 3, widest first. */
type OriginClass = "any" | "reflect" | "null" | "weak-pattern" | "specific" | "unevaluable";

interface Classified {
  cls: OriginClass;
  /** An allowlisted literal that is not https (http, including localhost). */
  plainHttp: boolean;
}

const BAD_ORIGIN_CHARS = "*/?#@ \t\r\n\\";

/** A literal origin is `http(s)://host[:port]` with no path, wildcard or credentials. */
function isLiteralOrigin(entry: string): boolean {
  const rest = entry.startsWith("https://")
    ? entry.slice(8)
    : entry.startsWith("http://")
      ? entry.slice(7)
      : "";
  if (rest === "") return false;
  for (const ch of rest) if (BAD_ORIGIN_CHARS.includes(ch)) return false;
  return true;
}

/**
 * Origin-pattern check (spec 2.2). A pattern is judged by an ALLOWLIST grammar,
 * read with plain string scanning. The pattern text is never compiled or run as
 * a RegExp, so a hostile pattern cannot cost time (no ReDoS) or run code.
 *
 * Accepted ("safe") shape, in this order and nothing else:
 *
 *   ^  scheme  ://  host  [port]  $
 *
 *   scheme  http | https | https?            (literal letters only)
 *   host    one or more of
 *             - literal characters a-z 0-9 -        e.g.  example
 *             - an escaped dot                       e.g.  \.
 *             - a class of those characters + quantifier, ONE label wide,
 *               and it must be followed by an escaped dot   e.g.  [a-z0-9-]+\.
 *             - an optional subdomain group made only of the above and ending
 *               in an escaped dot                    e.g.  (?:[a-z0-9-]+\.)?
 *           The host must end in a fixed run such as example\.com, so a pattern
 *           can never match "any host" or "any .com host".
 *   port    :3000   or   (?::\d+)?   or   (?::[0-9]+)?
 *
 * Three outcomes:
 *   weak         clearly broad or unanchored: a missing ^ or $, an unescaped dot
 *                (matches any character), a top-level "|" (breaks the anchors),
 *                a negated class [^...], or \s \S \W \D. These can match
 *                attacker hosts.
 *   unevaluable  anything else we cannot prove safe (alternation inside a group,
 *                braces, upper case, a path, no scheme). Unknown is not a pass.
 *   safe         matches the grammar above.
 *
 * Limit: the public-suffix list is not consulted, so example\.co\.uk style
 * hosts are taken as written.
 */
type PatternVerdict = "safe" | "weak" | "unevaluable";

/** Defense in depth: the input schema already caps patterns at 200 characters. */
const MAX_PATTERN_LENGTH = 200;
const LABEL_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789-";
const BROAD_ESCAPES = "sSWD";
const QUANTIFIERS = "+*?";

function isDigits(s: string, max: number): boolean {
  if (s.length === 0 || s.length > max) return false;
  for (const ch of s) if (ch < "0" || ch > "9") return false;
  return true;
}

/** True when the final "$" is a real anchor (an even number of backslashes before it). */
function endsWithAnchor(p: string): boolean {
  if (!p.endsWith("$")) return false;
  let slashes = 0;
  for (let i = p.length - 2; i >= 0 && p.charAt(i) === "\\"; i--) slashes++;
  return slashes % 2 === 0;
}

/** Syntax that clearly matches more than one host. Outside classes, "." is "any character". */
function hasBroadSyntax(body: string): boolean {
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body.charAt(i);
    if (c === "\\") {
      if (BROAD_ESCAPES.includes(body.charAt(i + 1))) return true;
      i++;
    } else if (c === "[") {
      let j = i + 1;
      while (j < body.length && body.charAt(j) !== "]") j += body.charAt(j) === "\\" ? 2 : 1;
      const content = body.slice(i + 1, j);
      if (content.startsWith("^")) return true;
      for (let k = 0; k < content.length; k++) {
        if (content.charAt(k) !== "\\") continue;
        if (BROAD_ESCAPES.includes(content.charAt(k + 1))) return true;
        k++;
      }
      i = j;
    } else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ".") return true;
    else if (c === "|" && depth === 0) return true;
  }
  return false;
}

/** A class body of a-z, 0-9 and "-" only (ranges a-z or 0-9; "-" first or last). */
function isSafeClass(content: string): boolean {
  if (content.length === 0) return false;
  for (let i = 0; i < content.length; i++) {
    const c = content.charAt(i);
    if (c === "-") {
      if (i !== 0 && i !== content.length - 1) return false;
    } else if (!LABEL_CHARS.includes(c)) return false;
    else if (content.charAt(i + 1) === "-" && i + 2 < content.length) {
      const end = content.charAt(i + 2);
      const sameKind =
        (c >= "a" && c <= "z" && end >= "a" && end <= "z") ||
        (c >= "0" && c <= "9" && end >= "0" && end <= "9");
      if (!sameKind || end < c) return false;
      i += 2;
    }
  }
  return true;
}

type Tok = { k: "lit" } | { k: "dot" } | { k: "cls" } | { k: "grp"; inner: Tok[] };

/** Splits a host into tokens; undefined means "not in the grammar". Groups do not nest. */
function scanHost(s: string, allowGroup: boolean): Tok[] | undefined {
  const toks: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s.charAt(i);
    if (c === "\\" && s.charAt(i + 1) === ".") {
      toks.push({ k: "dot" });
      i += 2;
    } else if (c === "\\" && s.charAt(i + 1) === "-") {
      toks.push({ k: "lit" });
      i += 2;
    } else if (c !== "\\" && LABEL_CHARS.includes(c)) {
      toks.push({ k: "lit" });
      i++;
    } else if (c === "[") {
      const j = s.indexOf("]", i + 1);
      if (j < 0 || !isSafeClass(s.slice(i + 1, j))) return undefined;
      i = j + 1;
      if (QUANTIFIERS.includes(s.charAt(i)) && i < s.length) i++;
      toks.push({ k: "cls" });
    } else if (c === "(" && allowGroup) {
      const open = s.startsWith("(?:", i) ? 3 : 1;
      const j = s.indexOf(")", i);
      if (j < 0) return undefined;
      const inner = scanHost(s.slice(i + open, j), false);
      if (inner === undefined) return undefined;
      i = j + 1;
      if (QUANTIFIERS.includes(s.charAt(i)) && i < s.length) i++;
      toks.push({ k: "grp", inner });
    } else return undefined;
  }
  return toks;
}

/**
 * A wildcard class or group that is not closed by an escaped dot can glue onto the
 * next label (`[a-z]*example\\.com` matches evilexample.com), so it is broad.
 */
function hasGluedWildcard(toks: readonly Tok[]): boolean {
  return toks.some((t, i) => {
    if (t.k === "cls") return toks[i + 1]?.k !== "dot";
    if (t.k === "grp") return t.inner[t.inner.length - 1]?.k !== "dot" || hasGluedWildcard(t.inner);
    return false;
  });
}

/** Label shape: not empty, no leading dot, no empty label, ends in a literal. */
function validSequence(toks: readonly Tok[]): boolean {
  if (toks.length === 0 || toks[0]?.k === "dot") return false;
  const noEmptyLabel = toks.every((t, i) => {
    if (t.k === "dot") return toks[i + 1]?.k !== "dot";
    return t.k !== "grp" || (t.inner[0]?.k !== "dot" && validSequence2(t.inner));
  });
  return noEmptyLabel && toks[toks.length - 1]?.k === "lit";
}

/** Same as above for the inside of a group, which ends in a dot instead. */
function validSequence2(toks: readonly Tok[]): boolean {
  return toks.every((t, i) => t.k !== "dot" || toks[i + 1]?.k !== "dot");
}

/** The host must end in a fixed literal run; with wildcards present it needs "label.label". */
function hasFixedSuffix(toks: readonly Tok[]): boolean {
  let start = toks.length;
  while (start > 0 && (toks[start - 1]?.k === "lit" || toks[start - 1]?.k === "dot")) start--;
  if (start === 0) return true; // fixed host such as app.example.com or localhost
  // The dot that closes a wildcard label is a boundary, not part of the fixed suffix.
  const run = toks.slice(toks[start]?.k === "dot" ? start + 1 : start);
  const firstDot = run.findIndex((t) => t.k === "dot");
  return firstDot > 0; // at least one literal before a dot: example\.com, not just \.com
}

/** Strips an allowed port form from the end; undefined when a ":" is left over. */
function stripPort(rest: string): string | undefined {
  for (const form of ["(?::\\d+)?", "(?::[0-9]+)?"]) {
    if (rest.endsWith(form)) return rest.slice(0, -form.length);
  }
  const colon = rest.lastIndexOf(":");
  if (colon >= 0) return isDigits(rest.slice(colon + 1), 5) ? rest.slice(0, colon) : undefined;
  return rest;
}

function judgeShape(body: string): PatternVerdict {
  let i = 4;
  if (!body.startsWith("http")) return "unevaluable";
  if (body.startsWith("s?", i)) i += 2;
  else if (body.startsWith("s", i)) i += 1;
  if (!body.startsWith("://", i)) return "unevaluable";
  const host = stripPort(body.slice(i + 3));
  if (host === undefined) return "unevaluable";
  const toks = scanHost(host, true);
  if (toks === undefined) return "unevaluable";
  if (hasGluedWildcard(toks)) return "weak";
  if (!validSequence(toks)) return "unevaluable";
  return hasFixedSuffix(toks) ? "safe" : "weak";
}

/**
 * Judges one origin pattern (a RegExp source string, never a RegExp object).
 * Exported for tests only.
 */
export function classifyOriginPattern(source: string): PatternVerdict {
  const p = source.trim();
  if (p.length > MAX_PATTERN_LENGTH) return "unevaluable";
  if (!p.startsWith("^") || !endsWithAnchor(p)) return "weak";
  const body = p.slice(1, -1);
  if (body === "" || hasBroadSyntax(body)) return "weak";
  return judgeShape(body);
}

function classify(config: CorsConfig): Classified {
  const { origin } = config;
  switch (origin.kind) {
    case "any":
      return { cls: "any", plainHttp: false };
    case "reflect":
      return { cls: "reflect", plainHttp: false };
    case "function":
      return { cls: origin.alwaysAllows ? "reflect" : "unevaluable", plainHttp: false };
    case "allowlist": {
      // Trimmed but NOT lower-cased: the cors package compares origins exactly, so an
      // entry such as "NULL" or "HTTPS://x" never matches a real request. Treating it as
      // a normal entry would be dishonest; it is reported as not evaluable instead.
      const entries = origin.entries.map((e) => e.trim());
      const verdicts = origin.patterns.map(classifyOriginPattern);
      if (entries.includes("*")) return { cls: "any", plainHttp: false };
      if (entries.includes("null")) return { cls: "null", plainHttp: false };
      if (verdicts.includes("weak")) return { cls: "weak-pattern", plainHttp: false };
      if (verdicts.includes("unevaluable") || !entries.every(isLiteralOrigin)) {
        return { cls: "unevaluable", plainHttp: false };
      }
      return { cls: "specific", plainHttp: entries.some((e) => e.startsWith("http://")) };
    }
  }
}

interface ConfigVerdict extends Verdict {
  index: number;
}

/** Rows of spec section 3 for one declaration. */
function decideConfig(config: CorsConfig): Verdict {
  const { cls, plainHttp } = classify(config);
  const { credentials, sensitive } = config;
  if (cls === "unevaluable") {
    return verdict(
      "not_assessed",
      "low",
      "U3",
      "the origin is a function or contains an entry that cannot be evaluated statically",
    );
  }
  if (cls === "specific") {
    return plainHttp && credentials !== "no"
      ? verdict(
          "warning",
          "medium",
          "W2",
          "a non-https origin is allowed with credentials; a network attacker can use it to read credentialed responses",
        )
      : verdict("pass", "medium", "P1", "only specific literal origins are allowed");
  }
  if (credentials === "yes") {
    switch (cls) {
      case "reflect":
        return verdict(
          "fail",
          "high",
          "F1",
          "every request origin is reflected and credentials are allowed, so any website can read credentialed responses",
        );
      case "any":
        return verdict(
          "fail",
          "medium",
          "F2",
          "wildcard origin combined with credentials: browsers reject this pairing, and the usual fix is to reflect the origin, which is worse",
        );
      case "null":
        return verdict(
          "fail",
          "high",
          "F3",
          "the null origin is allowed with credentials; sandboxed iframes and local files send it, so any page can obtain it",
        );
      default:
        return verdict(
          "fail",
          "high",
          "F4",
          "an unanchored or match-all origin pattern is allowed with credentials, so attacker-controlled hosts can match it",
        );
    }
  }
  const broad = cls === "any" || cls === "reflect";
  if (sensitive === "yes") {
    return broad
      ? verdict(
          "fail",
          "medium",
          "F5",
          "a wildcard or reflected origin covers endpoints declared sensitive; any website can read their responses",
        )
      : verdict(
          "fail",
          "medium",
          "F6",
          "the null origin or an unanchored origin pattern covers endpoints declared sensitive",
        );
  }
  if (credentials === "unknown") {
    return verdict(
      "not_assessed",
      "low",
      "U1",
      "whether credentials are allowed was not established, and the origin policy is broad",
    );
  }
  if (sensitive === "unknown") {
    return verdict(
      "not_assessed",
      "low",
      "U2",
      "the endpoints covered are not declared public or sensitive, and the origin policy is broad",
    );
  }
  return broad
    ? verdict(
        "pass",
        "medium",
        "P2",
        "a broad origin policy without credentials on endpoints declared non-sensitive",
      )
    : verdict(
        "warning",
        "medium",
        "W1",
        "the null origin or an unanchored origin pattern is allowed; tighten it even without credentials",
      );
}

const RANK: Readonly<Record<Status, number>> = {
  fail: 0,
  not_assessed: 1,
  warning: 2,
  pass: 3,
};
const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = { high: 0, medium: 1, low: 2 };

/** Worst declaration wins: fail, then not_assessed (unknown is not a pass), warning, pass. */
function worst(verdicts: readonly ConfigVerdict[]): ConfigVerdict {
  const sorted = [...verdicts].sort(
    (a, b) =>
      RANK[a.status] - RANK[b.status] ||
      CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence] ||
      a.index - b.index,
  );
  return sorted[0] as ConfigVerdict;
}

/** Gate rows G1 to G3 (before declarations are looked at). */
function gate(input: CorsInput): Verdict | undefined {
  const { cors, coverage } = input;
  if (!input.app.expressAppFound) {
    return verdict("not_assessed", "low", "G1", "no Express app was resolved");
  }
  if (cors.state === "unresolved" || cors.state === "conditional") {
    return verdict(
      "not_assessed",
      "low",
      "G2",
      cors.state === "unresolved"
        ? "the CORS configuration is not a literal"
        : "the CORS middleware is mounted conditionally",
    );
  }
  if (!coverage.complete) {
    return verdict(
      "not_assessed",
      "low",
      "G3",
      "scan coverage is incomplete; a CORS declaration may be in a file that was not read",
    );
  }
  return undefined;
}

function decide(input: CorsInput): { v: Verdict; verdicts: ConfigVerdict[] } {
  const gated = gate(input);
  if (gated !== undefined) return { v: gated, verdicts: [] };
  const edgeKnown = input.edge.addsCorsHeaders === "no";
  if (input.cors.state === "not_set") {
    return {
      v: edgeKnown
        ? verdict(
            "pass",
            "medium",
            "N1",
            "no CORS middleware was found, so browsers apply the same-origin policy to cross-origin reads",
          )
        : verdict(
            "not_assessed",
            "low",
            "N2",
            "no CORS middleware was found, but a proxy or gateway may add CORS headers",
          ),
      verdicts: [],
    };
  }
  const verdicts: ConfigVerdict[] = input.cors.configs.map((c, index) => ({
    ...decideConfig(c),
    index,
  }));
  const top = worst(verdicts);
  if (top.status === "pass" && !edgeKnown) {
    return {
      v: verdict(
        "not_assessed",
        "low",
        "E1",
        "the app declarations look fine, but a proxy or gateway may add or override CORS headers and none was declared absent",
      ),
      verdicts,
    };
  }
  return { v: top, verdicts };
}

function compareEvidence(a: Evidence, b: Evidence): number {
  return (
    compare(a.source, b.source) ||
    compare(a.location ?? "", b.location ?? "") ||
    compare(a.detail, b.detail)
  );
}

function describeOrigin(config: CorsConfig): string {
  const { origin } = config;
  switch (origin.kind) {
    case "any":
      return "wildcard";
    case "reflect":
      return "reflected";
    case "function":
      return origin.alwaysAllows ? "function (always allows)" : "function";
    case "allowlist":
      return `allowlist (${origin.entries.length} literal entries, ${origin.patterns.length} patterns)`;
  }
}

function buildEvidence(
  input: CorsInput,
  v: Verdict,
  verdicts: readonly ConfigVerdict[],
): Evidence[] {
  const evidence: Evidence[] = [
    {
      source: "source",
      detail: `${v.rows} ${v.status}: ${v.reason}; CORS state: ${input.cors.state.replace("_", " ")}`,
    },
    {
      source: "declared",
      detail: `proxy or gateway adds CORS headers: ${input.edge.addsCorsHeaders}`,
    },
  ];
  input.cors.configs.forEach((config, i) => {
    const row = verdicts[i]?.rows;
    const e: Evidence = {
      source: "source",
      detail: `declaration ${i + 1}${row === undefined ? "" : ` (${row})`}: scope ${config.scope}, origin ${describeOrigin(config)}, credentials ${config.credentials}, sensitive endpoints ${config.sensitive}`,
    };
    const location = safeLocation(config.location);
    if (location !== undefined) e.location = location;
    evidence.push(e);
  });
  if (!input.coverage.complete) {
    const n = new Set(input.coverage.limitsHit).size;
    evidence.push({
      source: "input",
      detail: `scan coverage incomplete (${n} limit${n === 1 ? "" : "s"} hit); not seen is not absent`,
    });
  }
  return evidence.sort(compareEvidence);
}

const REMEDIATION_NEUTRAL = [
  "1. List the exact browser origins that must call this API (scheme, host and port, for example https://app.example.com) and allow only those.",
  "2. Never combine credentials: true with a wildcard, a reflected origin, the null origin or a pattern that is not anchored at both ends. Credentials include cookies and HTTP authentication; Access-Control-Allow-Credentials is the switch.",
  "3. Keep wildcard origins for public, unauthenticated, non-sensitive resources only, and mount them on those routes, not globally.",
  "4. Anchor any RegExp origin (^https://([a-z0-9-]+\\.)?example\\.com$) and escape dots; an unanchored pattern also matches evil-example.com.attacker.net.",
  "5. If a proxy, CDN or gateway adds Access-Control-* headers, declare it and review that configuration too: this rule only reads the app declarations.",
].join("\n");

const REMEDIATION_EXPRESS = [
  "Express (cors package):",
  '  import cors from "cors";',
  '  const allowed = ["https://app.example.com", "https://admin.example.com"];',
  "  app.use(cors({ origin: allowed, credentials: true }));  // fixed list, never origin: true or '*' with credentials",
  "Mount permissive CORS only on public routes: app.get('/public/status', cors(), handler).",
  "Load the allowed origins from a literal list or validate them at startup; do not reflect req.headers.origin yourself.",
].join("\n");

function buildRemediation(status: Status, v: Verdict): string {
  if (status === "pass") {
    return "No change needed: the CORS declarations matched the safe forms in the supplied evidence. This is not a guarantee about the application. Re-run the audit after changing origins, routes or the proxy configuration.";
  }
  if (v.rows === "G1") {
    return "Point the audit at an Express project. Non-Express frameworks (Fastify @fastify/cors, Koa @koa/cors) are not assessed by this rule.";
  }
  if (
    v.rows === "G2" ||
    v.rows === "G3" ||
    v.rows.startsWith("U") ||
    v.rows.startsWith("N2") ||
    v.rows === "E1"
  ) {
    return `${REMEDIATION_NEUTRAL}\nSet CORS options as literals in code that always runs, resolve the scan limits, declare which routes are sensitive and whether credentials are allowed, and declare whether a proxy adds CORS headers so the setting can be validated.\n${REMEDIATION_EXPRESS}`;
  }
  return `${REMEDIATION_NEUTRAL}\n${REMEDIATION_EXPRESS}`;
}

export function evaluateCors(raw: unknown): RuleResult {
  const parsed = corsInputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "not_assessed",
      confidence: "low",
      evidence: [{ source: "input", detail: `input invalid: ${issuePaths(parsed.error)}` }],
      remediation:
        "Provide input matching the CorsInput schema (see docs/rules/BFE-002.md section 2.1).",
    };
  }
  const input = parsed.data;
  const { v, verdicts } = decide(input);
  return {
    status: v.status,
    confidence: v.confidence,
    evidence: buildEvidence(input, v, verdicts),
    remediation: buildRemediation(v.status, v),
  };
}

export const bfe002: Rule<unknown> = {
  id: "BFE-002",
  version: "2.1.0",
  title: "Unsafe CORS on sensitive endpoints",
  description:
    "Checks declared CORS configuration for credentialed wildcard or reflected origins, the null origin, unanchored origin patterns and broad origins on endpoints declared sensitive. A pass means the declarations matched safe forms in the supplied evidence, not that the application is secure.",
  defaultSeverity: "high",
  references: [
    "https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS",
    "https://expressjs.com/en/resources/middleware/cors.html",
    "https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html",
  ],
  evaluate: (ctx) => evaluateCors(ctx.input),
};
