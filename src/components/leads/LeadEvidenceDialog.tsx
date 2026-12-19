import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ImagePlus, Loader2, Trash2, UploadCloud } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDriveStatus } from "@/hooks/useDriveStatus";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { sendStatusEmail } from "@/lib/send-status-email";
import { executeAutomationRules } from "@/lib/automation-engine";
import { formatFileSize, uploadCrmDocument } from "@/lib/drive-documents";
import { MAX_EVIDENCE_IMAGES, validateEvidenceFiles } from "@/lib/lead-config";

export type LeadEvidenceDialogMode = "outreach" | "response" | "schedule_followup";

interface LeadEvidenceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: LeadEvidenceDialogMode;
  lead: {
    id: string;
    name: string;
    email?: string | null;
    status: string;
    sub_status?: string | null;
    priority_tier?: string | null;
    assigned_to?: string | null;
    next_followup_at?: string | null;
    followup_notes?: string | null;
  } | null;
  onCompleted?: () => void;
}

function defaultTomorrowLocalInput(): string {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return defaultTomorrowLocalInput();
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return defaultTomorrowLocalInput();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LeadEvidenceDialog({
  open,
  onOpenChange,
  mode,
  lead,
  onCompleted,
}: LeadEvidenceDialogProps) {
  const { profile } = useAuth();
  const { data: driveStatus } = useDriveStatus();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [followupAt, setFollowupAt] = useState(defaultTomorrowLocalInput());
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setFiles([]);
      setFileError(null);
      setFollowupAt(
        mode === "schedule_followup"
          ? toLocalDateTimeInput(lead?.next_followup_at)
          : defaultTomorrowLocalInput()
      );
      setNotes(lead?.followup_notes || "");
    }
  }, [open, mode, lead?.id]);

  const handleFilePick = (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const { valid, errors } = validateEvidenceFiles(Array.from(picked), files.length);
    setFileError(errors.length > 0 ? errors.join(" ") : null);
    if (valid.length > 0) {
      setFiles((prev) => [...prev, ...valid].slice(0, MAX_EVIDENCE_IMAGES));
    }
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setFileError(null);
  };

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!lead) throw new Error("Lead missing");

      if (mode === "outreach") {
        if (files.length < 1) throw new Error("Upload at least 1 outreach screenshot (up to 5 images, max 8 MB each).");
        if (!followupAt) throw new Error("Schedule the initial follow-up date & time.");

        for (const file of files) {
          await uploadCrmDocument({
            file,
            entityType: "lead",
            entityId: lead.id,
            entityName: lead.name,
            leadId: lead.id,
            category: "outreach_evidence",
            status: "contacted",
            priority: lead.priority_tier,
            tags: ["outreach_evidence"],
            uploadedBy: profile?.id || null,
            driveStatus,
          });
        }

        const nextFollowupIso = new Date(followupAt).toISOString();
        const { error } = await supabase
          .from("leads")
          .update({
            status: "contacted" as any,
            sub_status: "not_responded",
            next_followup_at: nextFollowupIso,
            followup_notes: notes.trim() || null,
          })
          .eq("id", lead.id);
        if (error) throw error;

        await supabase.from("lead_activities").insert({
          lead_id: lead.id,
          type: "status",
          content: `Marked Contacted with ${files.length} outreach screenshot(s). Sub-status: Not Responded · Next follow-up: ${new Date(nextFollowupIso).toLocaleString("en-IN")}.`,
          created_by: profile?.id || null,
        });

        logActivity({
          entity: "lead",
          entityId: lead.id,
          action: "marked_contacted",
          metadata: { name: lead.name, screenshots: files.length, next_followup_at: nextFollowupIso },
        });
        sendStatusEmail({ entity: "lead", entityId: lead.id, entityName: lead.name, oldStatus: lead.status, newStatus: "contacted" });
        executeAutomationRules({
          triggerEvent: "lead_status_changed",
          entityId: lead.id,
          entityData: { _entity_type: "lead", id: lead.id, name: lead.name, email: lead.email || "", status: "contacted", assigned_to: lead.assigned_to || "" },
          oldData: { status: lead.status },
        });
        return;
      }

      if (mode === "response") {
        if (files.length < 1) throw new Error("Upload at least 1 response evidence screenshot (max 8 MB each).");

        for (const file of files) {
          await uploadCrmDocument({
            file,
            entityType: "lead",
            entityId: lead.id,
            entityName: lead.name,
            leadId: lead.id,
            category: "response_evidence",
            status: "in_progress",
            priority: lead.priority_tier,
            tags: ["response_evidence"],
            uploadedBy: profile?.id || null,
            driveStatus,
          });
        }

        const nextFollowupIso = followupAt ? new Date(followupAt).toISOString() : null;
        const { error } = await supabase
          .from("leads")
          .update({
            status: "in_progress" as any,
            sub_status: "responded",
            next_followup_at: nextFollowupIso,
            followup_notes: notes.trim() || null,
          })
          .eq("id", lead.id);
        if (error) throw error;

        await supabase.from("lead_activities").insert({
          lead_id: lead.id,
          type: "status",
          content: `Lead Responded with ${files.length} response screenshot(s) and moved to In Progress.`,
          created_by: profile?.id || null,
        });

        logActivity({
          entity: "lead",
          entityId: lead.id,
          action: "lead_responded_in_progress",
          metadata: { name: lead.name, screenshots: files.length },
        });
        sendStatusEmail({ entity: "lead", entityId: lead.id, entityName: lead.name, oldStatus: lead.status, newStatus: "in_progress" });
        executeAutomationRules({
          triggerEvent: "lead_status_changed",
          entityId: lead.id,
          entityData: { _entity_type: "lead", id: lead.id, name: lead.name, email: lead.email || "", status: "in_progress", assigned_to: lead.assigned_to || "" },
          oldData: { status: lead.status },
        });
        return;
      }

      // schedule_followup
      if (!followupAt) throw new Error("Choose a follow-up date & time.");
      const nextFollowupIso = new Date(followupAt).toISOString();
      const { error } = await supabase
        .from("leads")
        .update({
          sub_status: lead.status === "contacted" ? "not_responded" : lead.sub_status || "active_followup",
          next_followup_at: nextFollowupIso,
          followup_notes: notes.trim() || null,
        })
        .eq("id", lead.id);
      if (error) throw error;

      await supabase.from("lead_activities").insert({
        lead_id: lead.id,
        type: "followup",
        content: `Scheduled follow-up for ${new Date(nextFollowupIso).toLocaleString("en-IN")}${notes.trim() ? ` — ${notes.trim()}` : ""}`,
        created_by: profile?.id || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead"] });
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      queryClient.invalidateQueries({ queryKey: ["leads-kanban"] });
      queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["crm-documents"] });
      queryClient.invalidateQueries({ queryKey: ["lead-activities"] });
      toast({
        title:
          mode === "outreach"
            ? "Outreach evidence saved · Marked Contacted"
            : mode === "response"
              ? "Response verified · Moved to In Progress"
              : "Follow-up scheduled",
      });
      onOpenChange(false);
      onCompleted?.();
    },
    onError: (err: Error) => {
      toast({ title: "Action blocked", description: err.message, variant: "destructive" });
    },
  });

  const needsScreenshots = mode === "outreach" || mode === "response";
  const isScheduleRequired = mode === "outreach" || mode === "schedule_followup";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            {needsScreenshots ? (
              <ImagePlus className="h-5 w-5 text-primary" />
            ) : (
              <CalendarClock className="h-5 w-5 text-amber-500" />
            )}
            {mode === "outreach"
              ? `Outreach Evidence · ${lead?.name || "Lead"}`
              : mode === "response"
                ? `Response Evidence → In Progress · ${lead?.name || "Lead"}`
                : `Schedule Follow-up · ${lead?.name || "Lead"}`}
          </DialogTitle>
          <DialogDescription>
            {mode === "outreach"
              ? "Upload 1 to 5 outreach screenshot(s) (max 8 MB per image) and schedule the follow-up while awaiting response."
              : mode === "response"
                ? "Upload screenshot evidence (max 8 MB per image) proving the lead responded before moving to In Progress."
                : "Set the next follow-up date & time while this lead remains in Not Responded / Follow-up."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {needsScreenshots && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono uppercase tracking-wider text-muted-foreground">
                  {mode === "outreach" ? "Outreach Screenshots" : "Response Screenshots"} ({files.length}/{MAX_EVIDENCE_IMAGES})
                </span>
                <span className="text-[11px] text-muted-foreground">Images only · Max 8 MB each</span>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center hover:border-primary/50 hover:bg-primary/5 transition-colors">
                <UploadCloud className="h-6 w-6 text-primary mb-1" />
                <span className="text-xs font-medium text-foreground">
                  Click to attach screenshots (up to {MAX_EVIDENCE_IMAGES} images, ≤ 8 MB each)
                </span>
                <span className="text-[11px] text-muted-foreground">PNG, JPG, WEBP</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleFilePick(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>

              {fileError && <p className="text-xs text-destructive">{fileError}</p>}

              {files.length > 0 && (
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {files.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="flex items-center justify-between rounded-lg border border-border bg-background/70 px-3 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-foreground">{f.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-muted-foreground">{formatFileSize(f.size)}</span>
                        <button
                          type="button"
                          onClick={() => removeFile(idx)}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              {mode === "response" ? "Next Follow-up Schedule (Optional)" : "Schedule Next Follow-up"}{" "}
              {isScheduleRequired && <span className="text-destructive">*</span>}
            </label>
            <Input
              type="datetime-local"
              value={followupAt}
              onChange={(e) => setFollowupAt(e.target.value)}
              className="border-border bg-muted/30 font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Follow-up / Call Notes
            </label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder={
                mode === "outreach"
                  ? "e.g. Sent initial DM/WhatsApp + called, awaiting reply"
                  : mode === "response"
                    ? "e.g. Replied interested in AI Voice agent, asked for deck"
                    : "e.g. Follow-up attempt #2 scheduled"
              }
              className="border-border bg-muted/30 text-sm"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => submitMutation.mutate()}
            disabled={
              submitMutation.isPending ||
              (needsScreenshots && files.length === 0) ||
              (isScheduleRequired && !followupAt)
            }
            className="gap-2"
          >
            {submitMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "outreach"
              ? "Save Evidence & Mark Contacted"
              : mode === "response"
                ? "Verify Response → In Progress"
                : "Save Follow-up Schedule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
