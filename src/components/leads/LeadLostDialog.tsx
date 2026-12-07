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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { logActivity } from "@/hooks/useActivityLog";
import { sendStatusEmail } from "@/lib/send-status-email";
import { executeAutomationRules } from "@/lib/automation-engine";
import { OFFICIAL_LOST_CODES, SCORECARD_MIN_WON_POINTS } from "@/lib/lead-config";
import { cn } from "@/lib/utils";
import { AlertCircle, Loader2 } from "lucide-react";

const MIN_LOST_NOTES_LENGTH = 10;

interface LeadLostDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadName: string;
  leadCount?: number;
  currentScore?: number | null;
  defaultCode?: string;
  isPending?: boolean;
  onConfirm: (lostCode: string, notes: string) => Promise<void> | void;
}

/** Requires an official SOP lost reason code and explanation before marking leads as Lead Lost. */
export function LeadLostDialog({
  open,
  onOpenChange,
  leadName,
  leadCount = 1,
  currentScore,
  defaultCode = "below-benchmark",
  isPending = false,
  onConfirm,
}: LeadLostDialogProps) {
  const [lostCode, setLostCode] = useState(defaultCode);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setLostCode(defaultCode);
      setNotes("");
    }
  }, [open, defaultCode]);

  const trimmedLength = notes.trim().length;
  const isValid = Boolean(lostCode) && trimmedLength >= MIN_LOST_NOTES_LENGTH;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    await onConfirm(lostCode, notes.trim());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <AlertCircle className="h-5 w-5 text-destructive" />
            Mark Lead Lost — Required SOP Reason
          </DialogTitle>
          <DialogDescription>
            {leadCount > 1 ? (
              <>Select the official SOP lost code and provide a reason for <span className="font-medium text-foreground">{leadCount} leads</span>.</>
            ) : (
              <>Select the official SOP lost code and provide a reason for <span className="font-medium text-foreground">{leadName}</span>.</>
            )}
            {typeof currentScore === "number" && (
              <span className="mt-1 block font-mono text-xs text-muted-foreground">
                Current qualification score: {currentScore}/21 (Won benchmark: {SCORECARD_MIN_WON_POINTS}/21)
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Official Lost Code <span className="text-destructive">*</span>
            </label>
            <Select value={lostCode} onValueChange={setLostCode}>
              <SelectTrigger className="border-border bg-muted/30 text-sm">
                <SelectValue placeholder="Select lost code" />
              </SelectTrigger>
              <SelectContent>
                {OFFICIAL_LOST_CODES.map((item) => (
                  <SelectItem key={item.code} value={item.code}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Loss Reason Details <span className="text-destructive">*</span>
              </label>
              <span className={cn("font-mono text-[10px]", isValid ? "text-success" : "text-destructive")}>
                {trimmedLength} / {MIN_LOST_NOTES_LENGTH} min chars
              </span>
            </div>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Explain why this deal was lost or failed the 12/21 benchmark..."
              className="min-h-[80px] border-border bg-muted/30 text-sm"
              required
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!isValid || isPending}>
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Lead Lost
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export async function markLeadsAsLost({
  leadsInfo,
  lostCode,
  notes,
  userId,
}: {
  leadsInfo: { id: string; name: string; status: string; assigned_to?: string | null }[];
  lostCode: string;
  notes: string;
  userId?: string;
}) {
  const trimmed = notes.trim();
  if (!lostCode || trimmed.length < MIN_LOST_NOTES_LENGTH) {
    throw new Error(`Please select a lost code and enter at least ${MIN_LOST_NOTES_LENGTH} characters.`);
  }

  const ids = leadsInfo.map((l) => l.id);
  const { error } = await supabase
    .from("leads")
    .update({ status: "lead_lost" as any, moved_to_meeting: false })
    .in("id", ids);

  if (error) throw error;

  const codeEntry = OFFICIAL_LOST_CODES.find((c) => c.code === lostCode);
  const codeLabel = codeEntry?.code || lostCode;
  const activityText = `Lead Lost [${codeLabel}] — ${trimmed}`;

  await supabase.from("lead_activities").insert(
    leadsInfo.map((l) => ({
      lead_id: l.id,
      type: "funnel",
      content: activityText,
      created_by: userId || null,
      metadata: { lostCode, notes: trimmed },
    }))
  );

  for (const l of leadsInfo) {
    logActivity({
      entity: "lead",
      entityId: l.id,
      action: "status_changed",
      metadata: { name: l.name, from: l.status, to: "lead_lost", lostCode, notes: trimmed },
    });
    executeAutomationRules({
      triggerEvent: "lead_status_changed",
      entityId: l.id,
      entityData: {
        _entity_type: "lead",
        id: l.id,
        name: l.name,
        status: "lead_lost",
        assigned_to: l.assigned_to || null,
      },
      oldData: { status: l.status },
    });
    sendStatusEmail({
      entity: "lead",
      entityName: l.name,
      oldStatus: l.status,
      newStatus: "lead_lost",
      assignedTo: l.assigned_to || undefined,
    });
  }
}
