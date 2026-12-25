// The run-time exports of the package. Everything listed is public API under SemVer, so a new
// name here is a deliberate decision and a removed name is a breaking change.
import { describe, expect, it } from "vitest";
import * as core from "../src/index.js";

describe("public API", () => {
  it("exports exactly these names", () => {
    expect(Object.keys(core).sort()).toEqual([
      "BfeError",
      "DuplicateRuleError",
      "InputInvalidError",
      "InvalidRuleError",
      "InvalidRuleIdError",
      "RuleRegistry",
      "bfe001",
      "bfe002",
      "bfe003",
      "bfe004",
      "bfe005",
      "bfe006",
      "bfe007",
      "bfe008",
      "buildReport",
      "builtinRules",
      "createRegistry",
      "evaluateCors",
      "evaluateLoginRateLimit",
      "evaluateRequestSize",
      "evaluateSecurityHeaders",
      "evaluateSensitiveLogging",
      "evaluateSessionCookies",
      "evaluateStackTraces",
      "evaluateTrustedProxy",
      "mask",
      "maskSecrets",
      "redact",
      "redactHeaders",
      "runRules",
      "summarize",
      "validateRuleInput",
      "version",
    ]);
  });
});
