/**
 * Public types of the evidence each built-in rule reads (docs/rules/BFE-XXX.md section 2.1).
 *
 * These are plain TypeScript on purpose. The Zod schemas that check the same shapes at run time
 * (`rules/bfe-xxx-input.ts`) stay internal, so a new Zod major version is not a breaking change
 * for users. `tests/rule-inputs.test.ts` fails to compile when a type and its schema differ:
 * change both together.
 *
 * Used by: the package's public API (`src/types/index.ts`), `rules/validate.ts` and the rules.
 */

type Tri = "yes" | "no" | "unknown";
type Scope = "global" | "route" | "conditional" | "unresolved";
type ExpressMajor = 4 | 5 | "unknown";

/** Fields every evidence file shares. */
interface EvidenceFile {
  /** Format version of the evidence. Omitted means 1. Any other value is not assessed. */
  schemaVersion?: 1;
}

/** What the scan covered. `complete: true` with a non-empty `limitsHit` is invalid. */
interface Coverage {
  complete: boolean;
  limitsHit: string[];
}

interface MiddlewareCoverage extends Coverage {
  unresolvedMiddleware: boolean;
}

// ---- BFE-001 security headers ----

export interface HelmetMount {
  scope: Scope;
  location: string;
  options:
    | "default"
    | "unresolved"
    | Record<string, { state: "default" | "disabled" | "custom"; value?: string }>;
}

export interface HeaderObservation {
  name: string;
  state: "set" | "removed" | "absent";
  value?: string;
  layer: "app" | "proxy" | "sample";
  scope: "global" | "route" | "unknown";
  origin: "source" | "declared" | "parsed-proxy-config" | "sample";
  location?: string;
  route?: string;
}

export interface SecurityHeadersInput extends EvidenceFile {
  app: { kind: "html" | "api" | "mixed" | "unknown"; expressAppFound: boolean };
  transport: { https: "app" | "proxy" | "none" | "unknown" };
  proxy: { present: Tri; headerConfig: "supplied" | "not_supplied" };
  coverage: MiddlewareCoverage;
  settings: { poweredBy: "disabled" | "enabled" | "unknown" };
  helmet: {
    dependency: "present" | "absent" | "unknown";
    version?: string;
    mounts: HelmetMount[];
  };
  headers: HeaderObservation[];
  sample?: {
    capturedAt: "edge" | "origin" | "unknown";
    scheme: "https" | "http" | "unknown";
    route: string;
    isHtml: Tri;
  };
}

// ---- BFE-002 CORS ----

/** How a CORS declaration decides which request origins are allowed. */
export type CorsOrigin =
  | { kind: "any" }
  | { kind: "reflect" }
  | { kind: "function"; alwaysAllows: boolean }
  | { kind: "allowlist"; entries: string[]; patterns: string[] };

export interface CorsConfig {
  scope: "global" | "route";
  /** Does it cover sensitive endpoints (auth, accounts, payments, admin, personal data)? */
  sensitive: Tri;
  origin: CorsOrigin;
  credentials: Tri;
  location?: string;
}

export interface CorsInput extends EvidenceFile {
  app: { expressAppFound: boolean };
  /** `configs` is non-empty exactly when `state` is "set". */
  cors: { state: "not_set" | "set" | "unresolved" | "conditional"; configs: CorsConfig[] };
  /** Does a proxy, CDN or gateway add or override Access-Control-* headers? */
  edge: { addsCorsHeaders: Tri };
  coverage: Coverage;
}

// ---- BFE-003 request size ----

/** A limit as observed. `default` = option omitted (library default applies). */
export type LimitValue =
  | { state: "default" }
  | { state: "literal"; bytes: number }
  | { state: "unbounded" }
  | { state: "non-literal" };

export interface BodyDeclaration {
  kind: "json" | "urlencoded" | "raw" | "text" | "multer" | "custom-reader";
  source: "express" | "body-parser" | "multer" | "other";
  scope: Scope;
  location: string;
  /** Required unless `kind` is "multer" or "custom-reader". */
  limit?: LimitValue;
  parameterLimit?: LimitValue;
  /** Required when `kind` is "multer". */
  multer?: {
    storage: "memory" | "disk" | "unknown";
    limitsObject: "literal" | "absent" | "non-literal";
    files: LimitValue;
    fields: LimitValue;
    fieldSize: LimitValue;
    parts: LimitValue;
  };
  byteCounted?: boolean;
}

/** Thresholds in bytes or counts. Every option has a default (docs/rules/BFE-003.md). */
export interface RequestSizeOptions {
  warnBytes?: number | undefined;
  routeWarnBytes?: number | undefined;
  failBytes?: number | undefined;
  memoryUploadWarnBytes?: number | undefined;
  diskUploadWarnBytes?: number | undefined;
  parameterWarn?: number | undefined;
  fieldsWarn?: number | undefined;
  filesWarn?: number | undefined;
}

export interface RequestSizeInput extends EvidenceFile {
  app: { expressAppFound: boolean; expressMajor: ExpressMajor; legacyBodyParser: boolean };
  coverage: MiddlewareCoverage;
  declarations: BodyDeclaration[];
  proxy: {
    present: Tri;
    bodyLimitConfig: "supplied" | "not_supplied";
    appReachableDirectly: Tri;
    nginx?: {
      clientMaxBodySize: {
        scope: "http" | "server" | "location";
        value:
          { state: "literal"; bytes: number } | { state: "unlimited" } | { state: "non-literal" };
        locationCount: number;
      }[];
      configComplete: boolean;
    };
    declaredLimit?: LimitValue;
  };
  options?: RequestSizeOptions;
}

// ---- BFE-004 login rate limit ----

/** A count or duration as observed. `default` = option omitted (library default applies). */
export type CountValue =
  | { state: "default" }
  | { state: "literal"; value: number }
  | { state: "unbounded" }
  | { state: "non-literal" };

interface RateLimitPolicy {
  max: CountValue;
  windowMs: CountValue;
  key: "ip" | "account" | "ip-and-account" | "spoofable-header" | "default" | "non-literal";
}

interface GatewayPolicy extends RateLimitPolicy {
  covers: "all" | "auth-routes" | "partial";
}

export interface AuthRoute {
  id: string;
  kind: "login" | "token" | "password-reset" | "otp-verify";
  detection: "declared" | "path-detected";
  scope: "resolved" | "conditional" | "unresolved";
  location: string;
  /** Ids of the entries in `limiters` that protect this route. */
  limiterIds: string[];
}

export interface LimiterDeclaration extends RateLimitPolicy {
  id: string;
  source: "bfe-express" | "express-rate-limit" | "other";
  location: string;
  store: "memory" | "shared" | "unknown";
  storeFailMode: "fail-open" | "fail-closed" | "unknown";
  skipPresent: boolean;
}

/** Thresholds, per key. Every option has a default (docs/rules/BFE-004.md). */
export interface LoginRateLimitOptions {
  warnAttemptsPerMinute?: number | undefined;
  failAttemptsPerMinute?: number | undefined;
  warnAttemptsPerWindow?: number | undefined;
}

export interface LoginRateLimitInput extends EvidenceFile {
  app: { expressAppFound: boolean; expressMajor: ExpressMajor };
  coverage: MiddlewareCoverage;
  authRoutes: AuthRoute[];
  limiters: LimiterDeclaration[];
  deployment: {
    instances: "single" | "multiple" | "unknown";
    /** Express `trust proxy` as collected. Omitted = not collected. */
    trustProxy?: "none" | "exact-hops" | "all" | "unknown";
    gateway: {
      present: Tri;
      rateLimitConfig: "supplied" | "not_supplied";
      appReachableDirectly: Tri;
      declaredPolicy?: GatewayPolicy;
    };
  };
  options?: LoginRateLimitOptions;
}

// ---- BFE-005 sensitive logging ----

export type RedactionConfig =
  | { state: "none" }
  /** Literal Pino-style redact paths, e.g. `req.headers.authorization`. */
  | { state: "paths"; paths: string[] }
  /** Redaction exists but its effect cannot be read statically. */
  | { state: "unresolved" };

export interface LoggerDeclaration {
  library:
    | "pino"
    | "pino-http"
    | "winston"
    | "express-winston"
    | "morgan"
    | "bunyan"
    | "console"
    | "other";
  /** `request` = per-request middleware; `call` = an explicit log call site. */
  kind: "request" | "call";
  scope: Scope;
  location: string;
  /** Which parts of the request or response the logger writes. */
  emits: { requestHeaders: Tri; responseHeaders: Tri; requestBody: Tri; query: Tri };
  redaction: RedactionConfig;
}

export interface SensitiveLoggingInput extends EvidenceFile {
  app: { expressAppFound: boolean };
  loggers: LoggerDeclaration[];
  coverage: Coverage;
}

// ---- BFE-006 trusted proxy ----

export type TrustProxyValue =
  | { kind: "boolean"; value: boolean }
  | { kind: "hops"; hops: number }
  | { kind: "list"; entries: string[] }
  | { kind: "function"; alwaysTrue: boolean };

export interface TrustedProxyInput extends EvidenceFile {
  app: { expressAppFound: boolean };
  deployment: {
    topology: "none" | "single-proxy" | "cdn-plus-lb" | "unknown";
    /** Only allowed when a proxy topology is declared. */
    declaredHops?: number;
    proxyAddresses: string[];
    directExposure: Tri;
    forwardedHeaderHandling: "overwrite" | "append" | "unknown";
  };
  /** `value` is present exactly when `state` is "set". */
  trustProxy: {
    state: "not_set" | "set" | "unresolved" | "conditional";
    value?: TrustProxyValue;
    location?: string;
  };
  coverage: Coverage;
}

// ---- BFE-007 stack traces ----

/** `sent-outside-production` = sent only when NODE_ENV is not exactly "production". */
type Sent = "sent" | "not_sent" | "non-literal" | "sent-outside-production";

export interface ErrorHandlerDeclaration {
  kind: "custom-handler" | "errorhandler-package";
  scope: Scope;
  location: string;
  /** What a custom handler writes to the client. Required for "custom-handler". */
  response?: {
    stack: Sent;
    message: Sent;
    errorObject: Sent;
    /** Which errors the sent fields reach. */
    errorClass: "unexpected" | "client-errors-only" | "unknown";
  };
}

export interface StackTracesInput extends EvidenceFile {
  app: {
    expressAppFound: boolean;
    expressMajor: ExpressMajor;
    /** Who answers errors that no custom handler took. */
    defaultErrorHandler: "active" | "replaced" | "unknown";
  };
  coverage: MiddlewareCoverage;
  environment: {
    production: "declared" | "not_declared";
    /** `production` is the exact, case-sensitive value "production"; "prod" is `other`. */
    nodeEnv: "production" | "other" | "unset" | "non-literal" | "unknown";
  };
  declarations: ErrorHandlerDeclaration[];
}

// ---- BFE-008 session cookies ----

/** An option observed in source: omitted, a literal, or not a literal. */
type OptionValue<T> =
  { state: "default" } | { state: "literal"; value: T } | { state: "non-literal" };
/** Presence only: a domain or path may be sensitive, so the value is never carried. */
interface OptionPresence {
  state: "default" | "literal" | "non-literal";
}
/** A cookie lifetime in ms. */
type Lifetime =
  | { state: "default" }
  | { state: "literal"; ms: number }
  | { state: "unbounded" }
  | { state: "non-literal" };

export interface SessionCookieDeclaration {
  kind: "express-session" | "cookie-session" | "res-cookie";
  scope: Scope;
  location: string;
  /** Required for "res-cookie". The other kinds are always session cookies. */
  purpose?: "session" | "other" | "unknown";
  cookieOptions: "literal" | "absent" | "non-literal";
  secure: OptionValue<boolean | "auto">;
  httpOnly: OptionValue<boolean>;
  sameSite: OptionValue<"lax" | "strict" | "none" | "off">;
  maxAge: Lifetime;
  /** Time from the scan to the absolute expiry date. */
  expires: Lifetime;
  domain: OptionPresence;
  path: OptionPresence;
  /** express-session only. */
  proxy: OptionValue<boolean>;
  name: { state: "default" | "custom" | "non-literal" };
  secret: {
    state:
      "environment" | "literal" | "literal-fallback" | "absent" | "non-literal" | "not-applicable";
  };
}

export interface SessionCookiesInput extends EvidenceFile {
  app: { expressAppFound: boolean };
  deployment: {
    https: Tri;
    tlsTermination: "app" | "proxy" | "unknown";
    trustProxy: "off" | "on" | "unknown";
  };
  cookies: SessionCookieDeclaration[];
  coverage: Coverage;
}

// ---- All rules ----

/** Evidence type per built-in rule id. */
export interface RuleInputs {
  "BFE-001": SecurityHeadersInput;
  "BFE-002": CorsInput;
  "BFE-003": RequestSizeInput;
  "BFE-004": LoginRateLimitInput;
  "BFE-005": SensitiveLoggingInput;
  "BFE-006": TrustedProxyInput;
  "BFE-007": StackTracesInput;
  "BFE-008": SessionCookiesInput;
}
