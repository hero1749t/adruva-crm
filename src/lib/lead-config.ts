export type LeadStatusKey =
  | "new_lead"
  | "accepted"
  | "contacted"
  | "in_progress"
  | "meeting_booked"
  | "lead_won"
  | "rejected"
  | "lead_lost";

export type LeadSubStatusKey =
  | "none"
  | "pending_acceptance"
  | "awaiting_outreach"
  | "not_responded"
  | "responded"
  | "active_followup"
  | "qualified";

export type PriorityTier = "A1" | "A2" | "A3" | "B1" | "B2" | "B3" | "C1" | "C2" | "C3";

export type RejectionCriterionKey = "pain" | "fit" | "authority" | "budget" | "timeline";

export const MAX_EVIDENCE_IMAGES = 5;
export const MAX_EVIDENCE_FILE_BYTES = 8 * 1024 * 1024; // 8 MB

export const LEAD_STATUS_CONFIG: Record<LeadStatusKey, { label: string; color: string }> = {
  new_lead: { label: "New Lead", color: "bg-slate-600/85 text-slate-100 border border-slate-500/40 [.light_&]:bg-slate-700 [.light_&]:text-white [.light_&]:border-slate-700" },
  accepted: { label: "Accepted", color: "bg-emerald-600 text-white border border-emerald-500/50 [.light_&]:bg-emerald-600 [.light_&]:border-emerald-600" },
  contacted: { label: "Contacted", color: "bg-sky-600 text-white border border-sky-500/50 [.light_&]:bg-sky-600 [.light_&]:border-sky-600" },
  in_progress: { label: "In Progress", color: "bg-amber-500 text-zinc-950 border border-amber-400/60 [.light_&]:bg-amber-400 [.light_&]:text-zinc-950 [.light_&]:border-amber-500/70" },
  meeting_booked: { label: "Meeting Booked", color: "bg-indigo-600 text-white border border-indigo-500/50 [.light_&]:bg-indigo-600 [.light_&]:border-indigo-600" },
  lead_won: { label: "Lead Won", color: "bg-green-700 text-white border border-green-500/50 [.light_&]:bg-green-700 [.light_&]:border-green-700" },
  rejected: { label: "Rejected Leads", color: "bg-red-600 text-white border border-red-500/50 [.light_&]:bg-red-600 [.light_&]:border-red-600" },
  lead_lost: { label: "Lead Lost", color: "bg-rose-600 text-white border border-rose-500/50 [.light_&]:bg-rose-600 [.light_&]:border-rose-600" },
};

export const LEAD_SUB_STATUS_CONFIG: Record<LeadSubStatusKey, { label: string; color: string }> = {
  none: { label: "Unassigned", color: "bg-muted/60 text-muted-foreground" },
  pending_acceptance: { label: "Pending Accept", color: "bg-amber-500/10 text-amber-300 [.light_&]:text-amber-700 border border-amber-400/25" },
  awaiting_outreach: { label: "Awaiting Outreach", color: "bg-emerald-500/10 text-emerald-300 [.light_&]:text-emerald-700 border border-emerald-400/25" },
  not_responded: { label: "Not Responded", color: "bg-amber-500/10 text-amber-300 [.light_&]:text-amber-700 border border-amber-400/25" },
  responded: { label: "Responded", color: "bg-emerald-500/10 text-emerald-300 [.light_&]:text-emerald-700 border border-emerald-400/25" },
  active_followup: { label: "Follow-up Active", color: "bg-sky-500/10 text-sky-300 [.light_&]:text-sky-700 border border-sky-400/25" },
  qualified: { label: "Qualified", color: "bg-emerald-500/10 text-emerald-300 [.light_&]:text-emerald-700 border border-emerald-400/25" },
};

export const LEAD_STATUS_TABS: { key: "all" | LeadStatusKey; label: string }[] = [
  { key: "all", label: "All Leads" },
  { key: "new_lead", label: "New Lead" },
  { key: "accepted", label: "Accepted" },
  { key: "contacted", label: "Contacted" },
  { key: "in_progress", label: "In Progress" },
  { key: "meeting_booked", label: "Meeting Booked" },
  { key: "lead_won", label: "Lead Won" },
  { key: "lead_lost", label: "Lead Lost" },
];

export function canUserAcceptOrRejectNewLead(
  lead: { status?: string | null; assigned_to?: string | null },
  currentUserId?: string | null
): { allowed: boolean; reason?: string } {
  if (lead.status !== "new_lead") {
    return { allowed: false, reason: "Lead is already past the New Lead decision stage." };
  }
  if (!lead.assigned_to) {
    return { allowed: false, reason: "Unassigned leads cannot be accepted or rejected. Assign a rep first." };
  }
  if (!currentUserId || lead.assigned_to !== currentUserId) {
    return { allowed: false, reason: "Only the assigned rep can accept or reject this lead." };
  }
  return { allowed: true };
}

export function validateEvidenceFiles(
  files: File[],
  existingCount = 0
): { valid: File[]; errors: string[] } {
  const errors: string[] = [];
  const valid: File[] = [];

  if (existingCount + files.length > MAX_EVIDENCE_IMAGES) {
    errors.push(
      `Maximum ${MAX_EVIDENCE_IMAGES} screenshots allowed (${existingCount} already attached).`
    );
  }

  for (const file of files) {
    if (existingCount + valid.length >= MAX_EVIDENCE_IMAGES) break;
    if (!file.type.startsWith("image/")) {
      errors.push(`${file.name}: only screenshot image files (PNG, JPG, WEBP) are allowed.`);
      continue;
    }
    if (file.size <= 0 || file.size > MAX_EVIDENCE_FILE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      errors.push(`${file.name}: ${sizeMb} MB exceeds the 8 MB per-image limit.`);
      continue;
    }
    valid.push(file);
  }

  return { valid, errors };
}

export function getLeadSubStatusConfig(subStatus: string | null | undefined) {
  if (subStatus && subStatus in LEAD_SUB_STATUS_CONFIG) {
    return LEAD_SUB_STATUS_CONFIG[subStatus as LeadSubStatusKey];
  }
  return LEAD_SUB_STATUS_CONFIG.none;
}

export const PRIORITY_TIER_OPTIONS: {
  value: PriorityTier;
  label: string;
  group: "A" | "B" | "C";
  color: string;
}[] = [
  { value: "A1", label: "A1 — Highest", group: "A", color: "bg-rose-600 text-white border-rose-500 font-bold" },
  { value: "A2", label: "A2 — High", group: "A", color: "bg-orange-500 text-white border-orange-400 font-bold" },
  { value: "A3", label: "A3 — High-Std", group: "A", color: "bg-amber-500 text-zinc-950 border-amber-400 font-bold" },
  { value: "B1", label: "B1 — Core Top", group: "B", color: "bg-blue-600 text-white border-blue-500 font-bold" },
  { value: "B2", label: "B2 — Core Mid", group: "B", color: "bg-sky-600 text-white border-sky-500 font-bold" },
  { value: "B3", label: "B3 — Core Base", group: "B", color: "bg-indigo-600 text-white border-indigo-500 font-bold" },
  { value: "C1", label: "C1 — Scale Top", group: "C", color: "bg-slate-600 text-white border-slate-500 font-bold" },
  { value: "C2", label: "C2 — Scale Mid", group: "C", color: "bg-slate-700 text-slate-200 border-slate-600 font-bold" },
  { value: "C3", label: "C3 — Scale Base", group: "C", color: "bg-muted text-muted-foreground border-border font-bold" },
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

export function canAccessLeadQualification(status: string | null | undefined): {
  unlocked: boolean;
  readOnly: boolean;
  reason?: string;
} {
  if (!status || status === "new_lead" || status === "accepted") {
    return {
      unlocked: false,
      readOnly: true,
      reason: "5-Gate & 21-Point discovery unlocks once the lead responds and enters In Progress.",
    };
  }
  if (status === "contacted") {
    return {
      unlocked: false,
      readOnly: true,
      reason: "Upload response evidence and move to In Progress to complete 5-Gate discovery.",
    };
  }
  return { unlocked: true, readOnly: false };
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
