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
import { cn } from "@/lib/utils";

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
  const canSubmit =
    !submitMutation.isPending &&
    (!needsScreenshots || files.length > 0) &&
    (!isScheduleRequired || Boolean(followupAt));

  const applyPreset = (daysAhead: number, hour = 11) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(hour, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    setFollowupAt(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-[500px] gap-4 p-5" onClick={(e) => e.stopPropagation()}>
        <DialogHeader className="space-y-1.5">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                needsScreenshots
                  ? "border-primary/25 bg-primary/10 text-primary"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-500"
              )}
            >
              {needsScreenshots ? (
                <ImagePlus className="h-4.5 w-4.5" />
              ) : (
                <CalendarClock className="h-4.5 w-4.5" />
              )}
            </span>
            <div className="min-w-0 flex-1 pr-6">
              <DialogTitle className="font-display text-base font-semibold leading-snug text-foreground">
                {mode === "outreach"
                  ? "Outreach Evidence → Contacted"
                  : mode === "response"
                    ? "Verify Response → In Progress"
                    : "Schedule Follow-up"}
              </DialogTitle>
              {lead?.name && (
                <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
                  {lead.name}
                </p>
              )}
            </div>
          </div>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            {mode === "outreach"
              ? "Attach 1 to 5 outreach screenshot(s) (≤ 8 MB each) and set the next follow-up while awaiting response."
              : mode === "response"
                ? "Attach screenshot proof (≤ 8 MB each) showing the lead replied before moving to In Progress."
                : "Set the next follow-up date & time while this lead stays in follow-up."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {needsScreenshots && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                  {mode === "outreach" ? "Outreach Screenshots" : "Response Screenshots"}{" "}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    ({files.length}/{MAX_EVIDENCE_IMAGES})
                  </span>
                </span>
                <span className="text-[11px] text-muted-foreground">PNG, JPG, WEBP · ≤ 8 MB</span>
              </div>

              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFilePick(e.dataTransfer.files);
                }}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-4 py-5 text-center transition-colors hover:border-primary/60 hover:bg-primary/5"
              >
                <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <UploadCloud className="h-4.5 w-4.5" />
                </span>
                <span className="text-xs font-medium text-foreground">
                  Click or drag screenshots here
                </span>
                <span className="mt-0.5 text-[11px] text-muted-foreground">
                  Up to {MAX_EVIDENCE_IMAGES} images · Max 8 MB each
                </span>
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
                <div className="max-h-32 space-y-1.5 overflow-y-auto pr-0.5">
                  {files.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/25 px-3 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-foreground">{f.name}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[10px] text-muted-foreground">{formatFileSize(f.size)}</span>
                        <button
                          type="button"
                          onClick={() => removeFile(idx)}
                          className="rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          aria-label={`Remove ${f.name}`}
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

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-foreground">
                {mode === "response" ? "Next Follow-up Schedule" : "Schedule Next Follow-up"}{" "}
                {isScheduleRequired ? (
                  <span className="text-destructive">*</span>
                ) : (
                  <span className="font-normal text-muted-foreground">(optional)</span>
                )}
              </label>
              {mode === "response" && followupAt && (
                <button
                  type="button"
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                  onClick={() => setFollowupAt("")}
                >
                  Clear
                </button>
              )}
            </div>
            <Input
              type="datetime-local"
              value={followupAt}
              onChange={(e) => setFollowupAt(e.target.value)}
              className="h-9 border-border bg-muted/25 font-mono text-xs focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-primary/40 [color-scheme:dark] [.light_&]:[color-scheme:light]"
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset(1, 11)}
                className="rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
              >
                Tomorrow 11 AM
              </button>
              <button
                type="button"
                onClick={() => applyPreset(2, 11)}
                className="rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
              >
                In 2 days
              </button>
              <button
                type="button"
                onClick={() => applyPreset(7, 11)}
                className="rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
              >
                Next week
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">
              Follow-up / Call Notes{" "}
              <span className="font-normal text-muted-foreground">(optional)</span>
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
              className="resize-none border-border bg-muted/25 text-xs focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-primary/40"
            />
          </div>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[11px] text-muted-foreground">
            {needsScreenshots && files.length === 0
              ? "Attach at least 1 screenshot to continue"
              : isScheduleRequired && !followupAt
                ? "Pick a follow-up date & time"
                : null}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => submitMutation.mutate()}
              disabled={!canSubmit}
              className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-500 disabled:bg-emerald-600/40 disabled:text-white/75 disabled:opacity-100"
            >
              {submitMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {mode === "outreach"
                ? "Save & Mark Contacted"
                : mode === "response"
                  ? "Verify → In Progress"
                  : "Save Schedule"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
