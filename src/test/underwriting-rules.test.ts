import { describe, expect, it } from "vitest";

import {
  buildRuleAnalysis,
  createSampleSubmissions,
  DEFAULT_RULES,
  getAuthorityTier,
} from "@/lib/underwriting";

describe("Tarnfield underwriting rules", () => {
  it("routes clean, conflicting, out-of-appetite, and incomplete golden cases as specified", () => {
    const cases = createSampleSubmissions();
    expect(cases.map((submission) => submission.analysis.recommendation)).toEqual([
      "Quote",
      "Refer to Senior Underwriter",
      "Decline",
      "Hold for Info",
    ]);
  });

  it("assigns authority at the $10M and $50M thresholds", () => {
    expect(getAuthorityTier(10, DEFAULT_RULES)).toBe("Underwriter");
    expect(getAuthorityTier(10.01, DEFAULT_RULES)).toBe("Senior Underwriter");
    expect(getAuthorityTier(50, DEFAULT_RULES)).toBe("Senior Underwriter");
    expect(getAuthorityTier(50.01, DEFAULT_RULES)).toBe("CUO");
  });

  it("refers any hazardous-material appetite exception for CUO review when enabled", () => {
    const hazardousCase = createSampleSubmissions()[2];
    expect(hazardousCase).toBeDefined();
    if (!hazardousCase) return;

    const analysis = buildRuleAnalysis(hazardousCase, DEFAULT_RULES);
    expect(analysis.recommendation).toBe("Decline");
    expect(analysis.appetiteAuthorityFinding).toContain("any exception requires CUO referral");
  });
});
