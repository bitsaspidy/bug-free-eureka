---
name: work-order
description: Run one Bug-Free Eureka work order (WO-xxx) or rule (BFE-xxx) end to end — scope, branch, delegate, verify, PR, update the status board. Use whenever the owner says "start WO-xxx", "do BFE-xxx", or gives a feature request.
---

# Run a work order

1. **Scope** — find the row in `docs/WORK_ORDERS.md` and its BLUEPRINT section. Write acceptance criteria as a checklist (the session's task list, one item per deliverable). Anything ambiguous that is the owner's call → ask once, with a recommendation.
2. **Branch** — `git fetch origin main && git worktree add -b <type>/<WO-or-BFE-id>-<slug> ../bfe-<id> origin/main` and work there (never switch branches in the shared checkout; a session's assigned branch wins).
3. **Delegate** — per `docs/AI_TEAM.md` routing table. Brief template:
   ```
   Goal: … | Files: … | Rules: AGENTS.md §… | Done when: … | Don't touch: … | Report: ≤150 words, file:line evidence
   ```
   Parallelise independent briefs in one message, one worktree each. Parallel rules all touch the same shared lines (`rules/index.ts` registry, CLI `RULE_IDS`, README Rules table): tell each agent to edit only its own line, and plan to rebase the later PRs after each merge.
4. **Verify** — always `qa-engineer` with `verify-change`. Add `security-reviewer` if the diff touches: redaction/logging, proxy/IP, rate limit, scanner file I/O, CLI args, report output, workflows, dependencies.
5. **Fix loop** — findings go back to the author with the exact `file:line`. Max 2 loops, then escalate to the owner with the disagreement stated.
6. **Changeset** — for any change to a publishable package: `npx changeset` (patch/minor per SemVer; pre-1.0 breaking = minor).
7. **Commit** — stage by name; message `<type>(<scope>): <summary> [WO-xxx]`.
8. **PR** — push, open a **draft** PR against `main` using the PR template; body: what, why, verification (paste the QA template), not verified, owner decisions.
9. **Board + README** — in the same PR, set the WO row to `review` with the PR link, and update `README.md` to reflect the WO (rule/package status, badges, compatibility, status note, Work-order status table). Edit only the lines this WO affects; no claims beyond what is merged and proven.
10. **Report** — owner report format from `eureka-lead`, ending with how much work is pending (open PRs, WOs left, planned rules).
11. **After the owner merges** — run the `wiki-sync` skill (owner rule: README in the PR, wiki after merge), mark the WO `done` in the next PR, and remove the worktree (`git worktree remove ../bfe-<id>`).
