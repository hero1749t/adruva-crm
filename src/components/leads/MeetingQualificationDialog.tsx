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
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { sendStatusEmail } from "@/lib/send-status-email";
import { notifyLeadWonInApp } from "@/lib/in-app-notifications";
import { executeAutomationRules } from "@/lib/automation-engine";
import { SCORECARD_MAX_POINTS, SCORECARD_MIN_WON_POINTS } from "@/lib/lead-config";
import { CheckCircle2, ClipboardCheck, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface MeetingLeadForQual {
  id: string;
  name: string;
  status?: string | null;
  assigned_to?: string | null;
  sql_gate_pain?: boolean | null;
  sql_gate_fit?: boolean | null;
  sql_gate_authority?: boolean | null;
  sql_gate_timeline?: boolean | null;
  sql_gate_budget?: boolean | null;
  scorecard_pain?: number | null;
  scorecard_fit?: number | null;
  scorecard_buyer?: number | null;
  scorecard_timeline?: number | null;
  scorecard_budget?: number | null;
  scorecard_competitive?: number | null;
  scorecard_needs_owner_approval?: boolean | null;
}

interface MeetingQualificationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: MeetingLeadForQual | null;
  /** "won" enforces 5/5 gates and >= 12/21 before setting status = lead_won. */
  mode?: "meeting" | "won";
  onSaved: (summary?: { gateCount: number; totalScore: number }) => void;
  onSwitchToLost?: (currentScore: number) => void;
}

const GATES = [
  { key: "sql_gate_pain", label: "1. Pain", desc: "Buyer confirmed pain in discovery" },
  { key: "sql_gate_fit", label: "2. Fit", desc: "Approved market, sector & offer fit" },
  { key: "sql_gate_authority", label: "3. Authority", desc: "Economic buyer involved / confirmed" },
  { key: "sql_gate_timeline", label: "4. Timeline", desc: "Active timeline within 30–90 days" },
  { key: "sql_gate_budget", label: "5. Budget", desc: "Price range & 3rd-party costs acknowledged" },
] as const;

/** SOP 21-point rubric: each item is rated 0, 1, or 2 and multiplied by its weight (max 21). */
const SCORECARD_FIELDS = [
  { key: "scorecard_pain", label: "Measurable Pain", weight: 3, maxWeighted: 6, maxRaw: 2 },
  { key: "scorecard_fit", label: "ICP Fit", weight: 2, maxWeighted: 4, maxRaw: 2 },
  { key: "scorecard_buyer", label: "Buyer Involvement", weight: 2, maxWeighted: 4, maxRaw: 2 },
  { key: "scorecard_timeline", label: "Timeline", weight: 2, maxWeighted: 4, maxRaw: 2 },
  { key: "scorecard_budget", label: "Budget", weight: 1, maxWeighted: 2, maxRaw: 2 },
  { key: "scorecard_competitive", label: "Competitive Pressure", weight: 1, maxWeighted: 1, maxRaw: 1 },
] as const;

type ScorecardKey = (typeof SCORECARD_FIELDS)[number]["key"];

function storedScoreToRaw(stored: number | null | undefined, weight: number, maxRaw: number): number {
  const num = Number(stored || 0);
  if (num <= 0) return 0;
  return Math.max(0, Math.min(maxRaw, Math.round(num / weight)));
}

export function MeetingQualificationDialog({
  open,
  onOpenChange,
  lead,
  mode = "meeting",
  onSaved,
  onSwitchToLost,
}: MeetingQualificationDialogProps) {
  const { profile } = useAuth();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [gates, setGates] = useState<Record<string, boolean>>({});
  const [rawRatings, setRawRatings] = useState<Record<ScorecardKey, number>>({
    scorecard_pain: 0,
    scorecard_fit: 0,
    scorecard_buyer: 0,
    scorecard_timeline: 0,
    scorecard_budget: 0,
    scorecard_competitive: 0,
  });
  const [needsOwnerApproval, setNeedsOwnerApproval] = useState(false);

  useEffect(() => {
    if (lead && open) {
      setGates({
        sql_gate_pain: !!lead.sql_gate_pain,
        sql_gate_fit: !!lead.sql_gate_fit,
        sql_gate_authority: !!lead.sql_gate_authority,
        sql_gate_timeline: !!lead.sql_gate_timeline,
        sql_gate_budget: !!lead.sql_gate_budget,
      });
      setRawRatings({
        scorecard_pain: storedScoreToRaw(lead.scorecard_pain, 3, 2),
        scorecard_fit: storedScoreToRaw(lead.scorecard_fit, 2, 2),
        scorecard_buyer: storedScoreToRaw(lead.scorecard_buyer, 2, 2),
        scorecard_timeline: storedScoreToRaw(lead.scorecard_timeline, 2, 2),
        scorecard_budget: storedScoreToRaw(lead.scorecard_budget, 1, 2),
        scorecard_competitive: storedScoreToRaw(lead.scorecard_competitive, 1, 1),
      });
      setNeedsOwnerApproval(!!lead.scorecard_needs_owner_approval);
    }
  }, [lead, open]);

  if (!lead) return null;

  const gateCount = Object.values(gates).filter(Boolean).length;
  const weightedScores: Record<ScorecardKey, number> = {
    scorecard_pain: (rawRatings.scorecard_pain || 0) * 3,
    scorecard_fit: (rawRatings.scorecard_fit || 0) * 2,
    scorecard_buyer: (rawRatings.scorecard_buyer || 0) * 2,
    scorecard_timeline: (rawRatings.scorecard_timeline || 0) * 2,
    scorecard_budget: (rawRatings.scorecard_budget || 0) * 1,
    scorecard_competitive: Math.min(1, (rawRatings.scorecard_competitive || 0) * 1),
  };
  const totalScore = Object.values(weightedScores).reduce((sum, v) => sum + v, 0);
  const meetsWonBenchmark = gateCount === 5 && totalScore >= SCORECARD_MIN_WON_POINTS;
  const requiresWonBenchmark = mode === "won" || lead.status === "lead_won";
  const canSubmit = requiresWonBenchmark ? meetsWonBenchmark : true;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    try {
      const updates: Record<string, unknown> = {
        sql_gate_pain: !!gates.sql_gate_pain,
        sql_gate_fit: !!gates.sql_gate_fit,
        sql_gate_authority: !!gates.sql_gate_authority,
        sql_gate_timeline: !!gates.sql_gate_timeline,
        sql_gate_budget: !!gates.sql_gate_budget,
        scorecard_pain: weightedScores.scorecard_pain,
        scorecard_fit: weightedScores.scorecard_fit,
        scorecard_buyer: weightedScores.scorecard_buyer,
        scorecard_timeline: weightedScores.scorecard_timeline,
        scorecard_budget: weightedScores.scorecard_budget,
        scorecard_competitive: weightedScores.scorecard_competitive,
        scorecard_total: totalScore,
        scorecard_needs_owner_approval: needsOwnerApproval,
      };

      const isNewlyWon = mode === "won" && lead.status !== "lead_won";
      if (mode === "won") {
        updates.status = "lead_won";
      }

      const { error } = await supabase.from("leads").update(updates as any).eq("id", lead.id);
      if (error) throw error;

      if (mode === "won") {
        const oldStatus = lead.status || "in_progress";
        await supabase.from("lead_activities").insert({
          lead_id: lead.id,
          type: "funnel",
          content: `Marked Lead Won (Gates: ${gateCount}/5 · Scorecard: ${totalScore}/${SCORECARD_MAX_POINTS})`,
          created_by: profile?.id || null,
        });
        logActivity({
          entity: "lead",
          entityId: lead.id,
          action: "status_changed",
          metadata: {
            name: lead.name,
            from: oldStatus,
            to: "lead_won",
            gatesPassed: gateCount,
            scorecardTotal: totalScore,
          },
        });
        if (isNewlyWon) {
          executeAutomationRules({
            triggerEvent: "lead_status_changed",
            entityId: lead.id,
            entityData: {
              _entity_type: "lead",
              id: lead.id,
              name: lead.name,
              status: "lead_won",
              assigned_to: lead.assigned_to || null,
            },
            oldData: { status: oldStatus },
          });
          notifyLeadWonInApp({
            leadName: lead.name,
            assignedManagerId: lead.assigned_to,
          });
        }
        sendStatusEmail({
          entity: "lead",
          entityName: lead.name,
          oldStatus,
          newStatus: "lead_won",
          assignedTo: lead.assigned_to || undefined,
        });
        toast({
          title: "Lead marked as Lead Won",
          description: `Qualification passed: ${gateCount}/5 gates · ${totalScore}/${SCORECARD_MAX_POINTS} pts`,
        });
      } else {
        await supabase.from("lead_activities").insert({
          lead_id: lead.id,
          type: "funnel",
          content: `Qualification updated (Gates: ${gateCount}/5 · Scorecard: ${totalScore}/${SCORECARD_MAX_POINTS})`,
          created_by: profile?.id || null,
        });
        logActivity({
          entity: "lead",
          entityId: lead.id,
          action: "qualification_updated",
          metadata: { name: lead.name, gatesPassed: gateCount, scorecardTotal: totalScore },
        });
        toast({
          title: "Qualification & Scorecard saved",
          description: `Gates: ${gateCount}/5 · Scorecard: ${totalScore}/${SCORECARD_MAX_POINTS}`,
        });
      }

      onSaved({ gateCount, totalScore });
      onOpenChange(false);
    } catch (err: any) {
      toast({ title: "Failed to save qualification", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-card sm:max-w-xl" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            {mode === "won" ? `Lead Won Qualification — ${lead.name}` : `5-Gate & 21-Point Qualification — ${lead.name}`}
          </DialogTitle>
          <DialogDescription>
            {requiresWonBenchmark
              ? `All 5 Mandatory Gates and at least ${SCORECARD_MIN_WON_POINTS} / ${SCORECARD_MAX_POINTS} points (0–2 rating × weight) are required to hold Lead Won status.`
              : "Rate each criterion on the 0–2 scale (weighted total out of 21) and verify the 5 Mandatory Gates."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-5">
          {/* 5-Point Gate */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                5 Mandatory Gates
              </h3>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold",
                  gateCount === 5 ? "bg-success/20 text-success" : "bg-warning/20 text-warning"
                )}
              >
                {gateCount} / 5 Passed
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {GATES.map((g) => {
                const checked = !!gates[g.key];
                return (
                  <label
                    key={g.key}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors",
                      checked ? "border-success/40 bg-success/10" : "border-border bg-muted/20"
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => setGates((prev) => ({ ...prev, [g.key]: !!v }))}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-medium text-foreground">{g.label}</div>
                      <div className="text-[11px] text-muted-foreground">{g.desc}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 21-Point Scorecard (0-2 rating * weight) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                21-Point Scorecard (0–2 Scale × Weight)
              </h3>
              <span
                className={cn(
                  "flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold",
                  totalScore >= SCORECARD_MIN_WON_POINTS
                    ? "bg-success/20 text-success"
                    : "bg-warning/20 text-warning"
                )}
              >
                {totalScore >= SCORECARD_MIN_WON_POINTS && <CheckCircle2 className="h-3 w-3" />}
                Score: {totalScore} / {SCORECARD_MAX_POINTS} (Min {SCORECARD_MIN_WON_POINTS})
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {SCORECARD_FIELDS.map((f) => {
                const currentRaw = rawRatings[f.key] ?? 0;
                const currentWeighted = weightedScores[f.key];
                const ratingChoices = f.maxRaw === 1 ? [0, 1] : [0, 1, 2];
                return (
                  <div key={f.key} className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">{f.label}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        ×{f.weight} = {currentWeighted}/{f.maxWeighted}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      {ratingChoices.map((rating) => (
                        <Button
                          key={rating}
                          type="button"
                          size="sm"
                          variant={currentRaw === rating ? "default" : "outline"}
                          className="h-7 flex-1 font-mono text-xs"
                          onClick={() => setRawRatings((prev) => ({ ...prev, [f.key]: rating }))}
                        >
                          {rating}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              <Checkbox
                checked={needsOwnerApproval}
                onCheckedChange={(v) => setNeedsOwnerApproval(!!v)}
              />
              Flag competitive-pressure scoring / edge exceptions for owner approval
            </label>
          </div>

          <DialogFooter className="flex-wrap gap-2">
            {onSwitchToLost && !meetsWonBenchmark && (
              <Button
                type="button"
                variant="outline"
                className="mr-auto border-destructive/40 text-destructive hover:bg-destructive/10"
                disabled={saving}
                onClick={() => onSwitchToLost(totalScore)}
              >
                Below Benchmark — Mark Lead Lost
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !canSubmit}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "won" ? "Confirm Lead Won" : "Save Qualification"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
