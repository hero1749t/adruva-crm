import { useEffect, useState } from "react";
import { Check, Clock } from "lucide-react";
import { computeLeadStageTimer, formatDurationCompact, type LeadTimerInput, type LeadTimerTone } from "@/lib/lead-timer";
import { cn } from "@/lib/utils";

const TEXT_TONE_CLASSES: Record<LeadTimerTone, string> = {
  neutral: "text-muted-foreground",
  emerald: "text-emerald-400 [.light_&]:text-emerald-700",
  amber: "text-amber-400 [.light_&]:text-amber-700",
  red: "text-red-400 [.light_&]:text-red-700 font-semibold",
};

const RING_STROKE_CLASSES: Record<LeadTimerTone, string> = {
  neutral: "stroke-muted-foreground/60",
  emerald: "stroke-emerald-400",
  amber: "stroke-amber-400",
  red: "stroke-red-500",
};

const RING_TEXT_CLASSES: Record<LeadTimerTone, string> = {
  neutral: "text-muted-foreground",
  emerald: "text-emerald-300",
  amber: "text-amber-300",
  red: "text-red-400",
};

interface LeadTimerBadgeProps {
  lead: LeadTimerInput;
  compact?: boolean;
  variant?: "pill" | "ring";
  className?: string;
}

export function LeadTimerBadge({ lead, compact = false, variant = "pill", className }: LeadTimerBadgeProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const timer = computeLeadStageTimer(lead, nowMs);

  useEffect(() => {
    if (timer.schedulerKey === "closed" || timer.schedulerKey === "unassigned") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [timer.schedulerKey]);

  const displayText = compact
    ? timer.remainingMs !== null
      ? timer.isOverdue
        ? `Overdue ${formatDurationCompact(Math.abs(timer.remainingMs))}`
        : `${formatDurationCompact(timer.remainingMs)} left`
      : timer.schedulerKey === "followup_schedule" && timer.badgeText.includes("Responded")
        ? "Responded"
        : timer.schedulerKey === "followup_schedule"
          ? "Schedule"
          : timer.badgeText
    : timer.badgeText;

  const tooltip = timer.deadlineMs
    ? `${timer.schedulerLabel} · Deadline ${new Date(timer.deadlineMs).toLocaleString("en-IN")}`
    : timer.badgeText;

  // Compute progress fraction for circular ring (24h SLA scale)
  const ringRadius = 8;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const progress = timer.isOverdue
    ? 1
    : timer.remainingMs !== null
      ? Math.max(0.08, Math.min(1, timer.remainingMs / (24 * 3600_000)))
      : 0.35;
  const dashOffset = ringCircumference * (1 - progress);

  if (variant === "ring") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-2 font-mono text-[11.5px] font-medium tabular-nums whitespace-nowrap",
          // Dark mode: sleek circular ring + colored text (matches Concept 1)
          RING_TEXT_CLASSES[timer.tone],
          // Light mode: crisp refined tinted pill badges (calm executive contrast)
          "[.light_&]:rounded-full [.light_&]:border [.light_&]:px-2.5 [.light_&]:py-0.5 [.light_&]:text-[11px] [.light_&]:font-medium",
          timer.tone === "emerald" && "[.light_&]:bg-emerald-50 [.light_&]:text-emerald-700 [.light_&]:border-emerald-200",
          timer.tone === "amber" && "[.light_&]:bg-amber-50 [.light_&]:text-amber-700 [.light_&]:border-amber-200",
          timer.tone === "red" && "[.light_&]:bg-red-50 [.light_&]:text-red-700 [.light_&]:border-red-200",
          timer.tone === "neutral" && "[.light_&]:bg-slate-100 [.light_&]:text-slate-600 [.light_&]:border-slate-200",
          className
        )}
        title={tooltip}
      >
        {timer.schedulerKey === "closed" && timer.tone === "emerald" ? (
          <span className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 [.light_&]:hidden">
            <Check className="h-3 w-3 stroke-[2.5]" />
          </span>
        ) : timer.schedulerKey === "unassigned" || timer.schedulerKey === "closed" ? (
          <Clock className="h-3.5 w-3.5 shrink-0 opacity-70 [.light_&]:hidden" />
        ) : (
          <svg className="h-[20px] w-[20px] shrink-0 -rotate-90 [.light_&]:hidden" viewBox="0 0 22 22" aria-hidden="true">
            <circle cx="11" cy="11" r={ringRadius} fill="none" strokeWidth="2.2" className="stroke-border/80" />
            <circle
              cx="11"
              cy="11"
              r={ringRadius}
              fill="none"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={dashOffset}
              className={RING_STROKE_CLASSES[timer.tone]}
            />
          </svg>
        )}
        <span>{displayText}</span>
      </span>
    );
  }

  if (compact && timer.schedulerKey === "unassigned") {
    return (
      <span
        className={cn("inline-flex items-center font-sans text-xs text-muted-foreground/60", className)}
        title="Assign a rep to start the 24h Accept SLA countdown"
      >
        —
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-sans font-medium tabular-nums whitespace-nowrap",
        compact ? "text-[12px]" : "text-xs",
        TEXT_TONE_CLASSES[timer.tone],
        className
      )}
      title={tooltip}
    >
      <Clock className={cn(compact ? "h-3.5 w-3.5" : "h-4 w-4", "shrink-0")} />
      {displayText}
    </span>
  );
}
