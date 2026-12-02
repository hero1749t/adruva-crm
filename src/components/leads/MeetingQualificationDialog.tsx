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
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { CheckCircle2, ClipboardCheck, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface MeetingLeadForQual {
  id: string;
  name: string;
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
  onSaved: () => void;
}

const GATES = [
  { key: "sql_gate_pain", label: "1. Pain", desc: "Buyer confirmed pain in discovery" },
  { key: "sql_gate_fit", label: "2. Fit", desc: "Approved market, sector & offer fit" },
  { key: "sql_gate_authority", label: "3. Authority", desc: "Economic buyer involved / confirmed" },
  { key: "sql_gate_timeline", label: "4. Timeline", desc: "Active timeline within 30–90 days" },
  { key: "sql_gate_budget", label: "5. Budget", desc: "Price range & 3rd-party costs acknowledged" },
] as const;

const SCORECARD_FIELDS = [
  { key: "scorecard_pain", label: "Measurable Pain", max: 6 },
  { key: "scorecard_fit", label: "ICP Fit", max: 4 },
  { key: "scorecard_buyer", label: "Buyer Involvement", max: 4 },
  { key: "scorecard_timeline", label: "Timeline", max: 4 },
  { key: "scorecard_budget", label: "Budget", max: 2 },
  { key: "scorecard_competitive", label: "Competitive Pressure", max: 1 },
] as const;

export function MeetingQualificationDialog({
  open,
  onOpenChange,
  lead,
  onSaved,
}: MeetingQualificationDialogProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [gates, setGates] = useState<Record<string, boolean>>({});
  const [scores, setScores] = useState<Record<string, number>>({});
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
      setScores({
        scorecard_pain: lead.scorecard_pain ?? 0,
        scorecard_fit: lead.scorecard_fit ?? 0,
        scorecard_buyer: lead.scorecard_buyer ?? 0,
        scorecard_timeline: lead.scorecard_timeline ?? 0,
        scorecard_budget: lead.scorecard_budget ?? 0,
        scorecard_competitive: lead.scorecard_competitive ?? 0,
      });
      setNeedsOwnerApproval(!!lead.scorecard_needs_owner_approval);
    }
  }, [lead, open]);

  if (!lead) return null;

  const gateCount = Object.values(gates).filter(Boolean).length;
  const totalScore = Object.values(scores).reduce((sum, v) => sum + (Number(v) || 0), 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { error } = await supabase
        .from("leads")
        .update({
          sql_gate_pain: !!gates.sql_gate_pain,
          sql_gate_fit: !!gates.sql_gate_fit,
          sql_gate_authority: !!gates.sql_gate_authority,
          sql_gate_timeline: !!gates.sql_gate_timeline,
          sql_gate_budget: !!gates.sql_gate_budget,
          scorecard_pain: scores.scorecard_pain,
          scorecard_fit: scores.scorecard_fit,
          scorecard_buyer: scores.scorecard_buyer,
          scorecard_timeline: scores.scorecard_timeline,
          scorecard_budget: scores.scorecard_budget,
          scorecard_competitive: scores.scorecard_competitive,
          scorecard_total: totalScore,
          scorecard_needs_owner_approval: needsOwnerApproval,
        })
        .eq("id", lead.id);

      if (error) throw error;

      logActivity({
        entity: "lead",
        entityId: lead.id,
        action: "qualification_updated",
        metadata: { name: lead.name, gatesPassed: gateCount, scorecardTotal: totalScore },
      });

      toast({ title: "Qualification & Scorecard saved", description: `Gates: ${gateCount}/5 · Scorecard: ${totalScore}/21` });
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast({ title: "Failed to save qualification", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-card sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            Discovery Qualification — {lead.name}
          </DialogTitle>
          <DialogDescription>
            Complete the 5 Mandatory Gates and the 21-Point Scorecard after the discovery meeting.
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

          {/* 21-Point Scorecard */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                21-Point Scorecard
              </h3>
              <span
                className={cn(
                  "flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold",
                  totalScore >= 12 ? "bg-success/20 text-success" : "bg-muted text-muted-foreground"
                )}
              >
                {totalScore >= 12 && <CheckCircle2 className="h-3 w-3" />}
                Score: {totalScore} / 21
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {SCORECARD_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1 rounded-lg border border-border bg-muted/20 p-2.5">
                  <label className="block text-xs font-medium text-foreground">
                    {f.label} <span className="text-muted-foreground">(0–{f.max})</span>
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={f.max}
                    value={scores[f.key] ?? 0}
                    onChange={(e) => {
                      const num = Math.max(0, Math.min(f.max, Number(e.target.value) || 0));
                      setScores((prev) => ({ ...prev, [f.key]: num }));
                    }}
                    className="h-8 border-border bg-background text-sm"
                  />
                </div>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              <Checkbox
                checked={needsOwnerApproval}
                onCheckedChange={(v) => setNeedsOwnerApproval(!!v)}
              />
              Flag competitive-pressure scoring / edge exceptions for owner approval
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Qualification
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
