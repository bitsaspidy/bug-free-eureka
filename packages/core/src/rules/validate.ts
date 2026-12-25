import type { z } from "zod";
import { InputInvalidError } from "../engine/errors.js";
import { issuePaths } from "../engine/schemas.js";
import type { RuleInputs } from "../types/index.js";
import { securityHeadersInputSchema } from "./bfe-001-input.js";
import { corsInputSchema } from "./bfe-002-input.js";
import { requestSizeInputSchema } from "./bfe-003-input.js";
import { loginRateLimitInputSchema } from "./bfe-004-input.js";
import { sensitiveLoggingInputSchema } from "./bfe-005-input.js";
import { trustedProxyInputSchema } from "./bfe-006-input.js";
import { stackTracesInputSchema } from "./bfe-007-input.js";
import { sessionCookiesInputSchema } from "./bfe-008-input.js";

/** Result of `validateRuleInput`. `problem` names the invalid fields, never their values. */
export type RuleInputValidation<T> = { ok: true; input: T } | { ok: false; problem: string };

// A Map, not an object, so an id such as "constructor" cannot match an inherited property.
const SCHEMAS: ReadonlyMap<string, z.ZodType> = new Map<keyof RuleInputs, z.ZodType>([
  ["BFE-001", securityHeadersInputSchema],
  ["BFE-002", corsInputSchema],
  ["BFE-003", requestSizeInputSchema],
  ["BFE-004", loginRateLimitInputSchema],
  ["BFE-005", sensitiveLoggingInputSchema],
  ["BFE-006", trustedProxyInputSchema],
  ["BFE-007", stackTracesInputSchema],
  ["BFE-008", sessionCookiesInputSchema],
]);

/**
 * Checks evidence for one built-in rule before running it, for example in a tool that writes
 * evidence files. Rules validate their own input too, so calling this first is optional.
 * On success, options missing from a supplied `options` object have their defaults filled in. When
 * `options` is omitted it stays omitted, and the rule applies the defaults itself.
 *
 * @throws InputInvalidError when `ruleId` is not a built-in rule.
 */
export function validateRuleInput<Id extends keyof RuleInputs>(
  ruleId: Id,
  raw: unknown,
): RuleInputValidation<RuleInputs[Id]> {
  const schema = SCHEMAS.get(ruleId);
  if (schema === undefined) throw new InputInvalidError("ruleId: not a built-in rule");
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, problem: `input invalid: ${issuePaths(parsed.error)}` };
  // tests/rule-inputs.test.ts proves that each schema and its public type match.
  return { ok: true, input: parsed.data as RuleInputs[Id] };
}
