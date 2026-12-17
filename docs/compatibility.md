# Compatibility

This page claims only what the continuous-integration workflow (`.github/workflows/ci.yml`) runs. If a combination is not listed as tested, it is not claimed.

## Tested in CI

Every pull request and every push to `main` runs lint, type-check, tests with coverage and a build on this full matrix:

| Operating system | Node.js 22 | Node.js 24 | Node.js 26 |
| ---------------- | ---------- | ---------- | ---------- |
| Linux (`ubuntu-latest`) | tested | tested | tested |
| Windows (`windows-latest`) | tested | tested | tested |
| macOS (`macos-latest`) | tested | tested | tested |

A separate job packs the three packages and installs the tarballs in a clean project on Linux, Windows and macOS (using Node.js 22) to check tarball contents and both module formats.

## Node.js

`engines` is `>=22 <27` in every package. There is no `os` field. Older Node.js versions are not supported. Versions above 26 are outside the declared range until it is widened.

## Express

The Express adapter's peer range is `^4.21.0 || ^5.0.0`. The test suite runs against Express 5 and Express 4 (`express4`, an alias of Express 4.22.x installed next to Express 5). The core and CLI packages do not use Express.

## Module formats

All three packages ship ESM and CommonJS through explicit `exports` conditions with TypeScript types. The package job runs publint and "Are the types wrong?" and a clean install of the packed tarballs.

## What is not supported or not tested

- Node.js 20 and older, and Node.js 27 or newer.
- Other frameworks (Fastify, Koa, NestJS and so on). Only Express has an adapter. The CLI reads JSON evidence and works with any app, but it does not inspect your code.
- Docker, PM2, Nginx, Kubernetes and serverless setups are described in the [deployment guide](/deployment) but are not tested in CI.
- A live Redis server: CI starts none. The Redis store takes your client's `eval` function and bundles no Redis client.
- Other Linux distributions, Windows versions or macOS versions than the CI runner images, and CPU architectures other than the runner defaults.
- Browsers and Deno or Bun runtimes.

See also [Limitations](/limitations).
