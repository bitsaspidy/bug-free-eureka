import { z } from "zod";
import { COVERAGE_CONTRADICTION, coverageIsConsistent } from "./shared/coverage.js";
import { evidenceSchemaVersion } from "./shared/schema-version.js";

const MAX_ROUTES = 200;
const MAX_LIMITERS = 200;
const MAX_LIMITS = 200;
const MAX_LOCATION = 500;

const tri = z.enum(["yes", "no", "unknown"]);

/** Integers from 1 to Number.MAX_SAFE_INTEGER. Zero, negatives, NaN and floats are rejected. */
const posInt = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

/** Opaque collector-assigned id used to link a route to its limiters. Never echoed. */
const refId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** A count or duration as observed. `default` = option omitted (library default applies). */
export const countValueSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("default") }),
  z.strictObject({ state: z.literal("literal"), value: posInt }),
  z.strictObject({ state: z.literal("unbounded") }),
  z.strictObject({ state: z.literal("non-literal") }),
]);

/** Express `trust proxy` summary (see deployment.trustProxy). */
const trustProxySchema = z.enum(["none", "exact-hops", "all", "unknown"]);

const keySchema = z.enum([
  "ip",
  "account",
  "ip-and-account",
  "spoofable-header",
  "default",
  "non-literal",
]);

const policyShape = {
  max: countValueSchema,
  windowMs: countValueSchema,
  key: keySchema,
};

export const authRouteSchema = z.strictObject({
  id: refId,
  kind: z.enum(["login", "token", "password-reset", "otp-verify"]),
  detection: z.enum(["declared", "path-detected"]),
  scope: z.enum(["resolved", "conditional", "unresolved"]),
  location: z.string().max(MAX_LOCATION),
  limiterIds: z.array(refId).max(MAX_LIMITERS),
});

export const limiterSchema = z.strictObject({
  id: refId,
  source: z.enum(["bfe-express", "express-rate-limit", "other"]),
  location: z.string().max(MAX_LOCATION),
  ...policyShape,
  store: z.enum(["memory", "shared", "unknown"]),
  storeFailMode: z.enum(["fail-open", "fail-closed", "unknown"]),
  skipPresent: z.boolean(),
});

/**
 * Thresholds used by judgePolicy. A value must be above the threshold to trigger it.
 * The two per-minute options judge the average rate; warnAttemptsPerWindow judges the burst one
 * window allows, because all of a window's attempts can be used at once.
 */
export const rateLimitOptionsSchema = z
  .strictObject({
    warnAttemptsPerMinute: posInt.default(30),
    failAttemptsPerMinute: posInt.default(60),
    warnAttemptsPerWindow: posInt.default(100),
  })
  .refine((o) => o.warnAttemptsPerMinute <= o.failAttemptsPerMinute, {
    message: "warnAttemptsPerMinute must not exceed failAttemptsPerMinute",
    path: ["failAttemptsPerMinute"],
  });

/** Zod schema for the BFE-004 input contract (docs/rules/BFE-004.md section 2.1). */
export const loginRateLimitInputSchema = z
  .strictObject({
    schemaVersion: evidenceSchemaVersion,
    app: z.strictObject({
      expressAppFound: z.boolean(),
      expressMajor: z.union([z.literal(4), z.literal(5), z.literal("unknown")]),
    }),
    coverage: z
      .strictObject({
        complete: z.boolean(),
        limitsHit: z.array(z.string().max(MAX_LOCATION)).max(MAX_LIMITS),
        unresolvedMiddleware: z.boolean(),
      })
      .refine(coverageIsConsistent, COVERAGE_CONTRADICTION),
    authRoutes: z.array(authRouteSchema).max(MAX_ROUTES),
    limiters: z.array(limiterSchema).max(MAX_LIMITERS),
    deployment: z.strictObject({
      instances: z.enum(["single", "multiple", "unknown"]),
      /**
       * Express `trust proxy` as collected (same vocabulary as BFE-006): "none" = not set or
       * false, "exact-hops" = a hop count or an exact address list, "all" = true or a trust-all
       * list (req.ip then follows a client-controlled X-Forwarded-For), "unknown" = not literal.
       * Omitted = not collected.
       */
      trustProxy: trustProxySchema.exactOptional(),
      gateway: z.strictObject({
        present: tri,
        rateLimitConfig: z.enum(["supplied", "not_supplied"]),
        appReachableDirectly: tri,
        declaredPolicy: z
          .strictObject({
            covers: z.enum(["all", "auth-routes", "partial"]),
            ...policyShape,
          })
          .exactOptional(),
      }),
    }),
    options: rateLimitOptionsSchema.exactOptional(),
  })
  // Duplicate ids would make the result depend on array order (a Map keeps the last one).
  // Reject them; issue paths only, ids are never echoed.
  .superRefine((input, ctx) => {
    for (const key of ["limiters", "authRoutes"] as const) {
      const seen = new Set<string>();
      input[key].forEach((item, index) => {
        if (seen.has(item.id)) {
          ctx.addIssue({ code: "custom", message: "duplicate id", path: [key, index, "id"] });
        }
        seen.add(item.id);
      });
    }
  });

// After parsing, the defaults are filled in. The public types (types/rule-inputs.ts) describe
// what a user writes, where every option is optional.
export type ParsedLoginRateLimitInput = z.infer<typeof loginRateLimitInputSchema>;
export type ParsedLoginRateLimitOptions = z.infer<typeof rateLimitOptionsSchema>;
export type { AuthRoute, CountValue, LimiterDeclaration } from "../types/rule-inputs.js";
