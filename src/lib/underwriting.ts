export type Recommendation =
  | "Quote"
  | "Refer to Senior Underwriter"
  | "Refer to CUO"
  | "Decline"
  | "Hold for Info";

export type HumanDecision = "Quote" | "Refer" | "Decline" | "Request Missing Info";
export type CompletenessLabel = "Complete" | "Data Conflict" | "Out of Appetite" | "Missing Info";
export type AuthorityTier = "Underwriter" | "Senior Underwriter" | "CUO";

export type RuleConfig = {
  seniorReferralThreshold: number;
  cuoReferralThreshold: number;
  hazardousMaterialsInAppetite: boolean;
  appetiteExceptionsRequireReferral: boolean;
};

export type AgentAnalysis = {
  recommendation: Recommendation;
  intakeFindings: string[];
  appetiteAuthorityFinding: string;
  recommendationNote: string;
  citations: string[];
  missingDocuments: string[];
  conflicts: string[];
  brokerEmailDraft: string;
  engine: "rules" | "gateway";
  notice: string | null;
};

export type Submission = {
  id: string;
  insured: string;
  broker: string;
  tiv: number;
  formBuildingValue: number | null;
  scheduleBuildingValue: number | null;
  claimHistory: string | null;
  roofYear: number | null;
  occupancy: string;
  hazardousMaterials: boolean;
  missingDocuments: string[];
  rawApplication: string;
  scheduleNotes: string;
  sourceVersion: string;
  status: string;
  analysis: AgentAnalysis;
  savedDecision: HumanDecision | null;
  decisionRationale: string;
};

export type AuditEvent = {
  id: string;
  eventType: "Decision" | "Policy sync simulation";
  timestamp: string;
  submissionId: string;
  insured: string;
  actor: string;
  role: string;
  aiRecommendation: Recommendation;
  humanDecision: HumanDecision;
  override: boolean;
  sourceVersion: string;
  rationale: string;
  policySyncStatus: string;
  policyPayload: string | null;
  policyResponse: string | null;
};

export const DEFAULT_RULES: RuleConfig = {
  seniorReferralThreshold: 10,
  cuoReferralThreshold: 50,
  hazardousMaterialsInAppetite: false,
  appetiteExceptionsRequireReferral: true,
};

export const ACTORS = [
  { role: "Underwriting Assistant", name: "Maya Lin" },
  { role: "Underwriter", name: "Alex Chen" },
  { role: "Senior Underwriter", name: "Priya Nair" },
  { role: "CUO", name: "Dana Whitfield" },
] as const;

export const INITIAL_CASES: Omit<Submission, "analysis">[] = [
  {
    id: "SUB-1041",
    insured: "Harborview Cold Storage LLC",
    broker: "Marsh & Partners",
    tiv: 8.2,
    formBuildingValue: 6.7,
    scheduleBuildingValue: 6.7,
    claimHistory: "0 claims in the last 5 years",
    roofYear: 2018,
    occupancy: "Cold storage / refrigerated warehouse",
    hazardousMaterials: false,
    missingDocuments: [],
    rawApplication:
      "Harborview Cold Storage LLC requests commercial property coverage for a refrigerated distribution facility. Total insured value: $8.2M. Building value: $6.7M. Five-year loss history: no claims. Roof replaced in 2018. Refrigerated food storage; no hazardous materials declared.",
    scheduleNotes:
      "Property schedule — Harborview DC, 400 Harbor Avenue. Building: $6,700,000; contents: $1,500,000; TIV: $8,200,000. Masonry non-combustible, roof installed 2018.",
    sourceVersion: "Packet v1.0",
    status: "Ready for review",
    savedDecision: null,
    decisionRationale: "",
  },
  {
    id: "SUB-1042",
    insured: "Summit Retail Plaza",
    broker: "Aon Commercial",
    tiv: 16.8,
    formBuildingValue: 14.5,
    scheduleBuildingValue: 16.8,
    claimHistory: "1 water loss in the last 5 years; closed",
    roofYear: 2016,
    occupancy: "Neighborhood retail center",
    hazardousMaterials: false,
    missingDocuments: [],
    rawApplication:
      "Summit Retail Plaza — commercial property application. Building value: $14.5M. TIV: $16.8M. Five-year loss history: one closed water loss. Roof year: 2016. Occupancy: multi-tenant neighborhood retail.",
    scheduleNotes:
      "Broker property schedule excerpt: Summit Retail Plaza. Bldg value $16,800,000; tenant improvements and contents $0; Total Values $16,800,000. Confirm value discrepancy against signed application.",
    sourceVersion: "Packet v1.0",
    status: "Conflict review",
    savedDecision: null,
    decisionRationale: "",
  },
  {
    id: "SUB-1043",
    insured: "Apex Chemical Storage Inc.",
    broker: "Gallagher",
    tiv: 54,
    formBuildingValue: 42,
    scheduleBuildingValue: 42,
    claimHistory: "No losses reported",
    roofYear: 2020,
    occupancy: "Bulk chemical storage and transfer",
    hazardousMaterials: true,
    missingDocuments: [],
    rawApplication:
      "Apex Chemical Storage Inc. — bulk chemical storage and transfer operation. TIV: $54M. Building value: $42M. Applicant stores and transfers regulated industrial chemicals. No losses reported in the submitted five-year period. Roof year: 2020.",
    scheduleNotes:
      "Property schedule: Apex Chemical Storage. Total insured values $54,000,000. Storage tanks and bulk hazardous chemical inventory included. Refer any requested appetite exception to CUO authority.",
    sourceVersion: "Packet v1.0",
    status: "Appetite review",
    savedDecision: null,
    decisionRationale: "",
  },
  {
    id: "SUB-1044",
    insured: "Oakridge Office Park",
    broker: "Willis Towers Watson",
    tiv: 9.6,
    formBuildingValue: 9.2,
    scheduleBuildingValue: 9.2,
    claimHistory: null,
    roofYear: null,
    occupancy: "Low-rise professional office campus",
    hazardousMaterials: false,
    missingDocuments: ["Five-year claims history / loss runs", "Roof construction year"],
    rawApplication:
      "Oakridge Office Park — commercial property application. TIV: $9.6M. Building value: $9.2M. Occupancy: low-rise professional office campus. Loss runs and roof construction year were not included in the submission packet.",
    scheduleNotes:
      "Property schedule excerpt: Oakridge Office Park, three office buildings. Building values total $9,200,000; contents and equipment $400,000; TIV $9,600,000. Roof year: not provided. Claims history: pending from broker.",
    sourceVersion: "Packet v1.0",
    status: "Awaiting information",
    savedDecision: null,
    decisionRationale: "",
  },
];

export function getAuthorityTier(tiv: number, rules: RuleConfig): AuthorityTier {
  if (tiv > rules.cuoReferralThreshold) return "CUO";
  if (tiv > rules.seniorReferralThreshold) return "Senior Underwriter";
  return "Underwriter";
}

export function getCompletenessLabel(
  submission: Pick<Submission, "formBuildingValue" | "scheduleBuildingValue" | "hazardousMaterials" | "missingDocuments" | "claimHistory" | "roofYear">,
  rules: RuleConfig,
): CompletenessLabel {
  if (
    submission.formBuildingValue !== null &&
    submission.scheduleBuildingValue !== null &&
    submission.formBuildingValue !== submission.scheduleBuildingValue
  ) {
    return "Data Conflict";
  }
  if (submission.hazardousMaterials && !rules.hazardousMaterialsInAppetite) return "Out of Appetite";
  if (submission.missingDocuments.length > 0 || !submission.claimHistory || submission.roofYear === null) {
    return "Missing Info";
  }
  return "Complete";
}

export function getHumanDecision(recommendation: Recommendation): HumanDecision {
  if (recommendation === "Quote") return "Quote";
  if (recommendation === "Decline") return "Decline";
  if (recommendation === "Hold for Info") return "Request Missing Info";
  return "Refer";
}

export function buildRuleAnalysis(submission: Omit<Submission, "analysis">, rules: RuleConfig): AgentAnalysis {
  const conflicts =
    submission.formBuildingValue !== null &&
    submission.scheduleBuildingValue !== null &&
    submission.formBuildingValue !== submission.scheduleBuildingValue
      ? [
          `Building value differs: application form $${submission.formBuildingValue.toFixed(1)}M vs. property schedule $${submission.scheduleBuildingValue.toFixed(1)}M.`,
        ]
      : [];
  const missingDocuments = [...submission.missingDocuments];
  if (!submission.claimHistory && !missingDocuments.some((document) => document.toLowerCase().includes("loss"))) {
    missingDocuments.push("Five-year claims history / loss runs");
  }
  if (submission.roofYear === null && !missingDocuments.some((document) => document.toLowerCase().includes("roof"))) {
    missingDocuments.push("Roof construction year");
  }

  const appetiteHit = submission.hazardousMaterials && !rules.hazardousMaterialsInAppetite;
  const authority = getAuthorityTier(submission.tiv, rules);
  let recommendation: Recommendation = "Quote";
  let recommendationNote = "Clean appetite, complete packet, and within Underwriter authority.";

  if (appetiteHit) {
    recommendation = "Decline";
    recommendationNote = rules.appetiteExceptionsRequireReferral
      ? "Hazardous materials are outside appetite. Decline as submitted; any requested exception must be referred to CUO authority."
      : "Hazardous materials are outside appetite. Decline as submitted.";
  } else if (missingDocuments.length > 0) {
    recommendation = "Hold for Info";
    recommendationNote = "Request the missing underwriting information before a coverage decision.";
  } else if (conflicts.length > 0) {
    recommendation = "Refer to Senior Underwriter";
    recommendationNote = "Resolve the building-value conflict and refer this submission for senior review.";
  } else if (authority === "CUO") {
    recommendation = "Refer to CUO";
    recommendationNote = `TIV exceeds the $${rules.cuoReferralThreshold}M CUO threshold.`;
  } else if (authority === "Senior Underwriter") {
    recommendation = "Refer to Senior Underwriter";
    recommendationNote = `TIV exceeds the $${rules.seniorReferralThreshold}M Underwriter authority threshold.`;
  }

  const intakeFindings = [
    conflicts.length > 0 ? "Conflicting building values found in submitted sources." : "No cross-source building-value conflict detected.",
    missingDocuments.length > 0
      ? `Missing: ${missingDocuments.join("; ")}.`
      : "Required loss-history and roof details are present.",
  ];
  const appetiteAuthorityFinding = appetiteHit
    ? `Out-of-appetite hazardous materials. Current authority tier: ${authority}; any exception requires CUO referral.`
    : `Appetite check clear. TIV $${submission.tiv.toFixed(1)}M maps to ${authority} authority.`;
  const emailReason = missingDocuments.length
    ? `To complete our review, please provide ${missingDocuments.join(" and ").toLowerCase()}.`
    : conflicts.length
      ? "We identified a building-value difference between the application and property schedule. Please confirm the correct value and provide an updated source document."
      : "We have received the submission and are completing our initial underwriting review.";

  return {
    recommendation,
    intakeFindings,
    appetiteAuthorityFinding,
    recommendationNote,
    citations: [
      `Application form · ${submission.id} · ${submission.sourceVersion}`,
      `Property schedule · ${submission.id} · ${submission.sourceVersion}`,
      "Tarnfield appetite & authority rules · v1.0",
    ],
    missingDocuments,
    conflicts,
    brokerEmailDraft: `Hello ${submission.broker} team,\n\nThank you for submitting ${submission.insured}. ${emailReason}\n\nPlease send the requested details when available so we can continue our review.\n\nRegards,\nMaya Lin\nUnderwriting Assistant\nTarnfield Commercial Insurance`,
    engine: "rules",
    notice: null,
  };
}

export function createSampleSubmissions(rules: RuleConfig = DEFAULT_RULES): Submission[] {
  return INITIAL_CASES.map((submission) => ({
    ...submission,
    analysis: buildRuleAnalysis(submission, rules),
  }));
}
