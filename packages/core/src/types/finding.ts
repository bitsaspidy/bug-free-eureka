// BLUEPRINT §9 finding model. This is a contract: do not change its shape
// without the owner's approval.
export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type FindingStatus = "pass" | "fail" | "warning" | "not_assessed";
export type Confidence = "high" | "medium" | "low";

export interface Evidence {
  source: string;
  location?: string;
  detail: string;
}

export interface SecurityFinding {
  /**
   * Unique id of this finding. It equals `ruleId` while every rule reports one finding; that may
   * change in a minor release, so use `ruleId` to find out which rule reported it.
   */
  id: string;
  /** Id of the rule that reported this finding, for example "BFE-001". */
  ruleId: string;
  ruleVersion: string;
  title: string;
  description: string;
  severity: Severity;
  confidence: Confidence;
  status: FindingStatus;
  evidence: Evidence[];
  remediation: string;
  references: string[];
}

export interface SecurityReport {
  /** Report format version, now "1.0". A minor increase only adds fields. */
  schemaVersion: string;
  toolVersion: string;
  generatedAt: string;
  scanScope: string[];
  findings: SecurityFinding[];
  summary: { passed: number; failed: number; warnings: number; notAssessed: number };
}
