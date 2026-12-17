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
export {
  corsInputSchema,
  type CorsConfig,
  type CorsInput,
  type CorsOrigin,
} from "./bfe-002-input.js";
export { bfe003, evaluateRequestSize } from "./bfe-003-request-size.js";
export { requestSizeInputSchema, type RequestSizeInput } from "./bfe-003-input.js";
export { bfe004, evaluateLoginRateLimit } from "./bfe-004-login-rate-limit.js";
export {
  loginRateLimitInputSchema,
  type AuthRoute,
  type LimiterDeclaration,
  type LoginRateLimitInput,
} from "./bfe-004-input.js";
export { bfe005, evaluateSensitiveLogging } from "./bfe-005-sensitive-logging.js";
export {
  sensitiveLoggingInputSchema,
  type LoggerDeclaration,
  type RedactionConfig,
  type SensitiveLoggingInput,
} from "./bfe-005-input.js";
export { bfe006, evaluateTrustedProxy } from "./bfe-006-trusted-proxy.js";
export { trustedProxyInputSchema, type TrustedProxyInput } from "./bfe-006-input.js";
export { bfe007, evaluateStackTraces } from "./bfe-007-stack-traces.js";
export {
  stackTracesInputSchema,
  type ErrorHandlerDeclaration,
  type StackTracesInput,
} from "./bfe-007-input.js";
export { bfe008, evaluateSessionCookies } from "./bfe-008-session-cookies.js";
export {
  sessionCookiesInputSchema,
  type SessionCookieDeclaration,
  type SessionCookiesInput,
} from "./bfe-008-input.js";
export {
  securityHeadersInputSchema,
  type HeaderObservation,
  type HelmetMount,
  type SecurityHeadersInput,
} from "./bfe-001-input.js";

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
