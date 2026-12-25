import { z } from "zod";
import { COVERAGE_CONTRADICTION, coverageIsConsistent } from "./shared/coverage.js";
import { evidenceSchemaVersion } from "./shared/schema-version.js";

/** Input caps: oversized input is rejected, never truncated (docs/rules/BFE-002.md section 2.1). */
const MAX_CONFIGS = 32;
const MAX_ENTRIES = 64;
const MAX_ENTRY_LENGTH = 200;
const MAX_LOCATION = 500;
const MAX_LIMITS = 200;

const tri = z.enum(["yes", "no", "unknown"]);
const entryList = z.array(z.string().max(MAX_ENTRY_LENGTH)).max(MAX_ENTRIES);

/** How a CORS declaration decides which request origins are allowed. */
export const corsOriginSchema = z.discriminatedUnion("kind", [
  // origin "*" (also the `cors` package default when `origin` is omitted)
  z.strictObject({ kind: z.literal("any") }),
  // origin true: the request Origin is echoed back
  z.strictObject({ kind: z.literal("reflect") }),
  // origin as a callback; alwaysAllows only when the body is statically a constant allow
  z.strictObject({ kind: z.literal("function"), alwaysAllows: z.boolean() }),
  // origin as a string, an array of strings and RegExp sources
  z.strictObject({ kind: z.literal("allowlist"), entries: entryList, patterns: entryList }),
]);

export const corsConfigSchema = z.strictObject({
  scope: z.enum(["global", "route"]),
  /** Does this declaration cover endpoints declared sensitive (auth, accounts, payments, admin, personal data)? */
  sensitive: tri,
  origin: corsOriginSchema,
  /** `credentials: true`. */
  credentials: tri,
  location: z.string().max(MAX_LOCATION).exactOptional(),
});

/** Zod schema for the BFE-002 input contract (docs/rules/BFE-002.md section 2.1). */
export const corsInputSchema = z.strictObject({
  schemaVersion: evidenceSchemaVersion,
  app: z.strictObject({ expressAppFound: z.boolean() }),
  cors: z
    .strictObject({
      state: z.enum(["not_set", "set", "unresolved", "conditional"]),
      configs: z.array(corsConfigSchema).max(MAX_CONFIGS),
    })
    .refine((c) => (c.state === "set") === c.configs.length > 0, "configs must match state"),
  edge: z.strictObject({
    /** Does a proxy, CDN or gateway add or override Access-Control-* headers? */
    addsCorsHeaders: tri,
  }),
  coverage: z
    .strictObject({
      complete: z.boolean(),
      limitsHit: z.array(z.string().max(MAX_LOCATION)).max(MAX_LIMITS),
    })
    .refine(coverageIsConsistent, COVERAGE_CONTRADICTION),
});

export type { CorsConfig, CorsInput, CorsOrigin } from "../types/rule-inputs.js";
