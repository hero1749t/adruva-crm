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
import { supabase } from "@/integrations/supabase/client";
import { logActivity } from "@/hooks/useActivityLog";
import { PRIORITY_TIER_MAP, type PriorityTier } from "@/lib/lead-config";
import { cn } from "@/lib/utils";
import { ArrowRight, Loader2 } from "lucide-react";

interface PriorityTierChangeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadName: string;
  currentTier: string | null | undefined;
  targetTier: PriorityTier | null;
  onConfirm: (reason: string) => Promise<void> | void;
  isPending?: boolean;
}

export function PriorityTierChangeDialog({
  open,
  onOpenChange,
  leadName,
  currentTier,
  targetTier,
  onConfirm,
  isPending = false,
}: PriorityTierChangeDialogProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setReason("");
      setError("");
    }
  }, [open, targetTier]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Reason is required to change Priority Tier.");
      return;
    }
    setError("");
    await onConfirm(trimmed);
  };

  const fromBadge = currentTier && currentTier in PRIORITY_TIER_MAP
    ? PRIORITY_TIER_MAP[currentTier as PriorityTier]
    : null;
  const toBadge = targetTier ? PRIORITY_TIER_MAP[targetTier] : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-md" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="font-display">Reason for Priority Change</DialogTitle>
          <DialogDescription>
            Changing priority tier for <span className="font-medium text-foreground">{leadName}</span> requires a written reason.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs">
            <span className={cn("rounded-full border px-2 py-0.5 font-mono font-semibold", fromBadge?.color || "border-border bg-muted text-muted-foreground")}>
              {currentTier || "Unset"}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
            <span className={cn("rounded-full border px-2 py-0.5 font-mono font-semibold", toBadge?.color || "border-border bg-muted text-muted-foreground")}>
              {targetTier || "—"}
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Reason <span className="text-destructive">*</span>
            </label>
            <Textarea
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError("");
              }}
              placeholder="Explain why priority tier is changing (e.g. client budget confirmed, founder call scheduled)..."
              className="min-h-[90px] border-border bg-muted/30 text-sm"
              autoFocus
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending || !reason.trim()}>
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Change
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export async function updateLeadPriorityWithReason({
  leadId,
  leadName,
  fromTier,
  toTier,
  reason,
  userId,
}: {
  leadId: string;
  leadName: string;
  fromTier: string | null | undefined;
  toTier: PriorityTier;
  reason: string;
  userId?: string;
}) {
  const { error } = await supabase
    .from("leads")
    .update({ priority_tier: toTier })
    .eq("id", leadId);
  if (error) throw error;

  const fromLabel = fromTier || "Unset";
  await supabase.from("lead_activities").insert({
    lead_id: leadId,
    type: "note",
    content: `Priority changed (${fromLabel} -> ${toTier}): ${reason}`,
    created_by: userId || null,
    metadata: { from: fromLabel, to: toTier, reason },
  });

  logActivity({
    entity: "lead",
    entityId: leadId,
    action: "priority_changed",
    metadata: { name: leadName, from: fromLabel, to: toTier, reason },
  });
}
