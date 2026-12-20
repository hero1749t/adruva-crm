export type LeadTimerTone = "neutral" | "emerald" | "amber" | "red";

export interface LeadTimerResult {
  schedulerKey: "unassigned" | "accept_sla" | "outreach_sla" | "followup_schedule" | "in_progress_followup" | "closed";
  schedulerLabel: string;
  badgeText: string;
  tone: LeadTimerTone;
  isOverdue: boolean;
  isDueToday: boolean;
  deadlineMs: number | null;
  remainingMs: number | null;
}

export interface LeadTimerInput {
  status?: string | null;
  sub_status?: string | null;
  assigned_to?: string | null;
  assigned_at?: string | null;
  accepted_at?: string | null;
  contacted_at?: string | null;
  next_followup_at?: string | null;
  stage_sla_deadline_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export const DEFAULT_ACCEPT_SLA_HOURS = 24;
export const DEFAULT_CONTACT_SLA_HOURS = 24;

export function formatDurationCompact(absMs: number): string {
  const totalMins = Math.max(1, Math.floor(absMs / 60000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function parseIsoMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluates which of the 4 independent stage schedulers governs a lead and
 * returns the live countdown/overdue status.
 */
export function computeLeadStageTimer(lead: LeadTimerInput, nowMs: number = Date.now()): LeadTimerResult {
  const status = lead.status || "new_lead";

  if (status === "meeting_booked") {
    return {
      schedulerKey: "closed",
      schedulerLabel: "Meeting Booked",
      badgeText: "Meeting Booked",
      tone: "emerald",
      isOverdue: false,
      isDueToday: false,
      deadlineMs: null,
      remainingMs: null,
    };
  }

  if (status === "lead_won" || status === "lead_lost" || status === "rejected") {
    return {
      schedulerKey: "closed",
      schedulerLabel: "Closed",
      badgeText: status === "lead_won" ? "Won" : status === "rejected" ? "Rejected" : "Lost",
      tone: status === "lead_won" ? "emerald" : "neutral",
      isOverdue: false,
      isDueToday: false,
      deadlineMs: null,
      remainingMs: null,
    };
  }

  // Scheduler 1: New Lead Acceptance SLA (only after assignment)
  if (status === "new_lead") {
    if (!lead.assigned_to) {
      const createdMs = parseIsoMs(lead.created_at);
      const age = createdMs ? formatDurationCompact(Math.max(0, nowMs - createdMs)) : "—";
      return {
        schedulerKey: "unassigned",
        schedulerLabel: "Unassigned",
        badgeText: `Unassigned · ${age}`,
        tone: "neutral",
        isOverdue: false,
        isDueToday: false,
        deadlineMs: null,
        remainingMs: null,
      };
    }

    const baseMs = parseIsoMs(lead.assigned_at) ?? parseIsoMs(lead.created_at) ?? nowMs;
    const deadlineMs = parseIsoMs(lead.stage_sla_deadline_at) ?? baseMs + DEFAULT_ACCEPT_SLA_HOURS * 3600_000;
    return buildCountdownResult("accept_sla", "Accept SLA", deadlineMs, nowMs);
  }

  // Scheduler 2: Accepted -> First Contact Outreach SLA
  if (status === "accepted") {
    const baseMs = parseIsoMs(lead.accepted_at) ?? parseIsoMs(lead.updated_at) ?? nowMs;
    const deadlineMs = parseIsoMs(lead.stage_sla_deadline_at) ?? baseMs + DEFAULT_CONTACT_SLA_HOURS * 3600_000;
    return buildCountdownResult("outreach_sla", "Contact SLA", deadlineMs, nowMs);
  }

  // Scheduler 3: Contacted -> Mandatory Follow-up Scheduler when Not Responded
  if (status === "contacted") {
    if (lead.sub_status === "responded") {
      return {
        schedulerKey: "followup_schedule",
        schedulerLabel: "Responded",
        badgeText: "Responded · Move to In Progress",
        tone: "emerald",
        isOverdue: false,
        isDueToday: false,
        deadlineMs: null,
        remainingMs: null,
      };
    }

    const deadlineMs = parseIsoMs(lead.next_followup_at) ?? parseIsoMs(lead.stage_sla_deadline_at);
    if (!deadlineMs) {
      return {
        schedulerKey: "followup_schedule",
        schedulerLabel: "Follow-up",
        badgeText: "Schedule follow-up",
        tone: "amber",
        isOverdue: false,
        isDueToday: false,
        deadlineMs: null,
        remainingMs: null,
      };
    }
    return buildCountdownResult("followup_schedule", "Follow-up", deadlineMs, nowMs);
  }

  // Scheduler 4: In Progress -> Scheduled Follow-up or 3d/7d Stale Timer
  const scheduledMs = parseIsoMs(lead.next_followup_at) ?? parseIsoMs(lead.stage_sla_deadline_at);
  if (scheduledMs) {
    return buildCountdownResult("in_progress_followup", "Follow-up", scheduledMs, nowMs);
  }

  const updatedMs = parseIsoMs(lead.updated_at) ?? parseIsoMs(lead.created_at) ?? nowMs;
  const idleMs = Math.max(0, nowMs - updatedMs);
  const idleDays = idleMs / 86_400_000;
  const tone: LeadTimerTone = idleDays >= 7 ? "red" : idleDays >= 3 ? "amber" : "emerald";
  return {
    schedulerKey: "in_progress_followup",
    schedulerLabel: "Idle Timer",
    badgeText: `Idle ${formatDurationCompact(idleMs)}`,
    tone,
    isOverdue: idleDays >= 7,
    isDueToday: false,
    deadlineMs: null,
    remainingMs: null,
  };
}

function buildCountdownResult(
  schedulerKey: LeadTimerResult["schedulerKey"],
  schedulerLabel: string,
  deadlineMs: number,
  nowMs: number
): LeadTimerResult {
  const remainingMs = deadlineMs - nowMs;
  const isOverdue = remainingMs <= 0;

  const startOfTomorrow = new Date(nowMs);
  startOfTomorrow.setHours(24, 0, 0, 0);
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const isDueToday = deadlineMs >= startOfToday.getTime() && deadlineMs < startOfTomorrow.getTime();

  let tone: LeadTimerTone = "emerald";
  if (isOverdue) tone = "red";
  else if (remainingMs <= 4 * 3600_000) tone = "amber";

  const badgeText = isOverdue
    ? `${schedulerLabel}: Overdue ${formatDurationCompact(Math.abs(remainingMs))}`
    : `${schedulerLabel}: ${formatDurationCompact(remainingMs)} left`;

  return {
    schedulerKey,
    schedulerLabel,
    badgeText,
    tone,
    isOverdue,
    isDueToday,
    deadlineMs,
    remainingMs,
  };
}
