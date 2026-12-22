# @bug-free-eureka/express

## 0.1.0-beta.5

### Patch Changes

- Updated dependencies [a32cc28]
  - @bug-free-eureka/core@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- Updated dependencies [003744a]
  - @bug-free-eureka/core@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- Updated dependencies [14df85f]
  - @bug-free-eureka/core@0.1.0-beta.3

## 0.1.0-beta.2

### Patch Changes

- Updated dependencies [f9e216e]
- Updated dependencies [f1c8267]
- Updated dependencies [4a299bd]
- Updated dependencies [f7f3844]
  - @bug-free-eureka/core@0.1.0-beta.2

## 0.1.0-beta.1

### Patch Changes

- 9ee2ea1: Package READMEs: describe the beta and how to install it (the core README on npm still said "placeholder").
- Updated dependencies [9ee2ea1]
  - @bug-free-eureka/core@0.1.0-beta.1

## 0.1.0-beta.0

### Minor Changes

- 52ec3c9: Add the Express 4/5 adapter: `createRateLimiter` (sliding-window counter keyed on `req.ip` with IPv6 /64 grouping, hashed keys, `fail-open`/`fail-closed` store-outage modes with a per-call timeout), `createMemoryStore` (bounded) and `createRedisStore` (client-agnostic, atomic Lua script, no Redis dependency), and `createAuditLogger` (redacts through core's `redact`/`redactHeaders`; headers, query and body are opt-in). Express is a peer dependency (`^4.21.0 || ^5.0.0`).

### Patch Changes

- Updated dependencies [c30adb5]
- Updated dependencies [5da821b]
- Updated dependencies [4f74a52]
- Updated dependencies [4f74a52]
- Updated dependencies [23a0795]
- Updated dependencies [5c51ab1]
  - @bug-free-eureka/core@0.1.0-beta.0
