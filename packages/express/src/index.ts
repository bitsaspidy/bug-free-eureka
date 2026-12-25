export const version = "0.1.0-beta.5";
// Explicit list on purpose: everything named here is public API under SemVer.
export type {
  BfeLogEvent,
  BfeLogger,
  BfeMiddleware,
  BfeNext,
  BfeRequest,
  BfeResponse,
} from "./types.js";
export {
  createMemoryStore,
  createRedisStore,
  type MemoryStore,
  type MemoryStoreOptions,
  type RateLimitHit,
  type RateLimitStore,
  type RedisEval,
  type RedisStoreOptions,
} from "./stores.js";
export {
  createRateLimiter,
  ipKey,
  type RateLimitOptions,
  type StoreErrorMode,
} from "./rate-limit.js";
export {
  createAuditLogger,
  type AuditEvent,
  type AuditLoggerMiddleware,
  type AuditLoggerOptions,
  type AuditLoggerStats,
  type AuditSink,
} from "./audit-log.js";
export {
  AuditLoggerOptionsError,
  RateLimitOptionsError,
  RedisStoreReplyError,
  StoreTimeoutError,
} from "./errors.js";
