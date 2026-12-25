import { z } from "zod";

/**
 * Optional format version of an evidence file. Every `bfe-xxx-input.ts` schema has this field.
 *
 * Omitted means version 1, so files written before the field existed keep working. An unknown
 * version makes the input invalid, so the rule reports `not_assessed` instead of guessing what
 * a newer format means (CLAUDE.md §1.4). Policy: docs/release-policy.md.
 */
export const evidenceSchemaVersion = z.literal(1).exactOptional();
