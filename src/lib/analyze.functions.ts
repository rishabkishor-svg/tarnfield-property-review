import { ConfigurationError, GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { buildRuleAnalysis, type AgentAnalysis, type Recommendation } from "./underwriting";
import { DEFAULT_RULES } from "./underwriting";

const submissionSchema = z.object({
  id: z.string(),
  insured: z.string(),
  broker: z.string(),
  tiv: z.number(),
  formBuildingValue: z.number().nullable(),
  scheduleBuildingValue: z.number().nullable(),
  claimHistory: z.string().nullable(),
  roofYear: z.number().nullable(),
  occupancy: z.string(),
  hazardousMaterials: z.boolean(),
  missingDocuments: z.array(z.string()),
  rawApplication: z.string(),
  scheduleNotes: z.string(),
  sourceVersion: z.string(),
  status: z.string(),
  savedDecision: z.enum(["Quote", "Refer", "Decline", "Request Missing Info"]).nullable(),
  decisionRationale: z.string(),
});

const rulesSchema = z.object({
  seniorReferralThreshold: z.number().positive(),
  cuoReferralThreshold: z.number().positive(),
  hazardousMaterialsInAppetite: z.boolean(),
  appetiteExceptionsRequireReferral: z.boolean(),
});

const responseSchema = z.object({
  recommendation: z.enum([
    "Quote",
    "Refer to Senior Underwriter",
    "Refer to CUO",
    "Decline",
    "Hold for Info",
  ]),
  intakeFindings: z.array(z.string()),
  appetiteAuthorityFinding: z.string(),
  recommendationNote: z.string(),
  citations: z.array(z.string()),
  missingDocuments: z.array(z.string()),
  conflicts: z.array(z.string()),
  brokerEmailDraft: z.string(),
});

const outputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    recommendation: {
      type: "string",
      enum: [
        "Quote",
        "Refer to Senior Underwriter",
        "Refer to CUO",
        "Decline",
        "Hold for Info",
      ],
    },
    intakeFindings: { type: "array", items: { type: "string" } },
    appetiteAuthorityFinding: { type: "string" },
    recommendationNote: { type: "string" },
    citations: { type: "array", items: { type: "string" } },
    missingDocuments: { type: "array", items: { type: "string" } },
    conflicts: { type: "array", items: { type: "string" } },
    brokerEmailDraft: { type: "string" },
  },
  required: [
    "recommendation",
    "intakeFindings",
    "appetiteAuthorityFinding",
    "recommendationNote",
    "citations",
    "missingDocuments",
    "conflicts",
    "brokerEmailDraft",
  ],
} as const;

export const analyzeSubmission = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({ submission: submissionSchema, rules: rulesSchema })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { submission, rules } = data;
    try {
      const stream = await streamResponse({
        model: "openai/gpt-6.1-sol",
        input: `You are Tarnfield Commercial Insurance's commercial property underwriting first-read assistant. Review the supplied source packet against the stated rules. This is decision support only; never claim to bind coverage or make the human decision. Identify only evidence present in the packet, cite the source packet names/versions, and return the strict JSON schema. Do not expose hidden reasoning; provide concise findings and decision factors.\n\nRules: ${JSON.stringify(rules)}\nCase: ${JSON.stringify(submission)}`,
        text: {
          format: {
            type: "json_schema",
            name: "tarnfield_underwriting_first_read",
            strict: true,
            schema: outputSchema,
          },
        },
      });

      let output = "";
      let completed = false;
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") output += event.delta;
        if (event.type === "response.completed") completed = true;
      }
      if (!completed) throw new Error("The analysis did not complete successfully.");

      const parsed = responseSchema.parse(JSON.parse(output));
      const analysis: AgentAnalysis = {
        ...parsed,
        engine: "gateway",
        notice: null,
      };
      return { analysis, notice: null as string | null };
    } catch (error) {
      if (error instanceof ConfigurationError) {
        const fallback = buildRuleAnalysis(submission, rules ?? DEFAULT_RULES);
        return {
          analysis: { ...fallback, notice: "AI Gateway is not configured; showing the rules-based first-read instead." },
          notice: "AI Gateway is not configured; showing the rules-based first-read instead.",
        };
      }
      if (error instanceof GatewayError) {
        throw new Error(`AI analysis could not finish (${error.code}). Your case is saved; retry after reviewing the source packet.`);
      }
      if (error instanceof Error) throw new Error(error.message);
      throw new Error("AI analysis could not be validated. Your case is saved; please retry.");
    }
  });

export function parseRecommendation(value: string): Recommendation | null {
  const parsed = responseSchema.shape.recommendation.safeParse(value);
  return parsed.success ? parsed.data : null;
}
