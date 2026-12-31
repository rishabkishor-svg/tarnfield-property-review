import { useServerFn } from "@tanstack/react-start";
import { createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  BadgeCheck,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  FileText,
  Gavel,
  History,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { z } from "zod";

import { analyzeSubmission } from "@/lib/analyze.functions";
import {
  ACTORS,
  buildRuleAnalysis,
  createSampleSubmissions,
  DEFAULT_RULES,
  getAuthorityTier,
  getCompletenessLabel,
  getHumanDecision,
  type AgentAnalysis,
  type AuditEvent,
  type HumanDecision,
  type Recommendation,
  type RuleConfig,
  type Submission,
} from "@/lib/underwriting";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const TAB_ITEMS = [
  { id: "queue", label: "Submission Queue", icon: Building2 },
  { id: "case", label: "Case Workbench", icon: ClipboardCheck },
  { id: "audit", label: "Audit & Compliance Log", icon: History },
  { id: "rules", label: "Rules & Governance", icon: SlidersHorizontal },
] as const;

type TabId = (typeof TAB_ITEMS)[number]["id"];
type FilterValue = "All submissions" | "Complete" | "Data Conflict" | "Out of Appetite" | "Missing Info";

type WorkbenchState = {
  submissions: Submission[];
  auditLog: AuditEvent[];
  actor: string;
  activeTab: TabId;
  selectedId: string;
  searchText: string;
  completenessFilter: FilterValue;
  rules: RuleConfig;
};

const analysisSchema = z.object({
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
  engine: z.enum(["rules", "gateway"]),
  notice: z.string().nullable(),
});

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
  analysis: analysisSchema,
  savedDecision: z.enum(["Quote", "Refer", "Decline", "Request Missing Info"]).nullable(),
  decisionRationale: z.string(),
});

const auditEventSchema = z.object({
  id: z.string(),
  eventType: z.enum(["Decision", "Policy sync simulation"]),
  timestamp: z.string(),
  submissionId: z.string(),
  insured: z.string(),
  actor: z.string(),
  role: z.string(),
  aiRecommendation: z.enum([
    "Quote",
    "Refer to Senior Underwriter",
    "Refer to CUO",
    "Decline",
    "Hold for Info",
  ]),
  humanDecision: z.enum(["Quote", "Refer", "Decline", "Request Missing Info"]),
  override: z.boolean(),
  sourceVersion: z.string(),
  rationale: z.string(),
  policySyncStatus: z.string(),
  policyPayload: z.string().nullable(),
  policyResponse: z.string().nullable(),
});

const rulesSchema = z.object({
  seniorReferralThreshold: z.number(),
  cuoReferralThreshold: z.number(),
  hazardousMaterialsInAppetite: z.boolean(),
  appetiteExceptionsRequireReferral: z.boolean(),
});

const workbenchStateSchema = z.object({
  submissions: z.array(submissionSchema),
  auditLog: z.array(auditEventSchema),
  actor: z.string(),
  activeTab: z.enum(["queue", "case", "audit", "rules"]),
  selectedId: z.string(),
  searchText: z.string(),
  completenessFilter: z.enum(["All submissions", "Complete", "Data Conflict", "Out of Appetite", "Missing Info"]),
  rules: rulesSchema,
});

const decisionOptions: { value: HumanDecision; label: string; detail: string }[] = [
  { value: "Quote", label: "Quote", detail: "Proceed to quote preparation" },
  { value: "Refer", label: "Refer", detail: "Escalate for higher authority" },
  { value: "Decline", label: "Decline", detail: "Do not offer terms as submitted" },
  { value: "Request Missing Info", label: "Request missing info", detail: "Pause pending broker response" },
];

const expectedGoldenRecommendations: Recommendation[] = [
  "Quote",
  "Refer to Senior Underwriter",
  "Decline",
  "Hold for Info",
];

const initialSubmissions = createSampleSubmissions(DEFAULT_RULES);
const DEFAULT_ACTOR_NAME = "Alex Chen";

function createInitialState(): WorkbenchState {
  return {
    submissions: initialSubmissions,
    auditLog: [],
    actor: DEFAULT_ACTOR_NAME,
    activeTab: "queue",
    selectedId: initialSubmissions[0]?.id ?? "",
    searchText: "",
    completenessFilter: "All submissions",
    rules: DEFAULT_RULES,
  };
}

function shortMoney(value: number): string {
  return `$${value.toFixed(1)}M`;
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function statusForAnalysis(analysis: AgentAnalysis): string {
  switch (analysis.recommendation) {
    case "Quote":
      return "Ready for review";
    case "Refer to Senior Underwriter":
    case "Refer to CUO":
      return "Referral required";
    case "Decline":
      return "Appetite review";
    case "Hold for Info":
      return "Awaiting information";
  }
}

function getAuthorityLabel(submission: Submission, rules: RuleConfig): string {
  const tier = getAuthorityTier(submission.tiv, rules);
  if (tier === "CUO") return `${tier} · >$${rules.cuoReferralThreshold}M`;
  if (tier === "Senior Underwriter") return `Senior UW · >$${rules.seniorReferralThreshold}M`;
  return `Underwriter · ≤$${rules.seniorReferralThreshold}M`;
}

function badgeTone(label: string): string {
  if (label === "Complete" || label === "Quote" || label === "Ready for review") {
    return "border-status-good/30 bg-status-good-bg text-status-good";
  }
  if (label === "Data Conflict" || label === "Missing Info" || label === "Awaiting information") {
    return "border-status-warn/30 bg-status-warn-bg text-status-warn";
  }
  if (label === "Out of Appetite" || label === "Decline" || label === "Appetite review") {
    return "border-status-danger/30 bg-status-danger-bg text-status-danger";
  }
  if (label.includes("Refer") || label.includes("CUO") || label.includes("Senior")) {
    return "border-status-info/30 bg-status-info-bg text-status-info";
  }
  return "border-border bg-muted text-muted-foreground";
}

function StatusBadge({ children }: { children: string }) {
  return (
    <span className={`inline-flex items-center border px-2 py-1 text-[11px] font-semibold leading-none ${badgeTone(children)}`}>
      {children}
    </span>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{children}</span>;
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "text-primary",
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Activity;
  tone?: string;
}) {
  return (
    <section className="border border-border bg-card px-4 py-4 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <FieldLabel>{label}</FieldLabel>
          <p className={`mt-3 text-2xl font-semibold tracking-tight ${tone}`}>{value}</p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center border border-border bg-muted/60 text-muted-foreground">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
    </section>
  );
}

function AgentCard({
  icon: Icon,
  title,
  eyebrow,
  children,
}: {
  icon: typeof Bot;
  title: string;
  eyebrow: string;
  children: ReactNode;
}) {
  return (
    <section className="border border-border bg-card">
      <div className="flex items-start gap-3 border-b border-border px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center border border-border bg-muted/60 text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <FieldLabel>{eyebrow}</FieldLabel>
          <h3 className="mt-1 text-sm font-semibold text-foreground">{title}</h3>
        </div>
      </div>
      <div className="space-y-3 px-4 py-4">{children}</div>
    </section>
  );
}

function ComparisonValue({ children, tone = "normal" }: { children: ReactNode; tone?: "normal" | "conflict" | "missing" }) {
  const color =
    tone === "conflict"
      ? "border-status-danger/30 bg-status-danger-bg text-status-danger"
      : tone === "missing"
        ? "border-status-warn/30 bg-status-warn-bg text-status-warn"
        : "border-transparent text-foreground";
  return <span className={`inline-flex min-h-7 items-center border px-2 py-1 text-xs ${color}`}>{children}</span>;
}

function downloadText(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function extractBuildingValue(text: string): number | null {
  const match = /building(?:\s+value)?\s*(?:is|:|=)?\s*\$?\s*([\d,.]+)\s*(million|m)?/i.exec(text);
  const amountText = match?.[1];
  if (!amountText) return null;
  const amount = Number(amountText.replaceAll(",", ""));
  if (!Number.isFinite(amount)) return null;
  const unit = match?.[2];
  return unit || amount < 1000 ? amount : amount / 1_000_000;
}

function extractRoofYear(text: string): number | null {
  const match = /roof[^\n.]{0,50}?(19\d{2}|20\d{2})/i.exec(text);
  const value = match?.[1];
  return value ? Number(value) : null;
}

function extractClaimHistory(text: string): string | null {
  if (/(?:no claims|0 claims|zero claims)/i.test(text)) return "No claims reported in submitted materials";
  if (/(?:loss runs|claim history|claims history|loss history)/i.test(text) && !/(?:pending|not provided|missing|awaiting)/i.test(text)) {
    return "Claims history referenced in source packet";
  }
  return null;
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Tarnfield Underwriting Workbench" },
      { name: "description", content: "Commercial property submission review, underwriting decisions, and compliance audit workbench." },
      { property: "og:title", content: "Tarnfield Underwriting Workbench" },
      { property: "og:description", content: "Commercial property submission review, underwriting decisions, and compliance audit workbench." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const callAnalysis = useServerFn(analyzeSubmission);
  const [appData, setAppData] = useState<WorkbenchState>(createInitialState);
  const [hydrated, setHydrated] = useState(false);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [pendingAiId, setPendingAiId] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<{ id: string; message: string } | null>(null);
  const [decisionDraft, setDecisionDraft] = useState<HumanDecision | "">("");
  const [rationaleDraft, setRationaleDraft] = useState("");
  const [rulesDraft, setRulesDraft] = useState<RuleConfig>(DEFAULT_RULES);
  const [rulesError, setRulesError] = useState("");
  const [newCaseForm, setNewCaseForm] = useState({
    insured: "",
    broker: "",
    tiv: "",
    rawApplication: "",
    scheduleNotes: "",
  });
  const [newCaseError, setNewCaseError] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("tarnfield-underwriting-workbench-v1");
      if (saved) {
        const parsed = workbenchStateSchema.safeParse(JSON.parse(saved));
        if (parsed.success) setAppData(parsed.data);
      }
    } catch {
      // A damaged or unavailable browser record leaves the seeded sample workbench intact.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem("tarnfield-underwriting-workbench-v1", JSON.stringify(appData));
    } catch {
      // Keep the active session usable if browser storage is full or unavailable.
    }
  }, [appData, hydrated]);

  const selectedCase = appData.submissions.find((submission) => submission.id === appData.selectedId) ?? null;
  const currentActor = ACTORS.find((actor) => actor.name === appData.actor) ?? { role: "Underwriter", name: "Alex Chen" };
  const filteredSubmissions = useMemo(() => {
    const query = appData.searchText.trim().toLowerCase();
    return appData.submissions.filter((submission) => {
      const completeness = getCompletenessLabel(submission, appData.rules);
      const matchesQuery =
        !query ||
        [submission.id, submission.insured, submission.broker].some((value) => value.toLowerCase().includes(query));
      const matchesFilter = appData.completenessFilter === "All submissions" || completeness === appData.completenessFilter;
      return matchesQuery && matchesFilter;
    });
  }, [appData.completenessFilter, appData.rules, appData.searchText, appData.submissions]);
  const overrideCount = appData.auditLog.filter((event) => event.eventType === "Decision" && event.override).length;
  const flaggedCount = appData.submissions.filter((submission) => {
    const label = getCompletenessLabel(submission, appData.rules);
    return label === "Data Conflict" || label === "Missing Info";
  }).length;
  const latestSyncEvent = appData.auditLog.find(
    (event) => event.submissionId === selectedCase?.id && event.eventType === "Policy sync simulation",
  );
  const goldenCases = createSampleSubmissions(appData.rules);
  const goldenPassCount = goldenCases.filter(
    (submission, index) => submission.analysis.recommendation === expectedGoldenRecommendations[index],
  ).length;
  const goldenPassRate = Math.round((goldenPassCount / expectedGoldenRecommendations.length) * 100);

  useEffect(() => {
    setDecisionDraft(selectedCase?.savedDecision ?? "");
    setRationaleDraft(selectedCase?.decisionRationale ?? "");
  }, [selectedCase?.decisionRationale, selectedCase?.id, selectedCase?.savedDecision]);

  useEffect(() => {
    setRulesDraft(appData.rules);
  }, [appData.rules]);

  function updateSubmission(submissionId: string, update: (submission: Submission) => Submission) {
    setAppData((current) => ({
      ...current,
      submissions: current.submissions.map((submission) =>
        submission.id === submissionId ? update(submission) : submission,
      ),
    }));
  }

  async function runAgents(submission: Submission) {
    setPendingAiId(submission.id);
    setAnalysisError(null);
    try {
      const result = await callAnalysis({ data: { submission, rules: appData.rules } });
      updateSubmission(submission.id, (current) => ({
        ...current,
        analysis: result.analysis,
        status: current.savedDecision ? current.status : statusForAnalysis(result.analysis),
      }));
    } catch (error) {
      setAnalysisError({
        id: submission.id,
        message: error instanceof Error ? error.message : "AI analysis could not finish. Your case is saved; please retry.",
      });
    } finally {
      setPendingAiId(null);
    }
  }

  function openCase(submissionId: string) {
    setAppData((current) => ({ ...current, selectedId: submissionId, activeTab: "case" }));
  }

  function saveHumanDecision() {
    if (!selectedCase || !decisionDraft || !rationaleDraft.trim()) return;
    const now = new Date().toISOString();
    const override = decisionDraft !== getHumanDecision(selectedCase.analysis.recommendation);
    const event: AuditEvent = {
      id: `${selectedCase.id}-${Date.now()}-${appData.auditLog.length + 1}`,
      eventType: "Decision",
      timestamp: now,
      submissionId: selectedCase.id,
      insured: selectedCase.insured,
      actor: currentActor.name,
      role: currentActor.role,
      aiRecommendation: selectedCase.analysis.recommendation,
      humanDecision: decisionDraft,
      override,
      sourceVersion: selectedCase.sourceVersion,
      rationale: rationaleDraft.trim(),
      policySyncStatus: "Not synced",
      policyPayload: null,
      policyResponse: null,
    };
    const newStatus =
      decisionDraft === "Quote"
        ? "Quote decision recorded"
        : decisionDraft === "Decline"
          ? "Decline decision recorded"
          : decisionDraft === "Refer"
            ? "Referral in progress"
            : "Awaiting information";
    setAppData((current) => ({
      ...current,
      auditLog: [event, ...current.auditLog],
      submissions: current.submissions.map((submission) =>
        submission.id === selectedCase.id
          ? { ...submission, savedDecision: decisionDraft, decisionRationale: rationaleDraft.trim(), status: newStatus }
          : submission,
      ),
    }));
  }

  function simulatePolicySync() {
    if (!selectedCase?.savedDecision) return;
    const createdAt = new Date().toISOString();
    const payload = {
      submissionId: selectedCase.id,
      insured: selectedCase.insured,
      totalInsuredValueUsd: Math.round(selectedCase.tiv * 1_000_000),
      decision: selectedCase.savedDecision,
      authorityTier: getAuthorityTier(selectedCase.tiv, appData.rules),
      actingUnderwriter: { name: currentActor.name, role: currentActor.role },
      rationale: selectedCase.decisionRationale,
      sourceVersion: selectedCase.sourceVersion,
    };
    const response = {
      status: "accepted",
      mode: "simulation only",
      policyReference: `SIM-${selectedCase.id}`,
      receivedAt: createdAt,
    };
    const event: AuditEvent = {
      id: `${selectedCase.id}-sync-${Date.now()}-${appData.auditLog.length + 1}`,
      eventType: "Policy sync simulation",
      timestamp: createdAt,
      submissionId: selectedCase.id,
      insured: selectedCase.insured,
      actor: currentActor.name,
      role: currentActor.role,
      aiRecommendation: selectedCase.analysis.recommendation,
      humanDecision: selectedCase.savedDecision,
      override: selectedCase.savedDecision !== getHumanDecision(selectedCase.analysis.recommendation),
      sourceVersion: selectedCase.sourceVersion,
      rationale: "Structured policy-system payload simulated in the workbench; no external request was sent.",
      policySyncStatus: "Simulated · accepted",
      policyPayload: JSON.stringify(payload, null, 2),
      policyResponse: JSON.stringify(response, null, 2),
    };
    setAppData((current) => ({ ...current, auditLog: [event, ...current.auditLog] }));
  }

  function saveRules() {
    if (
      !Number.isFinite(rulesDraft.seniorReferralThreshold) ||
      !Number.isFinite(rulesDraft.cuoReferralThreshold) ||
      rulesDraft.seniorReferralThreshold <= 0 ||
      rulesDraft.cuoReferralThreshold <= rulesDraft.seniorReferralThreshold
    ) {
      setRulesError("Enter positive thresholds and keep the CUO threshold above the Senior Underwriter threshold.");
      return;
    }
    setRulesError("");
    setAppData((current) => ({
      ...current,
      rules: { ...rulesDraft },
      submissions: current.submissions.map((submission) => ({
        ...submission,
        analysis: {
          ...buildRuleAnalysis(submission, rulesDraft),
          notice: "Rules changed. Run AI Agents again to request a new model first-read.",
        },
      })),
    }));
  }

  function createNewSubmission() {
    const insured = newCaseForm.insured.trim();
    const broker = newCaseForm.broker.trim();
    const tiv = Number(newCaseForm.tiv);
    if (!insured || !broker || !Number.isFinite(tiv) || tiv <= 0) {
      setNewCaseError("Enter an insured name, broker, and TIV greater than zero.");
      return;
    }
    if (!newCaseForm.rawApplication.trim() || !newCaseForm.scheduleNotes.trim()) {
      setNewCaseError("Paste both the application or broker email and the property schedule notes.");
      return;
    }
    setNewCaseError("");
    const currentText = `${newCaseForm.rawApplication}\n${newCaseForm.scheduleNotes}`;
    const formBuildingValue = extractBuildingValue(newCaseForm.rawApplication);
    const scheduleBuildingValue = extractBuildingValue(newCaseForm.scheduleNotes);
    const claimHistory = extractClaimHistory(currentText);
    const roofYear = extractRoofYear(currentText);
    const missingDocuments: string[] = [];
    if (formBuildingValue === null) missingDocuments.push("Application building value");
    if (scheduleBuildingValue === null) missingDocuments.push("Schedule building value");
    if (!claimHistory) missingDocuments.push("Five-year claims history / loss runs");
    if (roofYear === null) missingDocuments.push("Roof construction year");
    const maxSequence = appData.submissions.reduce((max, submission) => {
      const numericPart = Number(submission.id.replace("SUB-", ""));
      return Number.isFinite(numericPart) ? Math.max(max, numericPart) : max;
    }, 1040);
    const source: Omit<Submission, "analysis"> = {
      id: `SUB-${maxSequence + 1}`,
      insured,
      broker,
      tiv,
      formBuildingValue,
      scheduleBuildingValue,
      claimHistory,
      roofYear,
      occupancy: "Not yet normalized",
      hazardousMaterials: /hazard|chemical|flammable|explosive/i.test(currentText),
      missingDocuments,
      rawApplication: newCaseForm.rawApplication.trim(),
      scheduleNotes: newCaseForm.scheduleNotes.trim(),
      sourceVersion: "Packet v1.0",
      status: "Analysis in progress",
      savedDecision: null,
      decisionRationale: "",
    };
    const freshCase: Submission = {
      ...source,
      analysis: buildRuleAnalysis(source, appData.rules),
    };
    setAppData((current) => ({
      ...current,
      submissions: [freshCase, ...current.submissions],
      selectedId: freshCase.id,
      activeTab: "case",
    }));
    setNewModalOpen(false);
    setNewCaseForm({ insured: "", broker: "", tiv: "", rawApplication: "", scheduleNotes: "" });
    void runAgents(freshCase);
  }

  function exportAuditJson() {
    downloadText(
      "tarnfield-audit-record.json",
      JSON.stringify(appData.auditLog, null, 2),
      "application/json;charset=utf-8",
    );
  }

  function exportAuditCsv() {
    const headers = [
      "Timestamp",
      "Event Type",
      "Submission ID",
      "Insured",
      "Actor",
      "Role",
      "AI Recommendation",
      "Human Decision",
      "Override",
      "Source Version",
      "Rationale",
      "Policy System Sync Status",
    ];
    const rows = appData.auditLog.map((event) =>
      [
        event.timestamp,
        event.eventType,
        event.submissionId,
        event.insured,
        event.actor,
        event.role,
        event.aiRecommendation,
        event.humanDecision,
        event.override ? "Yes" : "No",
        event.sourceVersion,
        event.rationale,
        event.policySyncStatus,
      ]
        .map(csvCell)
        .join(","),
    );
    downloadText("tarnfield-audit-record.csv", [headers.map(csvCell).join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-4 xl:px-8">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Tarnfield Commercial Insurance</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">Tarnfield Underwriting Workbench</h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
              <UserRound className="size-4" aria-hidden="true" /> Acting as
            </span>
            <Select value={appData.actor} onValueChange={(actor) => setAppData((current) => ({ ...current, actor }))}>
              <SelectTrigger aria-label="Acting as" className="w-[230px] rounded-sm bg-background">
                <SelectValue placeholder="Choose a role" />
              </SelectTrigger>
              <SelectContent align="end">
                {ACTORS.map((actor) => (
                  <SelectItem key={actor.name} value={actor.name}>
                    {actor.role} ({actor.name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <nav aria-label="Workbench sections" className="mx-auto flex max-w-[1600px] gap-1 overflow-x-auto px-5 xl:px-8">
          {TAB_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={appData.activeTab === id}
              onClick={() => setAppData((current) => ({ ...current, activeTab: id }))}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition-colors ${
                appData.activeTab === id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1600px] px-5 py-6 xl:px-8 xl:py-8">
        {appData.activeTab === "queue" && (
          <section aria-labelledby="queue-heading" className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <FieldLabel>Commercial property · portfolio intake</FieldLabel>
                <h2 id="queue-heading" className="mt-1 text-2xl font-semibold tracking-tight">Submission Queue</h2>
                <p className="mt-1 text-sm text-muted-foreground">Triage new property risks, conflicts, and authority referrals.</p>
              </div>
              <Button onClick={() => setNewModalOpen(true)} className="rounded-sm">
                <Plus aria-hidden="true" /> New Submission
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Same-Day SLA Target" value="SAME DAY" detail="First response due by close of business" icon={Clock3} />
              <MetricCard label="Active Submissions" value={String(appData.submissions.length)} detail="Across current intake" icon={Activity} />
              <MetricCard label="Flagged Conflicts / Missing" value={String(flaggedCount)} detail="Needs source correction or documents" icon={AlertTriangle} tone={flaggedCount ? "text-status-warn" : "text-primary"} />
              <MetricCard label="Human Overrides Logged" value={String(overrideCount)} detail="Rationale recorded for each override" icon={Gavel} tone={overrideCount ? "text-status-warn" : "text-primary"} />
            </div>

            <section className="border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-4">
                <div>
                  <h3 className="text-sm font-semibold">Incoming submissions</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{filteredSubmissions.length} shown · data stays in this browser</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="relative block">
                    <span className="sr-only">Search submissions</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input
                      value={appData.searchText}
                      onChange={(event) => setAppData((current) => ({ ...current, searchText: event.target.value }))}
                      placeholder="Search insured, broker, ID"
                      className="h-9 w-[240px] border border-input bg-background pl-9 pr-3 text-sm outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    />
                  </label>
                  <Select
                    value={appData.completenessFilter}
                    onValueChange={(completenessFilter) =>
                      setAppData((current) => ({ ...current, completenessFilter: completenessFilter as FilterValue }))
                    }
                  >
                    <SelectTrigger aria-label="Filter by completeness" className="w-[185px] rounded-sm bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {(["All submissions", "Complete", "Data Conflict", "Out of Appetite", "Missing Info"] as const).map((filter) => (
                        <SelectItem key={filter} value={filter}>{filter}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
                  <thead className="bg-muted/50 text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Submission</th>
                      <th className="px-4 py-3 font-semibold">Insured / Broker</th>
                      <th className="px-4 py-3 font-semibold">TIV</th>
                      <th className="px-4 py-3 font-semibold">Packet status</th>
                      <th className="px-4 py-3 font-semibold">Authority tier</th>
                      <th className="px-4 py-3 font-semibold">AI recommendation</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredSubmissions.map((submission) => {
                      const completeness = getCompletenessLabel(submission, appData.rules);
                      return (
                        <tr key={submission.id} className="align-middle hover:bg-muted/25">
                          <td className="whitespace-nowrap px-4 py-4">
                            <button type="button" className="font-semibold text-primary underline-offset-4 hover:underline" onClick={() => openCase(submission.id)}>
                              {submission.id}
                            </button>
                            <p className="mt-1 text-[11px] text-muted-foreground">{submission.sourceVersion}</p>
                          </td>
                          <td className="min-w-[220px] px-4 py-4">
                            <p className="font-semibold text-foreground">{submission.insured}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{submission.broker}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 font-medium">{shortMoney(submission.tiv)}</td>
                          <td className="px-4 py-4"><StatusBadge>{completeness}</StatusBadge></td>
                          <td className="whitespace-nowrap px-4 py-4 text-xs font-medium">{getAuthorityLabel(submission, appData.rules)}</td>
                          <td className="max-w-[230px] px-4 py-4"><StatusBadge>{submission.analysis.recommendation}</StatusBadge></td>
                          <td className="whitespace-nowrap px-4 py-4 text-xs text-muted-foreground">{submission.status}</td>
                          <td className="px-4 py-4 text-right">
                            <Button variant="outline" size="sm" className="rounded-sm" onClick={() => openCase(submission.id)}>
                              Open <ArrowRight aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredSubmissions.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-12 text-center text-sm text-muted-foreground">No submissions match these filters.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <ShieldCheck className="size-4 text-status-good" aria-hidden="true" />
                Case data and decisions are stored locally in this browser; no central case repository is connected.
              </div>
            </section>
          </section>
        )}

        {appData.activeTab === "case" && (
          <section aria-labelledby="case-heading" className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <button type="button" className="mb-2 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setAppData((current) => ({ ...current, activeTab: "queue" }))}>
                  <ArrowRight className="size-3 rotate-180" aria-hidden="true" /> Back to queue
                </button>
                <FieldLabel>Case review · {selectedCase?.id ?? "No case selected"}</FieldLabel>
                <h2 id="case-heading" className="mt-1 text-2xl font-semibold tracking-tight">{selectedCase?.insured ?? "Select a submission"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{selectedCase ? `${selectedCase.broker} · ${shortMoney(selectedCase.tiv)} total insured value · ${selectedCase.sourceVersion}` : "Open a submission from the queue to begin review."}</p>
              </div>
              {selectedCase && (
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge>{getCompletenessLabel(selectedCase, appData.rules)}</StatusBadge>
                  <Button variant="outline" className="rounded-sm" disabled={pendingAiId === selectedCase.id} onClick={() => void runAgents(selectedCase)}>
                    {pendingAiId === selectedCase.id ? <Activity className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                    {pendingAiId === selectedCase.id ? "Running agents…" : "Run AI Agents"}
                  </Button>
                </div>
              )}
            </div>

            {selectedCase ? (
              <div className="grid items-start gap-5 2xl:grid-cols-[minmax(0,1.05fr)_minmax(480px,0.95fr)]">
                <section className="space-y-4 border border-border bg-card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="flex items-start gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center border border-border bg-muted/60 text-primary"><FileText className="size-4" aria-hidden="true" /></span>
                      <div>
                        <FieldLabel>Source packet</FieldLabel>
                        <h3 className="mt-1 text-base font-semibold">Source Packet & Data Comparison</h3>
                      </div>
                    </div>
                    <StatusBadge>{selectedCase.sourceVersion}</StatusBadge>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                          <th className="py-2 pr-3 font-semibold">Field</th>
                          <th className="px-3 py-2 font-semibold">Application form</th>
                          <th className="px-3 py-2 font-semibold">Property schedule</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        <tr>
                          <th className="py-3 pr-3 font-medium text-muted-foreground">Building value</th>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.formBuildingValue !== null && selectedCase.scheduleBuildingValue !== null && selectedCase.formBuildingValue !== selectedCase.scheduleBuildingValue ? "conflict" : selectedCase.formBuildingValue === null ? "missing" : "normal"}>{selectedCase.formBuildingValue === null ? "Not found" : shortMoney(selectedCase.formBuildingValue)}</ComparisonValue></td>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.formBuildingValue !== null && selectedCase.scheduleBuildingValue !== null && selectedCase.formBuildingValue !== selectedCase.scheduleBuildingValue ? "conflict" : selectedCase.scheduleBuildingValue === null ? "missing" : "normal"}>{selectedCase.scheduleBuildingValue === null ? "Not found" : shortMoney(selectedCase.scheduleBuildingValue)}</ComparisonValue></td>
                        </tr>
                        <tr>
                          <th className="py-3 pr-3 font-medium text-muted-foreground">Total insured value</th>
                          <td className="px-3 py-3"><ComparisonValue>{shortMoney(selectedCase.tiv)}</ComparisonValue></td>
                          <td className="px-3 py-3"><ComparisonValue>{shortMoney(selectedCase.tiv)}</ComparisonValue></td>
                        </tr>
                        <tr>
                          <th className="py-3 pr-3 font-medium text-muted-foreground">5-year claims</th>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.claimHistory ? "normal" : "missing"}>{selectedCase.claimHistory ?? "Not provided"}</ComparisonValue></td>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.claimHistory ? "normal" : "missing"}>{selectedCase.claimHistory ? "See application / loss runs" : "Loss runs missing"}</ComparisonValue></td>
                        </tr>
                        <tr>
                          <th className="py-3 pr-3 font-medium text-muted-foreground">Roof year</th>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.roofYear === null ? "missing" : "normal"}>{selectedCase.roofYear ?? "Not provided"}</ComparisonValue></td>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.roofYear === null ? "missing" : "normal"}>{selectedCase.roofYear ?? "Not provided"}</ComparisonValue></td>
                        </tr>
                        <tr>
                          <th className="py-3 pr-3 font-medium text-muted-foreground">Occupancy</th>
                          <td className="px-3 py-3"><ComparisonValue>{selectedCase.occupancy}</ComparisonValue></td>
                          <td className="px-3 py-3"><ComparisonValue>{selectedCase.occupancy}</ComparisonValue></td>
                        </tr>
                        <tr>
                          <th className="py-3 pr-3 font-medium text-muted-foreground">Hazardous materials</th>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.hazardousMaterials ? "conflict" : "normal"}>{selectedCase.hazardousMaterials ? "Declared" : "Not declared"}</ComparisonValue></td>
                          <td className="px-3 py-3"><ComparisonValue tone={selectedCase.hazardousMaterials ? "conflict" : "normal"}>{selectedCase.hazardousMaterials ? "Present in schedule" : "Not noted"}</ComparisonValue></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {selectedCase.analysis.conflicts.length > 0 && (
                    <div className="flex items-start gap-2 border border-status-danger/30 bg-status-danger-bg px-3 py-3 text-xs text-status-danger">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <div><p className="font-semibold">Source conflict detected</p><p className="mt-1">{selectedCase.analysis.conflicts.join(" ")}</p></div>
                    </div>
                  )}
                  {selectedCase.analysis.missingDocuments.length > 0 && (
                    <div className="flex items-start gap-2 border border-status-warn/30 bg-status-warn-bg px-3 py-3 text-xs text-status-warn">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <div><p className="font-semibold">Missing information</p><p className="mt-1">{selectedCase.analysis.missingDocuments.join(" · ")}</p></div>
                    </div>
                  )}

                  <div className="grid gap-3 lg:grid-cols-2">
                    <SourceText title="Raw application / broker email" text={selectedCase.rawApplication} />
                    <SourceText title="Property schedule notes" text={selectedCase.scheduleNotes} />
                  </div>
                </section>

                <section className="space-y-4" aria-labelledby="agent-heading">
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <FieldLabel>First-read is decision support only</FieldLabel>
                      <h3 id="agent-heading" className="mt-1 text-base font-semibold">AI Agent First-Read & Human Decision</h3>
                    </div>
                    <StatusBadge>{selectedCase.analysis.engine === "gateway" ? "Gateway analysis" : "Rules preview"}</StatusBadge>
                  </div>

                  {analysisError?.id === selectedCase.id && (
                    <div role="alert" className="flex items-start gap-2 border border-status-danger/30 bg-status-danger-bg px-3 py-3 text-sm text-status-danger">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <p>{analysisError.message}</p>
                    </div>
                  )}
                  {selectedCase.analysis.notice && (
                    <div className="border border-status-warn/30 bg-status-warn-bg px-3 py-2 text-xs text-status-warn">{selectedCase.analysis.notice}</div>
                  )}

                  <AgentCard icon={ClipboardCheck} eyebrow="Agent 01 · packet review" title="Intake & Completeness Agent">
                    <ul className="space-y-2 text-xs leading-5 text-muted-foreground">
                      {selectedCase.analysis.intakeFindings.map((finding) => <li key={finding} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" /><span>{finding}</span></li>)}
                    </ul>
                    {selectedCase.analysis.missingDocuments.length > 0 && <p className="border-l-2 border-status-warn pl-3 text-xs text-foreground">Outstanding: {selectedCase.analysis.missingDocuments.join(" · ")}</p>}
                  </AgentCard>

                  <AgentCard icon={ShieldCheck} eyebrow="Agent 02 · appetite & authority" title="Appetite & Authority Agent">
                    <div className="flex flex-wrap items-center gap-2"><StatusBadge>{selectedCase.analysis.recommendation}</StatusBadge><span className="text-xs text-muted-foreground">{getAuthorityLabel(selectedCase, appData.rules)}</span></div>
                    <p className="text-xs leading-5 text-foreground">{selectedCase.analysis.appetiteAuthorityFinding}</p>
                    <p className="border-l-2 border-primary/40 pl-3 text-xs leading-5 text-muted-foreground">{selectedCase.analysis.recommendationNote}</p>
                    <div className="space-y-1 border-t border-border pt-3">
                      <FieldLabel>Source citations</FieldLabel>
                      {selectedCase.analysis.citations.map((citation) => <p key={citation} className="text-[11px] leading-4 text-muted-foreground">{citation}</p>)}
                    </div>
                  </AgentCard>

                  <AgentCard icon={Mail} eyebrow="Agent 03 · broker response" title="Broker Reply Agent">
                    <p className="text-xs text-muted-foreground">Editable same-day first-response draft; review before sending.</p>
                    <Textarea
                      aria-label="Broker reply draft"
                      value={selectedCase.analysis.brokerEmailDraft}
                      onChange={(event) => updateSubmission(selectedCase.id, (current) => ({
                        ...current,
                        analysis: { ...current.analysis, brokerEmailDraft: event.target.value },
                      }))}
                      className="min-h-36 resize-y rounded-sm bg-background text-xs leading-5"
                    />
                  </AgentCard>

                  <section className="border border-border bg-card">
                    <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
                      <div className="flex items-start gap-3">
                        <span className="flex size-8 shrink-0 items-center justify-center border border-border bg-muted/60 text-primary"><Gavel className="size-4" aria-hidden="true" /></span>
                        <div><FieldLabel>Recorded to audit log</FieldLabel><h3 className="mt-1 text-sm font-semibold">Human Decision Panel</h3></div>
                      </div>
                      <span className="text-right text-[11px] text-muted-foreground">Acting as<br /><strong className="font-semibold text-foreground">{currentActor.name} · {currentActor.role}</strong></span>
                    </div>
                    <div className="space-y-4 px-4 py-4">
                      <RadioGroup value={decisionDraft} onValueChange={(value) => {
                        if (decisionOptions.some((option) => option.value === value)) setDecisionDraft(value as HumanDecision);
                      }} className="grid gap-2 sm:grid-cols-2">
                        {decisionOptions.map((option) => (
                          <label key={option.value} htmlFor={`decision-${option.value.replaceAll(" ", "-")}`} className={`flex cursor-pointer items-start gap-3 border px-3 py-3 transition-colors ${decisionDraft === option.value ? "border-primary bg-accent/50" : "border-border hover:bg-muted/30"}`}>
                            <RadioGroupItem id={`decision-${option.value.replaceAll(" ", "-")}`} value={option.value} className="mt-0.5" />
                            <span className="min-w-0"><span className="block text-sm font-semibold">{option.label}</span><span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{option.detail}</span></span>
                          </label>
                        ))}
                      </RadioGroup>

                      {decisionDraft && decisionDraft !== getHumanDecision(selectedCase.analysis.recommendation) && (
                        <div className="flex items-start gap-2 border border-status-warn/40 bg-status-warn-bg px-3 py-2.5 text-xs text-status-warn">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <p><strong>Override Detected</strong> — Rationale will be flagged for Compliance.</p>
                        </div>
                      )}

                      <label className="block space-y-2">
                        <span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">Decision Rationale <span className="text-status-danger">*</span></span><span className="text-[11px] text-muted-foreground">Required for every decision</span></span>
                        <Textarea
                          aria-label="Decision Rationale"
                          required
                          value={rationaleDraft}
                          onChange={(event) => setRationaleDraft(event.target.value)}
                          placeholder="Document the evidence, authority, and underwriting factors supporting this decision."
                          className="min-h-24 rounded-sm bg-background text-sm"
                        />
                      </label>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <p className="text-[11px] leading-4 text-muted-foreground">Saving creates a new, append-only decision record.</p>
                        <Button disabled={!decisionDraft || !rationaleDraft.trim()} className="rounded-sm" onClick={saveHumanDecision}>
                          <BadgeCheck aria-hidden="true" /> Save Decision
                        </Button>
                      </div>
                    </div>
                  </section>

                  <section className="border border-border bg-card">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                      <div><FieldLabel>Structured JSON POST preview</FieldLabel><h3 className="mt-1 text-sm font-semibold">Policy System Sync</h3></div>
                      <Button variant="outline" size="sm" className="rounded-sm" disabled={!selectedCase.savedDecision} onClick={simulatePolicySync}>
                        <ArrowRight aria-hidden="true" /> Sync to Policy System API
                      </Button>
                    </div>
                    <div className="space-y-3 px-4 py-3">
                      <p className="text-xs text-muted-foreground">Simulation only — no external policy-system request is sent. Save a human decision first.</p>
                      {latestSyncEvent ? (
                        <div className="grid gap-3 lg:grid-cols-2">
                          <JsonPreview title="Simulated request payload" value={latestSyncEvent.policyPayload ?? "{}"} />
                          <JsonPreview title="Simulated API response" value={latestSyncEvent.policyResponse ?? "{}"} />
                        </div>
                      ) : <p className="border border-dashed border-border px-3 py-4 text-xs text-muted-foreground">The response preview appears here after simulation.</p>}
                    </div>
                  </section>
                </section>
              </div>
            ) : (
              <div className="border border-dashed border-border bg-card px-5 py-16 text-center text-sm text-muted-foreground">No submission is selected. Return to the queue and open a case.</div>
            )}
          </section>
        )}

        {appData.activeTab === "audit" && (
          <section aria-labelledby="audit-heading" className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <FieldLabel>Append-only decision history</FieldLabel>
                <h2 id="audit-heading" className="mt-1 text-2xl font-semibold tracking-tight">Audit & Compliance Log</h2>
                <p className="mt-1 text-sm text-muted-foreground">Every saved decision and policy-system simulation remains visible with its source version.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="rounded-sm" onClick={exportAuditJson}><ArrowDownToLine aria-hidden="true" /> Export Audit Record (JSON)</Button>
                <Button variant="outline" className="rounded-sm" onClick={exportAuditCsv}><ArrowDownToLine aria-hidden="true" /> Export CSV</Button>
              </div>
            </div>
            <section className="border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div><h3 className="text-sm font-semibold">Decision and sync events</h3><p className="mt-1 text-xs text-muted-foreground">{appData.auditLog.length} immutable event{appData.auditLog.length === 1 ? "" : "s"} · stored in this browser</p></div>
                <StatusBadge>{`${overrideCount} override${overrideCount === 1 ? "" : "s"}`}</StatusBadge>
              </div>
              {appData.auditLog.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1250px] border-collapse text-left text-xs">
                    <thead className="bg-muted/50 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                      <tr>
                        <th className="px-3 py-3 font-semibold">Timestamp / event</th>
                        <th className="px-3 py-3 font-semibold">Submission</th>
                        <th className="px-3 py-3 font-semibold">Actor & role</th>
                        <th className="px-3 py-3 font-semibold">AI recommendation</th>
                        <th className="px-3 py-3 font-semibold">Human decision</th>
                        <th className="px-3 py-3 font-semibold">Override</th>
                        <th className="px-3 py-3 font-semibold">Source version</th>
                        <th className="px-3 py-3 font-semibold">Rationale</th>
                        <th className="px-3 py-3 font-semibold">Policy sync</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {appData.auditLog.map((event) => (
                        <tr key={event.id} className="align-top hover:bg-muted/25">
                          <td className="whitespace-nowrap px-3 py-3"><p className="font-medium">{formatTimestamp(event.timestamp)}</p><p className="mt-1 text-[10px] text-muted-foreground">{event.eventType}</p></td>
                          <td className="max-w-[190px] px-3 py-3"><p className="font-semibold">{event.submissionId}</p><p className="mt-1 text-muted-foreground">{event.insured}</p></td>
                          <td className="whitespace-nowrap px-3 py-3"><p className="font-medium">{event.actor}</p><p className="mt-1 text-muted-foreground">{event.role}</p></td>
                          <td className="px-3 py-3"><StatusBadge>{event.aiRecommendation}</StatusBadge></td>
                          <td className="whitespace-nowrap px-3 py-3 font-medium">{event.humanDecision}</td>
                          <td className="px-3 py-3">{event.override ? <StatusBadge>Yes</StatusBadge> : <span className="text-muted-foreground">No</span>}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{event.sourceVersion}</td>
                          <td className="max-w-[300px] whitespace-normal px-3 py-3 leading-5 text-muted-foreground">{event.rationale}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{event.policySyncStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex flex-col items-center px-5 py-16 text-center">
                  <History className="size-8 text-muted-foreground" aria-hidden="true" />
                  <h3 className="mt-4 text-sm font-semibold">No decisions recorded yet</h3>
                  <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">Open a case, select a human decision, and enter a rationale. The acting person's name and role will be added to this log.</p>
                  <Button variant="outline" className="mt-4 rounded-sm" onClick={() => setAppData((current) => ({ ...current, activeTab: "queue" }))}>Go to submission queue</Button>
                </div>
              )}
              <div className="flex items-center gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-status-good" aria-hidden="true" />The interface only appends audit events; browser storage is not tamper-proof or centrally managed.</div>
            </section>
          </section>
        )}

        {appData.activeTab === "rules" && (
          <section aria-labelledby="rules-heading" className="space-y-5">
            <div>
              <FieldLabel>Compliance lead workspace</FieldLabel>
              <h2 id="rules-heading" className="mt-1 text-2xl font-semibold tracking-tight">Rules & Governance</h2>
              <p className="mt-1 text-sm text-muted-foreground">Edit the local appetite and authority reference used by the structured first-read.</p>
            </div>
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
              <section className="border border-border bg-card">
                <div className="flex items-start gap-3 border-b border-border px-4 py-4">
                  <span className="flex size-9 items-center justify-center border border-border bg-muted/60 text-primary"><SlidersHorizontal className="size-4" aria-hidden="true" /></span>
                  <div><FieldLabel>Editable rule set</FieldLabel><h3 className="mt-1 text-base font-semibold">Appetite Rules & Authority Thresholds</h3></div>
                </div>
                <div className="space-y-5 px-4 py-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="space-y-2"><span className="block text-sm font-medium">Senior Underwriter referral threshold (TIV, $M)</span><input type="number" min="0.1" step="0.1" value={rulesDraft.seniorReferralThreshold} onChange={(event) => setRulesDraft((current) => ({ ...current, seniorReferralThreshold: Number(event.target.value) }))} className="h-10 w-full border border-input bg-background px-3 text-sm outline-hidden focus-visible:ring-1 focus-visible:ring-ring" /></label>
                    <label className="space-y-2"><span className="block text-sm font-medium">CUO referral threshold (TIV, $M)</span><input type="number" min="0.1" step="0.1" value={rulesDraft.cuoReferralThreshold} onChange={(event) => setRulesDraft((current) => ({ ...current, cuoReferralThreshold: Number(event.target.value) }))} className="h-10 w-full border border-input bg-background px-3 text-sm outline-hidden focus-visible:ring-1 focus-visible:ring-ring" /></label>
                  </div>
                  <div className="divide-y divide-border border-y border-border">
                    <label className="flex cursor-pointer items-start gap-3 py-4"><input type="checkbox" checked={!rulesDraft.hazardousMaterialsInAppetite} onChange={(event) => setRulesDraft((current) => ({ ...current, hazardousMaterialsInAppetite: !event.target.checked }))} className="mt-1 size-4 accent-primary" /><span><span className="block text-sm font-medium">Hazardous materials are out of appetite</span><span className="mt-1 block text-xs text-muted-foreground">When checked, hazardous-material submissions receive a decline recommendation as submitted.</span></span></label>
                    <label className="flex cursor-pointer items-start gap-3 py-4"><input type="checkbox" checked={rulesDraft.appetiteExceptionsRequireReferral} onChange={(event) => setRulesDraft((current) => ({ ...current, appetiteExceptionsRequireReferral: event.target.checked }))} className="mt-1 size-4 accent-primary" /><span><span className="block text-sm font-medium">Any appetite exception requires referral</span><span className="mt-1 block text-xs text-muted-foreground">Exception requests are elevated for authority review; hazardous-material overrides require CUO referral.</span></span></label>
                  </div>
                  {rulesError && <p role="alert" className="text-xs text-status-danger">{rulesError}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">Changes persist in this browser and refresh rule-based recommendations. Run AI Agents again for a new model review.</p>
                    <Button className="rounded-sm" onClick={saveRules}><Check aria-hidden="true" /> Save appetite rules</Button>
                  </div>
                </div>
              </section>

              <section className="space-y-4 border border-border bg-card">
                <div className="flex items-start gap-3 border-b border-border px-4 py-4">
                  <span className="flex size-9 items-center justify-center border border-border bg-muted/60 text-primary"><Bot className="size-4" aria-hidden="true" /></span>
                  <div><FieldLabel>Controls & validation</FieldLabel><h3 className="mt-1 text-base font-semibold">Agent Governance & Testing</h3></div>
                </div>
                <div className="grid gap-0 sm:grid-cols-2">
                  <div className="border-b border-border px-4 py-4 sm:border-r"><FieldLabel>Prompt version</FieldLabel><p className="mt-2 text-xl font-semibold">v1.0</p><p className="mt-1 text-xs text-muted-foreground">Structured source review</p></div>
                  <div className="border-b border-border px-4 py-4"><FieldLabel>Golden submission pass rate</FieldLabel><p className="mt-2 text-xl font-semibold">{goldenPassRate}%</p><p className="mt-1 text-xs text-muted-foreground">{goldenPassCount} of {expectedGoldenRecommendations.length} expected recommendations</p></div>
                </div>
                <div className="space-y-3 px-4 py-4">
                  <div className="flex items-center justify-between gap-3 text-xs"><span className="text-muted-foreground">Change-approval owner</span><span className="font-medium">Not specified in source brief</span></div>
                  <div className="flex items-center justify-between gap-3 text-xs"><span className="text-muted-foreground">Current authority tiers</span><span className="text-right font-medium">≤ ${appData.rules.seniorReferralThreshold}M UW · &gt; ${appData.rules.seniorReferralThreshold}M Senior · &gt; ${appData.rules.cuoReferralThreshold}M CUO</span></div>
                  <div className="flex items-start gap-2 border border-status-info/30 bg-status-info-bg px-3 py-3 text-xs leading-5 text-status-info"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>AI output is advisory. Human decisions require a rationale and are attributed to the selected actor.</span></div>
                </div>
              </section>
            </div>
          </section>
        )}
      </main>

      <footer className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 text-[11px] text-muted-foreground xl:px-8">
        <span>Tarnfield Commercial Insurance · Underwriting operations</span>
        <span className="flex items-center gap-2"><ShieldCheck className="size-3.5" aria-hidden="true" /> Local browser persistence · AI remains advisory</span>
      </footer>

      <Dialog open={newModalOpen} onOpenChange={setNewModalOpen}>
        <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto rounded-sm p-0">
          <DialogHeader className="border-b border-border px-5 py-5 pr-12">
            <FieldLabel>New intake</FieldLabel>
            <DialogTitle className="mt-1 text-xl">Create a submission</DialogTitle>
            <DialogDescription>Paste the broker application and property schedule. The case is saved locally and AI agents run after creation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-5 py-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2"><span className="block text-xs font-semibold">Insured name <span className="text-status-danger">*</span></span><input value={newCaseForm.insured} onChange={(event) => setNewCaseForm((current) => ({ ...current, insured: event.target.value }))} placeholder="Business or property owner" className="h-10 w-full border border-input bg-background px-3 text-sm outline-hidden focus-visible:ring-1 focus-visible:ring-ring" /></label>
              <label className="space-y-2"><span className="block text-xs font-semibold">Broker <span className="text-status-danger">*</span></span><input value={newCaseForm.broker} onChange={(event) => setNewCaseForm((current) => ({ ...current, broker: event.target.value }))} placeholder="Brokerage name" className="h-10 w-full border border-input bg-background px-3 text-sm outline-hidden focus-visible:ring-1 focus-visible:ring-ring" /></label>
            </div>
            <label className="block max-w-[220px] space-y-2"><span className="block text-xs font-semibold">Total insured value (TIV, $M) <span className="text-status-danger">*</span></span><input type="number" min="0.1" step="0.1" value={newCaseForm.tiv} onChange={(event) => setNewCaseForm((current) => ({ ...current, tiv: event.target.value }))} placeholder="e.g. 8.2" className="h-10 w-full border border-input bg-background px-3 text-sm outline-hidden focus-visible:ring-1 focus-visible:ring-ring" /></label>
            <label className="block space-y-2"><span className="block text-xs font-semibold">Raw broker email / application text <span className="text-status-danger">*</span></span><Textarea value={newCaseForm.rawApplication} onChange={(event) => setNewCaseForm((current) => ({ ...current, rawApplication: event.target.value }))} placeholder="Paste the broker email or application narrative…" className="min-h-28 rounded-sm text-sm" /></label>
            <label className="block space-y-2"><span className="block text-xs font-semibold">Property schedule notes <span className="text-status-danger">*</span></span><Textarea value={newCaseForm.scheduleNotes} onChange={(event) => setNewCaseForm((current) => ({ ...current, scheduleNotes: event.target.value }))} placeholder="Paste property values and schedule notes…" className="min-h-28 rounded-sm text-sm" /></label>
            {newCaseError && <p role="alert" className="text-xs text-status-danger">{newCaseError}</p>}
          </div>
          <DialogFooter className="border-t border-border px-5 py-4">
            <Button variant="outline" className="rounded-sm" onClick={() => setNewModalOpen(false)}>Cancel</Button>
            <Button className="rounded-sm" onClick={createNewSubmission}><Sparkles aria-hidden="true" /> Create case & run analysis</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SourceText({ title, text }: { title: string; text: string }) {
  return (
    <section className="min-w-0 border border-border bg-muted/25">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2"><FileText className="size-3.5 text-muted-foreground" aria-hidden="true" /><h4 className="text-[11px] font-semibold">{title}</h4></div>
      <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-words px-3 py-3 font-sans text-[11px] leading-5 text-muted-foreground">{text}</pre>
    </section>
  );
}

function JsonPreview({ title, value }: { title: string; value: string }) {
  return (
    <section className="min-w-0 border border-border bg-muted/25">
      <h4 className="border-b border-border px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{title}</h4>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all px-3 py-3 font-mono text-[10px] leading-4 text-foreground">{value}</pre>
    </section>
  );
}
