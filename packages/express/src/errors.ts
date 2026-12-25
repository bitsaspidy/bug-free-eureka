import { BfeError } from "@bug-free-eureka/core";

/**
 * Errors of the Express adapter. All extend core's `BfeError`. Detect them by `code`, not
 * `instanceof`, because an app can load the ESM and the CJS build side by side.
 */

/** Thrown by `createRateLimiter` and `createRedisStore` when their options are invalid. */
export class RateLimitOptionsError extends BfeError {
  constructor(detail: string) {
    super("E_RATE_LIMIT_OPTIONS", `Invalid rate limiter options: ${detail}`);
    this.name = "RateLimitOptionsError";
  }
}

/** The store did not answer in time. Handled by the limiter (`onStoreError`). */
export class StoreTimeoutError extends BfeError {
  constructor(ms: number) {
    super("E_STORE_TIMEOUT", `Rate-limit store did not answer within ${ms} ms.`);
    this.name = "StoreTimeoutError";
  }
}

/** The Redis client returned something other than two counts. Handled by the limiter. */
export class RedisStoreReplyError extends BfeError {
  constructor() {
    super(
      "E_REDIS_REPLY",
      "Unexpected reply from the Redis eval function: expected an array of two integers.",
    );
    this.name = "RedisStoreReplyError";
  }
}

/** Thrown by `createAuditLogger` when its options are invalid. */
export class AuditLoggerOptionsError extends BfeError {
  constructor(detail: string) {
    super("E_AUDIT_OPTIONS", `Invalid audit logger options: ${detail}`);
    this.name = "AuditLoggerOptionsError";
  }
}
