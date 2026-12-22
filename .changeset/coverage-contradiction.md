---
"@bug-free-eureka/core": minor
---

Rules BFE-001 to BFE-006 and BFE-008 now reject input where `coverage.complete` is `true` but `coverage.limitsHit` is not empty, as BFE-007 already did. A scan that hit a limit did not see everything, so the rule reports `not_assessed` instead of a possible `pass`. If your evidence files contain this combination, set `complete` to `false`. Rule versions: BFE-001, 002, 003, 005 and 006 are 2.0.0; BFE-004 and BFE-008 are 3.0.0.
