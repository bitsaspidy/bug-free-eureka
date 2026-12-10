# Beta testing guide

Bug-Free Eureka's first releases are betas: `0.1.0-beta.N`. This page says how to try a beta and how to tell us what you found.

> **Status:** no beta is on npm yet. The repository is ready to version `0.1.0-beta.0`, but the first publish waits for the owner's setup steps in the [release policy](./release-policy.md#owner-checklist-before-the-first-publish). Until then, you can test from a clone (see [Without npm](#without-npm)).

## What a beta is, and is not

- APIs, option names, rule IDs, the finding model and report formats **may change** before 1.0. A breaking change is a minor bump during 0.x and is marked **BREAKING** in the changelog.
- A beta is not a security guarantee. Read the [limitations](./limitations.md) first.
- Do not test against production systems or with real secrets. Use a test app or a copy.

## Install a beta

Betas use the npm dist-tag `beta`. Until a stable version exists, the first beta is also npm's `latest`, so a plain `npm install` gets a beta too. Pin `@beta` or an exact version.

```bash
npm install @bug-free-eureka/express@beta        # Express middleware (pulls in core)
npm install --save-dev @bug-free-eureka/cli@beta # audit command for CI
npx bug-free-eureka --version
```

Check that what you installed was built by the release workflow: `npm audit signatures` verifies the provenance attestations.

### Without npm

```bash
git clone https://github.com/bitsaspidy/bug-free-eureka.git
cd bug-free-eureka
npm ci && npm run build
node packages/cli/dist/bin.js --version
```

Requires Node.js 22 or newer.

## What to try

Pick whatever matches your app. Each item links to its guide.

1. **CLI audit.** Run `bug-free-eureka init`, fill in the evidence file, then `bug-free-eureka audit` with `--format text`, `json` and `sarif` ([CLI](./cli.md)). Does each finding match what your app really does? Is anything `not_assessed` that you expected to be decided?
2. **CI.** Add the audit to a CI job with `--fail-on` and, if you use GitHub code scanning, upload the SARIF ([CLI](./cli.md)).
3. **Express rate limiter.** Try `createRateLimiter` with the memory store, and with a Redis-compatible store if you run more than one instance ([Express adapter](./express.md), [deployment](./deployment.md)). Check behind your real proxy setup.
4. **Audit logger.** Try `createAuditLogger` and check the logs for anything that should have been masked.
5. **Platforms.** Tell us your OS, Node.js version, module format (ESM or CJS), Express 4 or 5, and how you deploy (Docker, PM2, Nginx, Kubernetes, serverless).

## Feedback channels

| What | Where |
|---|---|
| Beta experience: what worked, what confused you, install problems | [Beta feedback issue](https://github.com/bitsaspidy/bug-free-eureka/issues/new?template=beta_feedback.yml) |
| Something that does not work as documented | [Bug report](https://github.com/bitsaspidy/bug-free-eureka/issues/new?template=bug_report.yml) |
| A new rule or a change to a rule | [Rule proposal](https://github.com/bitsaspidy/bug-free-eureka/issues/new?template=rule_proposal.yml) |
| **A security vulnerability** | **Privately**, through [GitHub private reporting](https://github.com/bitsaspidy/bug-free-eureka/security/advisories/new). Never in a public issue. See `SECURITY.md`. |

Before you paste a report, log or evidence file, remove tokens, passwords, cookies, OTPs, auth headers and internal hostnames.

## What happens to feedback

The owner triages beta feedback. Fixes ship as the next `0.1.0-beta.N`. The roadmap plans about two weeks of feedback and API review after the beta opens, then npm validation and a stable release; planning dates only, security beats schedule. There is no support SLA.
