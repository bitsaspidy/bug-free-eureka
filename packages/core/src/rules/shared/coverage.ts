/**
 * Shared check for the `coverage` block that every rule input carries.
 *
 * A scan that hit a limit (too many files, a file it could not parse) did not see everything, so
 * it cannot also be complete. Rules only look at `complete` before they pass, so without this
 * check a contradictory input could turn "not seen" into a pass (CLAUDE.md §1.4).
 *
 * Used by every `bfe-xxx-input.ts` as `.refine(coverageIsConsistent, COVERAGE_CONTRADICTION)`.
 * The rule then reports `not_assessed` with "input invalid: coverage.complete".
 */
export function coverageIsConsistent(coverage: {
  complete: boolean;
  limitsHit: readonly string[];
}): boolean {
  return !(coverage.complete && coverage.limitsHit.length > 0);
}

export const COVERAGE_CONTRADICTION = {
  message: "complete cannot be true when limitsHit is not empty",
  path: ["complete"],
};
