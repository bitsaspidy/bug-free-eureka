import { z } from "zod";

const MAX_DECLARATIONS = 200;
const MAX_LIMITS = 200;
const MAX_LOCATION = 500;

/**
 * What a handler writes for one field. `sent-outside-production` means it is sent only when
 * NODE_ENV is not exactly "production" (for example `if (process.env.NODE_ENV !== "production")`).
 */
const sent = z.enum(["sent", "not_sent", "non-literal", "sent-outside-production"]);

/** One error-handling declaration found in the analyzed code. Enums only: no source text. */
export const errorHandlerDeclarationSchema = z
  .strictObject({
    kind: z.enum(["custom-handler", "errorhandler-package"]),
    scope: z.enum(["global", "route", "conditional", "unresolved"]),
    location: z.string().max(MAX_LOCATION),
    /** What a custom handler writes to the client. Required for `custom-handler`. */
    response: z
      .strictObject({
        stack: sent,
        message: sent,
        errorObject: sent,
        /** Which errors the sent fields reach: all, or only client errors (4xx / `err.expose`). */
        errorClass: z.enum(["unexpected", "client-errors-only", "unknown"]),
      })
      .exactOptional(),
  })
  .refine((d) => d.kind !== "custom-handler" || d.response !== undefined, {
    message: "response is required",
    path: ["response"],
  });

/** Zod schema for the BFE-007 input contract (docs/rules/BFE-007.md section 2.1). */
export const stackTracesInputSchema = z.strictObject({
  app: z.strictObject({
    expressAppFound: z.boolean(),
    expressMajor: z.union([z.literal(4), z.literal(5), z.literal("unknown")]),
    /**
     * Who answers errors no custom handler took: Express's default handler (`active`),
     * or a global catch-all custom handler that never delegates (`replaced`).
     */
    defaultErrorHandler: z.enum(["active", "replaced", "unknown"]),
  }),
  coverage: z
    .strictObject({
      complete: z.boolean(),
      limitsHit: z.array(z.string().max(MAX_LOCATION)).max(MAX_LIMITS),
      unresolvedMiddleware: z.boolean(),
    })
    // A scan that hit limits is by definition not complete.
    .refine((c) => !(c.complete && c.limitsHit.length > 0), {
      message: "complete cannot be true when limitsHit is not empty",
      path: ["complete"],
    }),
  environment: z.strictObject({
    /** Whether the input describes the production deployment at all. */
    production: z.enum(["declared", "not_declared"]),
    /** NODE_ENV in that environment. `production` is the exact, case-sensitive value "production"; "Production" or "prod" is `other`. `unset` requires a complete env listing. */
    nodeEnv: z.enum(["production", "other", "unset", "non-literal", "unknown"]),
  }),
  declarations: z.array(errorHandlerDeclarationSchema).max(MAX_DECLARATIONS),
});

export type StackTracesInput = z.infer<typeof stackTracesInputSchema>;
export type ErrorHandlerDeclaration = z.infer<typeof errorHandlerDeclarationSchema>;
