import { z } from "zod";
import { UsageError } from "./errors.js";
import { exists, parseJson, readSmallFile, resolveInside, toPosixRelative } from "./fs-safe.js";

export const CONFIG_FILE = "bug-free-eureka.config.json";
export const CONFIG_SCHEMA_URL =
  "https://raw.githubusercontent.com/bitsaspidy/bug-free-eureka/main/packages/cli/schema/config.schema.json";

/** Rule ids the CLI knows. Must match core's `builtinRules` (checked by a test). */
export const RULE_IDS = [
  "BFE-001",
  "BFE-002",
  "BFE-003",
  "BFE-004",
  "BFE-005",
  "BFE-006",
  "BFE-007",
  "BFE-008",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

const ruleConfigSchema = z.strictObject({
  enabled: z.boolean().optional().describe("Run this rule. Default: true."),
  evidence: z
    .string()
    .min(1)
    .max(1000)
    .regex(/\.json$/i)
    .optional()
    .describe("Path, relative to the project root, of a JSON file with this rule's input."),
});

export const configSchema = z.strictObject({
  $schema: z.string().max(2000).optional(),
  version: z.literal(1),
  rules: z
    .strictObject({
      "BFE-001": ruleConfigSchema.optional(),
      "BFE-002": ruleConfigSchema.optional(),
      "BFE-003": ruleConfigSchema.optional(),
      "BFE-004": ruleConfigSchema.optional(),
      "BFE-005": ruleConfigSchema.optional(),
      "BFE-006": ruleConfigSchema.optional(),
      "BFE-007": ruleConfigSchema.optional(),
      "BFE-008": ruleConfigSchema.optional(),
    })
    .default({}),
});

/** One rule's settings in the config file. */
export interface RuleConfig {
  /** Run this rule. Default: true. */
  enabled?: boolean | undefined;
  /** Path, relative to the project root, of a JSON file with this rule's input. */
  evidence?: string | undefined;
}

/** The config file after defaults are applied. Plain types, so Zod is not part of the public API. */
export interface CliConfig {
  $schema?: string | undefined;
  version: 1;
  rules: Partial<Record<RuleId, RuleConfig | undefined>>;
}

export interface LoadedConfig {
  config: CliConfig;
  /** Absolute path of the file read. */
  path: string;
}

export function defaultConfig(): CliConfig {
  return {
    $schema: CONFIG_SCHEMA_URL,
    version: 1,
    rules: Object.fromEntries(RULE_IDS.map((id) => [id, { enabled: true }])),
  };
}

function describeIssue(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case "invalid_type":
      return `expected ${issue.expected}`;
    case "unrecognized_keys":
      return "contains an unknown key";
    case "invalid_value":
      return "has an unsupported value";
    case "invalid_format":
      return "expected a relative path to a .json file";
    case "too_big":
    case "too_small":
      return "is too long or empty";
    default:
      return "is invalid";
  }
}

/** Formats Zod issues as `config.rules.BFE-003.evidence: <expectation>`: paths only, never values. */
export function formatIssues(prefix: string, error: z.ZodError): string {
  return error.issues
    .slice(0, 10)
    .map((issue) => {
      const path = issue.path.map((p) => String(p)).join(".");
      return `${prefix}${path ? `.${path}` : ""}: ${describeIssue(issue)}`;
    })
    .join("\n");
}

/** Reads the config from `--config`, or from the project root. A missing file is a usage error. */
export async function loadConfig(root: string, flag: string | undefined): Promise<LoadedConfig> {
  const label = flag === undefined ? "config" : "--config";
  const abs = await resolveInside(root, flag ?? CONFIG_FILE, label);
  // Without a config nothing would be checked, so exiting 0 would make CI look green.
  if (flag === undefined && !(await exists(abs)))
    throw new UsageError(
      `no ${CONFIG_FILE} found, so nothing was checked. Run: npx bug-free-eureka init`,
    );
  const raw = parseJson(await readSmallFile(root, abs, label), label);
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) throw new UsageError(formatIssues("config", parsed.error));
  return { config: parsed.data, path: abs };
}

export function describePath(root: string, abs: string): string {
  return toPosixRelative(root, abs);
}
