export type LeadStatusKey = "new_lead" | "in_progress" | "lead_won" | "rejected" | "lead_lost";

export type PriorityTier = "A1" | "A2" | "A3" | "B1" | "B2" | "B3" | "C1" | "C2" | "C3";

export type RejectionCriterionKey = "pain" | "fit" | "authority" | "budget" | "timeline";

export const LEAD_STATUS_CONFIG: Record<LeadStatusKey, { label: string; color: string }> = {
  new_lead: { label: "New Lead", color: "bg-muted text-muted-foreground" },
  in_progress: { label: "In Progress", color: "bg-warning/20 text-warning" },
  lead_won: { label: "Lead Won", color: "bg-success/20 text-success" },
  rejected: { label: "Rejected Leads", color: "bg-orange-500/20 text-orange-400" },
  lead_lost: { label: "Lead Lost", color: "bg-destructive/20 text-destructive" },
};

export const LEAD_STATUS_TABS: { key: "all" | LeadStatusKey; label: string }[] = [
  { key: "all", label: "All Leads" },
  { key: "new_lead", label: "New Lead" },
  { key: "in_progress", label: "In Progress" },
  { key: "lead_won", label: "Lead Won" },
  { key: "lead_lost", label: "Lead Lost" },
];

export const PRIORITY_TIER_OPTIONS: {
  value: PriorityTier;
  label: string;
  group: "A" | "B" | "C";
  color: string;
}[] = [
  { value: "A1", label: "A1 — Highest", group: "A", color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" },
  { value: "A2", label: "A2 — High", group: "A", color: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25" },
  { value: "A3", label: "A3 — High-Std", group: "A", color: "bg-teal-500/15 text-teal-300 border-teal-500/25" },
  { value: "B1", label: "B1 — Core Top", group: "B", color: "bg-sky-500/20 text-sky-400 border-sky-500/30" },
  { value: "B2", label: "B2 — Core Mid", group: "B", color: "bg-sky-500/15 text-sky-300 border-sky-500/25" },
  { value: "B3", label: "B3 — Core Base", group: "B", color: "bg-blue-500/15 text-blue-300 border-blue-500/25" },
  { value: "C1", label: "C1 — Scale Top", group: "C", color: "bg-amber-500/20 text-amber-400 border-amber-500/30" },
  { value: "C2", label: "C2 — Scale Mid", group: "C", color: "bg-amber-500/15 text-amber-300 border-amber-500/25" },
  { value: "C3", label: "C3 — Scale Base", group: "C", color: "bg-muted text-muted-foreground border-border" },
];

export const PRIORITY_TIER_MAP: Record<PriorityTier, (typeof PRIORITY_TIER_OPTIONS)[number]> =
  Object.fromEntries(PRIORITY_TIER_OPTIONS.map((t) => [t.value, t])) as Record<
    PriorityTier,
    (typeof PRIORITY_TIER_OPTIONS)[number]
  >;

export const MIN_REJECTION_POINTS = 2;
export const MIN_REJECTION_NOTES_LENGTH = 50;

export const REJECTION_CRITERIA_OPTIONS: {
  key: RejectionCriterionKey;
  label: string;
  description: string;
  points: number;
}[] = [
  { key: "pain", label: "Pain", description: "No clear or buyer-confirmed business pain", points: 1 },
  { key: "fit", label: "Fit", description: "Market, sector, or active service offer mismatch", points: 2 },
  { key: "authority", label: "Authority", description: "No decision-maker or economic buyer access", points: 2 },
  { key: "budget", label: "Budget", description: "Budget missing or below approved pricing range", points: 1 },
  { key: "timeline", label: "Timeline", description: "No active implementation window within 30–90 days", points: 1 },
];

export const REJECTION_CRITERIA_MAP: Record<RejectionCriterionKey, (typeof REJECTION_CRITERIA_OPTIONS)[number]> =
  Object.fromEntries(REJECTION_CRITERIA_OPTIONS.map((c) => [c.key, c])) as Record<
    RejectionCriterionKey,
    (typeof REJECTION_CRITERIA_OPTIONS)[number]
  >;

/** Sum weighted rejection points across selected criteria (Fit & Authority = 2 pts, others = 1 pt). */
export function getRejectionPoints(reasons: RejectionCriterionKey[]): number {
  return reasons.reduce((sum, key) => sum + (REJECTION_CRITERIA_MAP[key]?.points ?? 1), 0);
}

export const SCORECARD_MIN_WON_POINTS = 12;
export const SCORECARD_MAX_POINTS = 21;

export const OFFICIAL_LOST_CODES = [
  { code: "below-benchmark", label: "Below 12/21 Scorecard Benchmark" },
  { code: "no-pain", label: "no-pain — No confirmed buyer pain" },
  { code: "no-budget", label: "no-budget — Budget unavailable / unapproved" },
  { code: "no-timeline", label: "no-timeline — No 30–90 day timeline" },
  { code: "chose-competitor", label: "chose-competitor — Selected competitor" },
  { code: "chose-DIY", label: "chose-DIY — Decided to build in-house" },
  { code: "lost-contact", label: "lost-contact — Unresponsive / ghosted" },
  { code: "fit-miss", label: "fit-miss — ICP or service offer mismatch" },
  { code: "price-objection", label: "price-objection — Pricing rejected" },
  { code: "decision-pushed", label: "decision-pushed — Deferred / paused" },
  { code: "no-decision-maker", label: "no-decision-maker — Blocked before buyer" },
  { code: "parked-market", label: "parked-market — Market / geo hold" },
  { code: "source-restriction", label: "source-restriction — Channel/source limit" },
  { code: "no-capacity", label: "no-capacity — Internal team capacity" },
  { code: "compliance-risk", label: "compliance-risk — Legal / compliance block" },
] as const;

export const PRIMARY_OFFER_OPTIONS = [
  { value: "SV-01", label: "SV-01 — Website Development" },
  { value: "SV-06", label: "SV-06 — AI Agents (Support / WA / Workflow / Voice)" },
  { value: "OG-01", label: "OG-01 — Organic Dominance (SEO + AEO + GEO)" },
  { value: "VA-01", label: "VA-01 — AI Video Asset Vault" },
  { value: "RR-01", label: "RR-01 — Review & Reputation Engine" },
] as const;

export function getLeadGateCount(lead: {
  sql_gate_pain?: boolean | null;
  sql_gate_fit?: boolean | null;
  sql_gate_authority?: boolean | null;
  sql_gate_timeline?: boolean | null;
  sql_gate_budget?: boolean | null;
}): number {
  return [
    lead.sql_gate_pain,
    lead.sql_gate_fit,
    lead.sql_gate_authority,
    lead.sql_gate_timeline,
    lead.sql_gate_budget,
  ].filter(Boolean).length;
}

export function hasPassedWonQualification(lead: {
  sql_gate_pain?: boolean | null;
  sql_gate_fit?: boolean | null;
  sql_gate_authority?: boolean | null;
  sql_gate_timeline?: boolean | null;
  sql_gate_budget?: boolean | null;
  scorecard_total?: number | null;
}): boolean {
  return getLeadGateCount(lead) === 5 && (lead.scorecard_total ?? 0) >= SCORECARD_MIN_WON_POINTS;
}

export function getLeadDateRangeBounds(dateFilter: string): { startDate?: string; endDate?: string } {
  if (dateFilter === "all") return {};
  const now = new Date();
  if (dateFilter === "today") {
    return { startDate: now.toISOString().split("T")[0] };
  }
  if (dateFilter === "yesterday") {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return {
      startDate: yesterday.toISOString().split("T")[0],
      endDate: now.toISOString().split("T")[0],
    };
  }
  if (dateFilter === "this_month") {
    return {
      startDate: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`,
    };
  }
  return {};
}

export function isValidPriorityTier(value: string | null | undefined): value is PriorityTier {
  return !!value && value in PRIORITY_TIER_MAP;
}

export function getLeadStatusConfig(status: string | null | undefined) {
  if (status && status in LEAD_STATUS_CONFIG) {
    return LEAD_STATUS_CONFIG[status as LeadStatusKey];
  }
  return LEAD_STATUS_CONFIG.new_lead;
}
