// The run-time exports and error codes of the package: public API under SemVer.
import { BfeError } from "@bug-free-eureka/core";
import { describe, expect, it } from "vitest";
import * as adapter from "../src/index.js";

describe("public API", () => {
  it("exports exactly these names", () => {
    expect(Object.keys(adapter).sort()).toEqual([
      "AuditLoggerOptionsError",
      "RateLimitOptionsError",
      "RedisStoreReplyError",
      "StoreTimeoutError",
      "createAuditLogger",
      "createMemoryStore",
      "createRateLimiter",
      "createRedisStore",
      "ipKey",
      "version",
    ]);
  });

  it.each([
    [new adapter.AuditLoggerOptionsError("x"), "AuditLoggerOptionsError", "E_AUDIT_OPTIONS"],
    [new adapter.RateLimitOptionsError("x"), "RateLimitOptionsError", "E_RATE_LIMIT_OPTIONS"],
    [new adapter.RedisStoreReplyError(), "RedisStoreReplyError", "E_REDIS_REPLY"],
    [new adapter.StoreTimeoutError(5), "StoreTimeoutError", "E_STORE_TIMEOUT"],
  ])("%s is a BfeError with a stable name and code", (error, name, code) => {
    expect(error).toBeInstanceOf(BfeError);
    expect(error).toMatchObject({ name, code });
  });
});
