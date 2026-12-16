---
name: wiki-sync
description: Update the Bug-Free Eureka GitHub wiki (bitsaspidy/bug-free-eureka.wiki.git) after a PR merges or an npm version is published — pull first, edit only the affected pages (Home, Roadmap-and-Status, Rules, Releases, Getting-Started, Beta-Testing, FAQ, CLI, Express-Adapter), keep claims honest, commit and push. Use after every merged work order, rule, release, fix or docs change, and whenever the owner says "update the wiki".
---

# Wiki sync

Owner rule: **every update** (work order, rule, release, fix, docs) updates `README.md` in its PR *and* the wiki after the PR merges or the release is published. The wiki is public and linked from the Satsai Infocom blog, so it shows only what is merged or published.

## When
* After the owner merges a PR (never before: the wiki must not describe unmerged work).
* After a release workflow publishes to npm (check `npm view @bug-free-eureka/core dist-tags`).
* Not for drafts, open PRs or unpublished versions.

## Steps
1. **Checkout** — the clone lives next to the repo: `../wiki-repo` (else `git clone https://github.com/bitsaspidy/bug-free-eureka.wiki.git ../wiki-repo`). Branch is `master`. **Always `git pull --ff-only` first**: the owner edits the wiki in the browser too.
2. **Facts** — gather from merged `main` only: `git log origin/main --oneline -10`, the README Rules / Packages / Work-order tables, `npm view @bug-free-eureka/core dist-tags`. Don't copy from PR branches.
3. **Pages to touch** (only those the change affects):

   | Change | Pages |
   |---|---|
   | WO merged | `Roadmap-and-Status` (WO row + "Last updated" date), `Home` status line |
   | Rule implemented/changed | `Rules` (row + link to `docs/rules/BFE-xxx.md` on GitHub), `Roadmap-and-Status` |
   | npm publish | `Releases` (version, date, highlights, provenance note), `Home`, `Getting-Started` / `Beta-Testing` install lines, `FAQ` if versions are mentioned |
   | CLI / Express API change | `CLI`, `Express-Adapter` |
   | Security process change | `Security` |
   | New page | add it to `_Sidebar.md` |
4. **Style** — match the README wording; dates as `YYYY-MM-DD`; link PRs as full GitHub URLs. In tables **never use `[[Title|Page]]`** (the `|` breaks the cell): use `[Title](Page)`. No "secure"/"bug-free"/"OWASP compliant" claims (AGENTS.md §1.7); platform support only as CI proves it.
5. **Check** — `git diff --stat` (only intended pages), grep for stale versions: `grep -n "beta\.[0-9]" *.md`.
6. **Commit & push** — stage by name; message `docs(wiki): <what> (<PR or version>)`; `git push origin master`. If the push is rejected, `git pull --rebase` and retry once; on conflict stop and tell the owner.
7. **Report** — one line: pages changed + wiki commit SHA.

## Don't
* Don't document open PRs, planned dates as promises, or unpublished versions.
* Don't edit pages unrelated to the change, or rewrite the owner's own wording without reason.
* Don't put secrets, tokens, internal paths or unreleased vulnerability details in the wiki.
