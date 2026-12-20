import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { computeLeadStageTimer, type LeadTimerInput, type LeadTimerTone } from "@/lib/lead-timer";
import { cn } from "@/lib/utils";

const TONE_CLASSES: Record<LeadTimerTone, string> = {
  neutral: "border-border bg-muted/40 text-muted-foreground",
  emerald: "border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  amber: "border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400",
  red: "border-red-500/35 bg-red-500/15 text-red-600 dark:text-red-400",
};

const COMPACT_TONE_CLASSES: Record<LeadTimerTone, string> = {
  neutral: "text-muted-foreground",
  emerald: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  red: "text-red-600 dark:text-red-400",
};

interface LeadTimerBadgeProps {
  lead: LeadTimerInput;
  compact?: boolean;
  className?: string;
}

export function LeadTimerBadge({ lead, compact = false, className }: LeadTimerBadgeProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const timer = computeLeadStageTimer(lead, nowMs);

  useEffect(() => {
    if (timer.schedulerKey === "closed" || timer.schedulerKey === "unassigned") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [timer.schedulerKey]);

  const Icon =
    timer.tone === "red"
      ? AlertTriangle
      : timer.schedulerKey === "closed" && timer.tone === "emerald"
        ? CheckCircle2
        : Clock;

  if (compact) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 font-mono text-[11px] font-medium whitespace-nowrap tabular-nums",
          COMPACT_TONE_CLASSES[timer.tone],
          className
        )}
        title={timer.deadlineMs ? `Deadline: ${new Date(timer.deadlineMs).toLocaleString("en-IN")}` : timer.schedulerLabel}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span>{timer.badgeText}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium whitespace-nowrap",
        TONE_CLASSES[timer.tone],
        className
      )}
      title={timer.deadlineMs ? `Deadline: ${new Date(timer.deadlineMs).toLocaleString("en-IN")}` : timer.schedulerLabel}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {timer.badgeText}
    </span>
  );
}
