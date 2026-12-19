import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { computeLeadStageTimer, type LeadTimerInput, type LeadTimerTone } from "@/lib/lead-timer";
import { cn } from "@/lib/utils";

const TONE_CLASSES: Record<LeadTimerTone, string> = {
  neutral: "border-border bg-muted/40 text-muted-foreground",
  emerald: "border-emerald-500/30 bg-emerald-500/15 text-emerald-500",
  amber: "border-amber-500/30 bg-amber-500/15 text-amber-500",
  red: "border-red-500/35 bg-red-500/15 text-red-500",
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

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border font-mono font-medium whitespace-nowrap",
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]",
        TONE_CLASSES[timer.tone],
        className
      )}
      title={timer.deadlineMs ? `Deadline: ${new Date(timer.deadlineMs).toLocaleString("en-IN")}` : timer.schedulerLabel}
    >
      <Icon className={cn(compact ? "h-3 w-3" : "h-3.5 w-3.5", "shrink-0")} />
      {timer.badgeText}
    </span>
  );
}
