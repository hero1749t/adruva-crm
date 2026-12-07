import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { logActivity } from "@/hooks/useActivityLog";
import { sendStatusEmail } from "@/lib/send-status-email";
import { executeAutomationRules } from "@/lib/automation-engine";
import {
  MIN_REJECTION_NOTES_LENGTH,
  MIN_REJECTION_POINTS,
  REJECTION_CRITERIA_MAP,
  REJECTION_CRITERIA_OPTIONS,
  getRejectionPoints,
  type RejectionCriterionKey,
} from "@/lib/lead-config";
import { cn } from "@/lib/utils";
import { AlertTriangle, Loader2 } from "lucide-react";

interface RejectLeadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadName: string;
  leadCount?: number;
  onConfirm: (reasons: RejectionCriterionKey[], notes: string) => Promise<void> | void;
  isPending?: boolean;
}

export function RejectLeadDialog({
  open,
  onOpenChange,
  leadName,
  leadCount = 1,
  onConfirm,
  isPending = false,
}: RejectLeadDialogProps) {
  const [selected, setSelected] = useState<Set<RejectionCriterionKey>>(new Set());
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setSelected(new Set());
      setNotes("");
    }
  }, [open]);

  const toggle = (key: RejectionCriterionKey) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectedList = Array.from(selected);
  const totalPoints = getRejectionPoints(selectedList);
  const trimmedNotesLength = notes.trim().length;
  const pointsValid = totalPoints >= MIN_REJECTION_POINTS;
  const notesValid = trimmedNotesLength >= MIN_REJECTION_NOTES_LENGTH;
  const isValid = pointsValid && notesValid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    await onConfirm(selectedList, notes.trim());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <AlertTriangle className="h-5 w-5 text-orange-400" />
            5-Point Lead Rejection Checklist
          </DialogTitle>
          <DialogDescription>
            {leadCount > 1 ? (
              <>Reach at least <strong>{MIN_REJECTION_POINTS} points</strong> (Fit/Authority = 2 pts; Pain/Budget/Timeline = 1 pt) and enter mandatory notes ({MIN_REJECTION_NOTES_LENGTH}+ chars) to reject <span className="font-medium text-foreground">{leadCount} leads</span>.</>
            ) : (
              <>Reach at least <strong>{MIN_REJECTION_POINTS} points</strong> (Fit/Authority = 2 pts; Pain/Budget/Timeline = 1 pt) and enter mandatory notes ({MIN_REJECTION_NOTES_LENGTH}+ chars) to reject <span className="font-medium text-foreground">{leadName}</span>.</>
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            {REJECTION_CRITERIA_OPTIONS.map((item) => {
              const checked = selected.has(item.key);
              return (
                <label
                  key={item.key}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                    checked
                      ? "border-orange-500/50 bg-orange-500/10"
                      : "border-border bg-muted/20 hover:bg-muted/40"
                  )}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggle(item.key)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{item.label}</span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold",
                          item.points >= 2
                            ? "bg-orange-500/20 text-orange-300"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {item.points} pt{item.points > 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">{item.description}</div>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className={cn("font-medium", pointsValid ? "text-success" : "text-orange-400")}>
              Points: {totalPoints} / 7 {pointsValid ? "(Ready)" : `(Minimum ${MIN_REJECTION_POINTS} pts required)`}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Rejection Notes <span className="text-orange-400">*</span>
              </label>
              <span className={cn("font-mono text-[10px]", notesValid ? "text-success" : "text-orange-400")}>
                {trimmedNotesLength} / {MIN_REJECTION_NOTES_LENGTH} min chars
              </span>
            </div>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={`Enter detailed rejection reason (minimum ${MIN_REJECTION_NOTES_LENGTH} characters)...`}
              className="min-h-[72px] border-border bg-muted/30 text-sm"
              required
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!isValid || isPending}
              className="bg-orange-600 text-white hover:bg-orange-700"
            >
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Reject
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export async function rejectLeadsWithCriteria({
  leadsInfo,
  reasons,
  notes,
  userId,
}: {
  leadsInfo: { id: string; name: string; status: string; assigned_to?: string | null }[];
  reasons: RejectionCriterionKey[];
  notes: string;
  userId?: string;
}) {
  const totalPoints = getRejectionPoints(reasons);
  if (totalPoints < MIN_REJECTION_POINTS) {
    throw new Error(`At least ${MIN_REJECTION_POINTS} rejection points must be selected.`);
  }
  const trimmedNotes = notes.trim();
  if (trimmedNotes.length < MIN_REJECTION_NOTES_LENGTH) {
    throw new Error(`Rejection notes must be at least ${MIN_REJECTION_NOTES_LENGTH} characters.`);
  }

  const ids = leadsInfo.map((l) => l.id);
  const nowIso = new Date().toISOString();

  const { error } = await supabase
    .from("leads")
    .update({
      status: "rejected",
      rejection_reasons: reasons,
      rejection_notes: trimmedNotes,
      rejected_at: nowIso,
      rejected_by: userId || null,
      moved_to_meeting: false,
    })
    .in("id", ids);

  if (error) throw error;

  const reasonLabels = reasons
    .map((r) => {
      const conf = REJECTION_CRITERIA_MAP[r];
      return conf ? `${conf.label} (${conf.points}pt)` : r;
    })
    .join(", ");
  const activityText = `Lead rejected [${reasonLabels} · ${totalPoints} pts] — ${trimmedNotes}`;

  const activities = leadsInfo.map((l) => ({
    lead_id: l.id,
    type: "funnel",
    content: activityText,
    created_by: userId || null,
    metadata: { reasons, points: totalPoints, notes: trimmedNotes },
  }));

  await supabase.from("lead_activities").insert(activities);

  for (const l of leadsInfo) {
    logActivity({
      entity: "lead",
      entityId: l.id,
      action: "status_changed",
      metadata: { name: l.name, from: l.status, to: "rejected", reasons, points: totalPoints, notes: trimmedNotes },
    });
    executeAutomationRules({
      triggerEvent: "lead_status_changed",
      entityId: l.id,
      entityData: {
        _entity_type: "lead",
        id: l.id,
        name: l.name,
        status: "rejected",
        assigned_to: l.assigned_to || null,
      },
      oldData: { status: l.status },
    });
    sendStatusEmail({
      entity: "lead",
      entityName: l.name,
      oldStatus: l.status,
      newStatus: "rejected",
      assignedTo: l.assigned_to || undefined,
    });
  }
}
