import type { Rule } from "../types/index.js";
import { bfe001 } from "./bfe-001-security-headers.js";
import { bfe002 } from "./bfe-002-cors.js";
import { bfe003 } from "./bfe-003-request-size.js";
import { bfe004 } from "./bfe-004-login-rate-limit.js";
import { bfe005 } from "./bfe-005-sensitive-logging.js";
import { bfe006 } from "./bfe-006-trusted-proxy.js";
import { bfe007 } from "./bfe-007-stack-traces.js";
import { bfe008 } from "./bfe-008-session-cookies.js";

export { bfe001, evaluateSecurityHeaders } from "./bfe-001-security-headers.js";
export { bfe002, evaluateCors } from "./bfe-002-cors.js";
export { bfe003, evaluateRequestSize } from "./bfe-003-request-size.js";
export { bfe004, evaluateLoginRateLimit } from "./bfe-004-login-rate-limit.js";
export { bfe005, evaluateSensitiveLogging } from "./bfe-005-sensitive-logging.js";
export { bfe006, evaluateTrustedProxy } from "./bfe-006-trusted-proxy.js";
export { bfe007, evaluateStackTraces } from "./bfe-007-stack-traces.js";
export { bfe008, evaluateSessionCookies } from "./bfe-008-session-cookies.js";
export { validateRuleInput, type RuleInputValidation } from "./validate.js";

/** Built-in rules, sorted by id. Each rule validates its own input. */
export const builtinRules: readonly Rule<unknown>[] = [
  bfe001,
  bfe002,
  bfe003,
  bfe004,
  bfe005,
  bfe006,
  bfe007,
  bfe008,
];
