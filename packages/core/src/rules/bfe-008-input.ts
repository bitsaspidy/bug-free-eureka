import { z } from "zod";
import { COVERAGE_CONTRADICTION, coverageIsConsistent } from "./shared/coverage.js";
import { evidenceSchemaVersion } from "./shared/schema-version.js";

/** Input caps: oversized input is rejected, never truncated (docs/rules/BFE-008.md section 2.1). */
const MAX_DECLARATIONS = 50;
const MAX_LOCATION = 500;
const MAX_LIMITS = 200;

const tri = z.enum(["yes", "no", "unknown"]);

/** An option observed in source: omitted, a literal, or not a literal (variable, env, call, spread). */
const option = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("default") }),
    z.strictObject({ state: z.literal("literal"), value }),
    z.strictObject({ state: z.literal("non-literal") }),
  ]);

/** A presence-only option: the value is never carried (a domain or path may be sensitive). */
const presence = z.strictObject({ state: z.enum(["default", "literal", "non-literal"]) });

/** A cookie lifetime in ms (maxAge, or time until a literal expires date). */
const lifetime = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("default") }),
  z.strictObject({
    state: z.literal("literal"),
    ms: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  }),
  z.strictObject({ state: z.literal("unbounded") }), // Infinity, or beyond the safe integer range
  z.strictObject({ state: z.literal("non-literal") }),
]);

export const sessionCookieDeclarationSchema = z
  .strictObject({
    kind: z.enum(["express-session", "cookie-session", "res-cookie"]),
    scope: z.enum(["global", "route", "conditional", "unresolved"]),
    location: z.string().max(MAX_LOCATION),
    purpose: z.enum(["session", "other", "unknown"]).exactOptional(),
    cookieOptions: z.enum(["literal", "absent", "non-literal"]),
    secure: option(z.union([z.boolean(), z.literal("auto")])),
    httpOnly: option(z.boolean()),
    sameSite: option(z.enum(["lax", "strict", "none", "off"])),
    maxAge: lifetime,
    expires: lifetime, // absolute date; ms is the time from scan to expiry, far future is unbounded
    domain: presence, // Domain widens the cookie to subdomains
    path: presence,
    proxy: option(z.boolean()), // express-session only: overrides trust proxy for secure "auto"
    name: z.strictObject({ state: z.enum(["default", "custom", "non-literal"]) }),
    secret: z.strictObject({
      state: z.enum([
        "environment",
        "literal",
        "literal-fallback",
        "absent",
        "non-literal",
        "not-applicable",
      ]),
    }),
  })
  .refine(
    (d) => d.kind === "express-session" || d.proxy.state === "default",
    "proxy applies to express-session only",
  )
  .refine(
    (d) =>
      d.cookieOptions !== "absent" ||
      [d.secure, d.httpOnly, d.sameSite, d.maxAge, d.expires, d.domain, d.path].every(
        (o) => o.state === "default",
      ),
    "cookieOptions absent cannot carry option values",
  )
  .refine(
    (d) => d.kind === "res-cookie" || d.purpose === undefined || d.purpose === "session",
    "purpose other than session applies to res-cookie only",
  )
  .refine((d) => d.kind !== "res-cookie" || d.purpose !== undefined, "res-cookie requires purpose");

/** Zod schema for the BFE-008 input contract (docs/rules/BFE-008.md section 2.1). */
export const sessionCookiesInputSchema = z.strictObject({
  schemaVersion: evidenceSchemaVersion,
  app: z.strictObject({ expressAppFound: z.boolean() }),
  deployment: z.strictObject({
    https: tri,
    tlsTermination: z.enum(["app", "proxy", "unknown"]),
    trustProxy: z.enum(["off", "on", "unknown"]),
  }),
  cookies: z.array(sessionCookieDeclarationSchema).max(MAX_DECLARATIONS),
  coverage: z
    .strictObject({
      complete: z.boolean(),
      limitsHit: z.array(z.string().max(MAX_LOCATION)).max(MAX_LIMITS),
    })
    .refine(coverageIsConsistent, COVERAGE_CONTRADICTION),
});

export type { SessionCookieDeclaration, SessionCookiesInput } from "../types/rule-inputs.js";
