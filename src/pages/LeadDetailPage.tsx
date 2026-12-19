import { useState } from "react";
import { logActivity } from "@/hooks/useActivityLog";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { notifyLeadAssigned } from "@/lib/email-notifications";
import { notifyLeadAssignmentInApp } from "@/lib/in-app-notifications";
import { executeAutomationRules } from "@/lib/automation-engine";
import { sendStatusEmail } from "@/lib/send-status-email";
import { CommunicationLog } from "@/components/CommunicationLog";
import { CustomFieldsSection } from "@/components/CustomFieldsSection";
import { LeadPdfAttachments } from "@/components/leads/LeadPdfAttachments";
import { PriorityTierChangeDialog, updateLeadPriorityWithReason } from "@/components/leads/PriorityTierChangeDialog";
import { RejectLeadDialog, rejectLeadsWithCriteria } from "@/components/leads/RejectLeadDialog";
import { MeetingQualificationDialog } from "@/components/leads/MeetingQualificationDialog";
import { LeadLostDialog, markLeadsAsLost } from "@/components/leads/LeadLostDialog";
import { LeadEvidenceDialog, type LeadEvidenceDialogMode } from "@/components/leads/LeadEvidenceDialog";
import { LeadTimerBadge } from "@/components/leads/LeadTimerBadge";
import {
  ArrowLeft, Phone, Mail, Building2, Globe, StickyNote,
  Check, X, Pencil, Calendar, FileText, Loader2, Trash2, CalendarCheck, Link2, Sparkles, ExternalLink, UserX, GitBranch, UserCheck, ClipboardCheck, Clock, ImagePlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  LEAD_STATUS_CONFIG,
  PRIMARY_OFFER_OPTIONS,
  PRIORITY_TIER_MAP,
  PRIORITY_TIER_OPTIONS,
  canUserAcceptOrRejectNewLead,
  getLeadStatusConfig,
  getLeadSubStatusConfig,
  type PriorityTier,
  type RejectionCriterionKey,
} from "@/lib/lead-config";
import { cn } from "@/lib/utils";

const FUNNEL_STAGES = [
  { key: "new_lead", label: "New Lead" },
  { key: "accepted", label: "Accepted" },
  { key: "contacted", label: "Contacted" },
  { key: "in_progress", label: "In Progress" },
  { key: "lead_won", label: "Lead Won" },
  { key: "meeting", label: "Meeting" },
  { key: "client", label: "Client" },
] as const;

function getCurrentFunnelStepIndex(lead: {
  status?: string | null;
  moved_to_meeting?: boolean | null;
  converted_client_id?: string | null;
}): number {
  if (lead.converted_client_id) return 6;
  if (lead.moved_to_meeting) return 5;
  if (lead.status === "lead_won") return 4;
  if (lead.status === "in_progress") return 3;
  if (lead.status === "contacted") return 2;
  if (lead.status === "accepted") return 1;
  return 0;
}

function getFunnelEventDisplay(type: string, content: string): { badge: string; Icon: typeof GitBranch } {
  const lower = content.toLowerCase();
  if (lower.includes("converted to client")) return { badge: "Client", Icon: UserCheck };
  if (lower.includes("rejected")) return { badge: "Rejected", Icon: UserX };
  if (type === "meeting" || lower.includes("meeting")) return { badge: "Meeting", Icon: CalendarCheck };
  if (lower.includes("priority")) return { badge: "Priority", Icon: Sparkles };
  if (lower.includes("assigned") || lower.includes("unassigned")) return { badge: "Assigned", Icon: UserCheck };
  if (lower.includes("status") || lower.includes("reopened") || type === "funnel") return { badge: "Stage", Icon: GitBranch };
  if (type === "document") return { badge: "Document", Icon: FileText };
  return { badge: "Funnel", Icon: GitBranch };
}

function invalidateLeadRelatedQueries(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["lead"] });
  queryClient.invalidateQueries({ queryKey: ["leads"] });
  queryClient.invalidateQueries({ queryKey: ["leads-kanban"] });
  queryClient.invalidateQueries({ queryKey: ["meetings"] });
  queryClient.invalidateQueries({ queryKey: ["clients"] });
  queryClient.invalidateQueries({ queryKey: ["tasks"] });
  queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["clients-dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["tasks-dashboard"] });
}

const LeadDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { toast } = useToast();
  const { can, isOwner: permOwner, isAdmin } = usePermissions();
  const isOwnerOrAdmin = permOwner || isAdmin || can("leads", "update");
  const isOwner = permOwner || can("leads", "delete");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pendingTier, setPendingTier] = useState<PriorityTier | null>(null);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [qualDialogMode, setQualDialogMode] = useState<"meeting" | "won" | null>(null);
  const [lostDialogOpen, setLostDialogOpen] = useState(false);
  const [lostDefaultCode, setLostDefaultCode] = useState("below-benchmark");
  const [lostCurrentScore, setLostCurrentScore] = useState<number | null | undefined>(undefined);
  const [evidenceMode, setEvidenceMode] = useState<LeadEvidenceDialogMode | null>(null);

  // Inline edit state
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  // Fetch lead
  const { data: lead, isLoading } = useQuery({
    queryKey: ["lead", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leads")
        .select("*, profiles!leads_assigned_to_fkey(id, name)")
        .eq("id", id!)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  // Fetch all active members for assign dropdown so owner/admin assignees never render blank
  const { data: teamMembers = [] } = useQuery({
    queryKey: ["team-members-assignable"],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, name, role")
        .eq("status", "active")
        .order("name");
      return data || [];
    },
  });

  // Fetch activities
  const { data: activities = [] } = useQuery({
    queryKey: ["lead-activities", id],
    queryFn: async () => {
      const { data } = await supabase
        .from("lead_activities")
        .select("*, profiles!lead_activities_created_by_fkey(name)")
        .eq("lead_id", id!)
        .order("created_at", { ascending: false });
      return data || [];
    },
    enabled: !!id,
  });

  // Update lead mutation
  const updateLead = useMutation({
    mutationFn: async (updates: Record<string, unknown>) => {
      const { error } = await supabase.from("leads").update(updates).eq("id", id!);
      if (error) throw error;
      return updates;
    },
    onSuccess: (_data, updates) => {
      if (updates.status) {
        const oldStatus = lead?.status || "new_lead";
        executeAutomationRules({
          triggerEvent: "lead_status_changed",
          entityId: id!,
          entityData: {
            _entity_type: "lead",
            id: id!,
            name: lead?.name || "",
            email: lead?.email || "",
            status: updates.status as string,
            assigned_to: lead?.assigned_to || null,
            source: lead?.source || null,
          },
          oldData: {
            status: oldStatus,
          },
        });
        logActivity({ entity: "lead", entityId: id!, action: "status_changed", metadata: { name: lead?.name, to: updates.status } });
        void supabase.from("lead_activities").insert({
          lead_id: id!,
          type: "note",
          content: `Status changed from ${getLeadStatusConfig(oldStatus).label} to ${getLeadStatusConfig(updates.status as string).label}`,
          created_by: profile?.id || null,
        }).then(() => {
          queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
        });
        sendStatusEmail({ entity: "lead", entityName: lead?.name || "", oldStatus, newStatus: updates.status as string, assignedTo: lead?.assigned_to });
      } else if ("assigned_to" in updates && updates.assigned_to !== (lead?.assigned_to ?? null)) {
        const nextAssignee = updates.assigned_to as string | null;
        const member = nextAssignee ? teamMembers.find((m) => m.id === nextAssignee) : null;
        const assigneeLabel = member?.name || "Unassigned";
        logActivity({ entity: "lead", entityId: id!, action: "assigned", metadata: { name: lead?.name, to: assigneeLabel } });
        void supabase.from("lead_activities").insert({
          lead_id: id!,
          type: "note",
          content: nextAssignee ? `Assigned to ${assigneeLabel}` : "Lead unassigned",
          created_by: profile?.id || null,
        }).then(() => {
          queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
        });
        if (nextAssignee) {
          notifyLeadAssignmentInApp({
            leadName: lead?.name || "",
            assignedToId: nextAssignee,
            assignedToName: member?.name,
          });
          notifyLeadAssigned({
            leadName: lead?.name || "",
            assignedToId: nextAssignee,
            assignedToName: member?.name,
          });
        }
      } else if (updates.moved_to_meeting) {
        logActivity({ entity: "lead", entityId: id!, action: "moved_to_meeting", metadata: { name: lead?.name } });
        void supabase.from("lead_activities").insert({
          lead_id: id!,
          type: "meeting",
          content: "Lead moved to Meeting tab",
          created_by: profile?.id || null,
        }).then(() => {
          queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
        });
      } else {
        logActivity({ entity: "lead", entityId: id!, action: "updated", metadata: { name: lead?.name } });
      }
      invalidateLeadRelatedQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast({ title: "Lead updated" });
    },
    onError: (err: Error) => {
      toast({ title: "Update failed", description: err.message, variant: "destructive" });
    },
  });

  const priorityMutation = useMutation({
    mutationFn: async (reason: string) => {
      if (!lead || !pendingTier) return;
      await updateLeadPriorityWithReason({
        leadId: lead.id,
        leadName: lead.name,
        fromTier: lead.priority_tier,
        toTier: pendingTier,
        reason,
        userId: profile?.id,
      });
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
      toast({ title: "Priority tier updated" });
      setPendingTier(null);
    },
    onError: (err: Error) => {
      toast({ title: "Priority update failed", description: err.message, variant: "destructive" });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ reasons, notes }: { reasons: RejectionCriterionKey[]; notes: string }) => {
      if (!lead) return;
      await rejectLeadsWithCriteria({
        leadsInfo: [{ id: lead.id, name: lead.name, status: lead.status, assigned_to: lead.assigned_to }],
        reasons,
        notes,
        userId: profile?.id,
      });
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
      queryClient.invalidateQueries({ queryKey: ["rejected-leads"] });
      toast({ title: "Lead marked as Rejected" });
      setRejectDialogOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Reject failed", description: err.message, variant: "destructive" });
    },
  });

  const lostMutation = useMutation({
    mutationFn: async ({ lostCode, notes }: { lostCode: string; notes: string }) => {
      if (!lead) return;
      await markLeadsAsLost({
        leadsInfo: [{ id: lead.id, name: lead.name, status: lead.status, assigned_to: lead.assigned_to }],
        lostCode,
        notes,
        userId: profile?.id,
      });
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
      toast({ title: "Lead marked as Lead Lost" });
      setLostDialogOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Lead Lost update failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteLead = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("leads").update({ is_deleted: true }).eq("id", id!);
      if (error) throw error;
      logActivity({ entity: "lead", entityId: id!, action: "deleted", metadata: { name: lead?.name } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast({ title: "Lead deleted" });
      navigate("/leads");
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const startEdit = (field: string, currentValue: string) => {
    setEditingField(field);
    setEditValue(currentValue || "");
  };

  const saveEdit = () => {
    if (editingField) {
      updateLead.mutate({ [editingField]: editValue || null });
      setEditingField(null);
    }
  };

  const cancelEdit = () => {
    setEditingField(null);
    setEditValue("");
  };

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!lead) {
    // Log blocked access attempt when lead is not found (likely due to RLS)
    if (id && profile?.id) {
      logActivity({
        entity: "security",
        entityId: id,
        action: "access_denied",
        metadata: {
          resource: "lead",
          reason: "lead_not_found_or_unauthorized",
          userRole: profile.role,
        },
      });
    }
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => navigate("/leads")} className="gap-2 text-muted-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to Leads
        </Button>
        <p className="text-center text-muted-foreground">Lead not found</p>
      </div>
    );
  }

  const assignedProfile = (lead as any).profiles;
  const statusConf = getLeadStatusConfig(lead.status);
  const priorityConf = lead.priority_tier && lead.priority_tier in PRIORITY_TIER_MAP
    ? PRIORITY_TIER_MAP[lead.priority_tier as PriorityTier]
    : null;
  const isAssignedLeadMember = lead.assigned_to === profile?.id;
  const canManageLead = isOwnerOrAdmin || isAssignedLeadMember;

  const formatExternalHref = (rawUrl: string) =>
    /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;

  const InfoRow = ({
    icon: Icon,
    label,
    field,
    value,
    editable = true,
    isUrl = false,
  }: {
    icon: typeof Phone;
    label: string;
    field: string;
    value: string | null;
    editable?: boolean;
    isUrl?: boolean;
  }) => (
    <div className="group flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/30">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">{label}</p>
        {editingField === field ? (
          <div className="mt-1 flex items-center gap-1.5">
            <Input
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              className="h-7 border-border bg-muted/30 text-sm"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") saveEdit();
                if (e.key === "Escape") cancelEdit();
              }}
            />
            <Button variant="ghost" size="icon" className="h-7 w-7 text-success" onClick={saveEdit}>
              <Check className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={cancelEdit}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            {isUrl && value ? (
              <a
                href={formatExternalHref(value)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline break-all"
              >
                <span>{value}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            ) : (
              <p className="text-sm text-foreground">{value || "—"}</p>
            )}
            {editable && canManageLead && (
              <button
                onClick={() => startEdit(field, value || "")}
                className="opacity-0 transition-opacity group-hover:opacity-100"
              >
                <Pencil className="h-3 w-3 text-muted-foreground hover:text-primary" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <Button variant="ghost" size="sm" onClick={() => navigate("/leads")} className="gap-2 text-muted-foreground self-start">
          <ArrowLeft className="h-4 w-4" /> Back
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl truncate">{lead.name}</h1>
          {lead.company_name && (
            <p className="text-sm text-muted-foreground truncate">{lead.company_name}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          {lead.website_url && (
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <a href={formatExternalHref(lead.website_url)} target="_blank" rel="noopener noreferrer">
                <Globe className="h-3.5 w-3.5" />
                Visit Website
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          )}
          {lead.priority_tier && (
            <span className={cn("rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold", priorityConf?.color || "border-border bg-muted text-muted-foreground")}>
              {lead.priority_tier}
            </span>
          )}
          <span className={`rounded-full px-3 py-1 font-mono text-[10px] font-medium uppercase tracking-wider whitespace-nowrap ${statusConf.color}`}>
            {statusConf.label}
          </span>
          {lead.sub_status && lead.sub_status !== "none" && (
            <span className={cn("rounded-full border px-2.5 py-1 font-mono text-[10px] font-medium", getLeadSubStatusConfig(lead.sub_status).color)}>
              {getLeadSubStatusConfig(lead.sub_status).label}
            </span>
          )}
          <LeadTimerBadge lead={lead} />

          {lead.status === "new_lead" && canUserAcceptOrRejectNewLead(lead, profile?.id).allowed && (
            <Button
              size="sm"
              className="gap-1.5 border border-emerald-500/40 bg-emerald-600 text-white hover:bg-emerald-500"
              disabled={updateLead.isPending}
              onClick={() => updateLead.mutate({ status: "accepted" })}
            >
              <Check className="h-4 w-4" /> Accept Lead
            </Button>
          )}
          {lead.status === "accepted" && canManageLead && (
            <Button
              size="sm"
              className="gap-1.5 bg-sky-600 text-white hover:bg-sky-500"
              onClick={() => setEvidenceMode("outreach")}
            >
              <ImagePlus className="h-4 w-4" /> Upload Outreach Proof → Contacted
            </Button>
          )}
          {lead.status === "contacted" && canManageLead && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20"
                onClick={() => setEvidenceMode("schedule_followup")}
              >
                <Clock className="h-4 w-4" /> Schedule Follow-up
              </Button>
              <Button
                size="sm"
                className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-500"
                onClick={() => setEvidenceMode("response")}
              >
                <ImagePlus className="h-4 w-4" /> Responded → In Progress
              </Button>
            </>
          )}
          {lead.status === "in_progress" && canManageLead && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setEvidenceMode("schedule_followup")}
            >
              <Clock className="h-4 w-4 text-primary" /> Follow-up Timer
            </Button>
          )}

          {lead.status === "lead_won" && (
            lead.moved_to_meeting ? (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => navigate("/meetings")}>
                <CalendarCheck className="h-4 w-4 text-primary" /> In Meeting Tab
              </Button>
            ) : canManageLead ? (
              <Button
                size="sm"
                className="gap-1.5"
                disabled={updateLead.isPending}
                onClick={() => updateLead.mutate({ moved_to_meeting: true, moved_to_meeting_at: new Date().toISOString() })}
              >
                <CalendarCheck className="h-4 w-4" /> Move to Meeting
              </Button>
            ) : null
          )}
          {canManageLead && lead.status !== "rejected" && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-red-500/40 bg-red-500/10 text-red-500 hover:bg-red-500/20 hover:text-red-400"
              disabled={lead.status === "new_lead" && !canUserAcceptOrRejectNewLead(lead, profile?.id).allowed}
              title={
                lead.status === "new_lead" && !canUserAcceptOrRejectNewLead(lead, profile?.id).allowed
                  ? canUserAcceptOrRejectNewLead(lead, profile?.id).reason
                  : undefined
              }
              onClick={() => setRejectDialogOpen(true)}
            >
              <UserX className="h-4 w-4" /> Move to Rejected
            </Button>
          )}
          {isOwner && (
            <Button variant="outline" size="sm" className="gap-2 border-destructive/30 text-destructive hover:bg-destructive/10" onClick={() => setDeleteDialogOpen(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          )}
        </div>
      </div>

      {/* Two-panel layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Left Panel — Lead Info */}
        <div className="space-y-4 lg:col-span-2">
          {/* Status & Assignment Card */}
          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-3 font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
              Status & Assignment
            </h2>
            <div className="space-y-3">
              <div>
                <p className="mb-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Status
                </p>
                <Select
                  value={lead.status}
                  onValueChange={(v) => {
                    if (lead.status === "rejected" || v === lead.status) return;
                    if (v === "rejected") {
                      if (lead.status === "new_lead") {
                        const check = canUserAcceptOrRejectNewLead(lead, profile?.id);
                        if (!check.allowed) {
                          toast({ title: "Cannot reject", description: check.reason, variant: "destructive" });
                          return;
                        }
                      }
                      setRejectDialogOpen(true);
                      return;
                    }
                    if (v === "accepted") {
                      const check = canUserAcceptOrRejectNewLead(lead, profile?.id);
                      if (!check.allowed) {
                        toast({ title: "Cannot accept", description: check.reason, variant: "destructive" });
                        return;
                      }
                    }
                    if (v === "contacted") {
                      if (lead.status !== "accepted") {
                        toast({ title: "Accept lead first", description: "Only Accepted leads can be marked Contacted.", variant: "destructive" });
                        return;
                      }
                      setEvidenceMode("outreach");
                      return;
                    }
                    if (v === "in_progress") {
                      if (lead.status !== "contacted") {
                        toast({ title: "Complete Contacted first", description: "Upload Outreach and Response screenshots before moving to In Progress.", variant: "destructive" });
                        return;
                      }
                      setEvidenceMode("response");
                      return;
                    }
                    if (v === "lead_won") {
                      setQualDialogMode("won");
                      return;
                    }
                    if (v === "lead_lost") {
                      setLostDefaultCode("no-budget");
                      setLostCurrentScore(lead.scorecard_total);
                      setLostDialogOpen(true);
                      return;
                    }
                    updateLead.mutate({ status: v });
                  }}
                  disabled={!canManageLead || lead.status === "rejected"}
                >
                  <SelectTrigger className="h-9 border-border bg-muted/30 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {lead.status === "rejected" && (
                      <SelectItem value="rejected">{LEAD_STATUS_CONFIG.rejected.label}</SelectItem>
                    )}
                    {Object.entries(LEAD_STATUS_CONFIG)
                      .filter(([key]) => key !== "rejected")
                      .map(([key, conf]) => (
                        <SelectItem key={key} value={key}>{conf.label}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {lead.status === "rejected" && (
                  <p className="mt-1 text-[11px] text-orange-400/90">
                    One-way exit: export from Rejected Leads for marketing, clear, and re-import via CSV to re-enter the funnel.
                  </p>
                )}
              </div>
              <div>
                <p className="mb-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Priority Tier
                </p>
                <Select
                  value={lead.priority_tier || "unset"}
                  onValueChange={(v) => {
                    if (v === "unset" || v === lead.priority_tier) return;
                    setPendingTier(v as PriorityTier);
                  }}
                  disabled={!canManageLead}
                >
                  <SelectTrigger className="h-9 border-border bg-muted/30 text-sm">
                    <SelectValue placeholder="Unset" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unset" disabled>Unset</SelectItem>
                    {PRIORITY_TIER_OPTIONS.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <p className="mb-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Assigned To
                </p>
                <Select
                  value={lead.assigned_to || "unassigned"}
                  onValueChange={(v) => updateLead.mutate({ assigned_to: v === "unassigned" ? null : v })}
                  disabled={!isOwnerOrAdmin}
                >
                  <SelectTrigger className="h-9 border-border bg-muted/30 text-sm">
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {teamMembers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {canManageLead && (
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-between text-xs"
                    onClick={() => setQualDialogMode("meeting")}
                  >
                    <span className="flex items-center gap-1.5">
                      <ClipboardCheck className="h-3.5 w-3.5 text-primary" />
                      5-Gate & 21-Pt Qualification
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {lead.scorecard_total ?? 0}/21
                    </span>
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* PDF & Drive Documents */}
          <LeadPdfAttachments
            leadId={lead.id}
            leadName={lead.name}
            status={lead.status}
            priority={lead.priority_tier}
            tags={lead.business_type ? [lead.business_type] : []}
            canEdit={canManageLead}
          />

          {/* Contact Info Card */}
          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-2 font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
              Contact Information
            </h2>
            <div className="space-y-0.5">
              <InfoRow icon={Phone} label="Phone" field="phone" value={lead.phone} />
              <InfoRow icon={Mail} label="Email" field="email" value={lead.email} />
              <InfoRow icon={Building2} label="Company" field="company_name" value={lead.company_name} />
              <InfoRow icon={Globe} label="Website URL" field="website_url" value={lead.website_url} isUrl />
              <InfoRow icon={Link2} label="Source URL" field="source_url" value={lead.source_url} isUrl />
            </div>
          </div>

          {/* Scraping & Sales Review Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                Qualification & Evidence
              </h2>
              {canManageLead && (
                <Button
                  type="button"
                  size="sm"
                  variant={lead.sales_reviewed ? "outline" : "default"}
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() =>
                    updateLead.mutate({
                      sales_reviewed: !lead.sales_reviewed,
                      sales_reviewed_at: !lead.sales_reviewed ? new Date().toISOString() : null,
                    })
                  }
                >
                  <Check className="h-3.5 w-3.5" />
                  {lead.sales_reviewed ? "Sales Verified" : "Mark Sales Verified"}
                </Button>
              )}
            </div>
            <div>
              <p className="mb-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Primary Offer
              </p>
              <Select
                value={lead.primary_offer || "none"}
                onValueChange={(v) => updateLead.mutate({ primary_offer: v === "none" ? null : v })}
                disabled={!canManageLead}
              >
                <SelectTrigger className="h-9 border-border bg-muted/30 text-sm">
                  <SelectValue placeholder="Select Primary Offer" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unset</SelectItem>
                  {PRIMARY_OFFER_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <InfoRow icon={Sparkles} label="Public Trigger" field="public_trigger" value={lead.public_trigger} />
            <InfoRow icon={StickyNote} label="Observations (2 Pain Points)" field="observations" value={lead.observations} />
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-3 font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
              Lead Custom Fields
            </h2>
            <p className="text-sm text-muted-foreground">
              Source, business type, and service interest are now managed from custom fields only.
            </p>
          </div>

          {/* Notes Card */}
          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-2 font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
              Notes
            </h2>
            {editingField === "notes" ? (
              <div className="space-y-2">
                <Textarea
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="min-h-[80px] border-border bg-muted/30 text-sm"
                  autoFocus
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={saveEdit} className="gap-1">
                    <Check className="h-3.5 w-3.5" /> Save
                  </Button>
                  <Button size="sm" variant="outline" onClick={cancelEdit}>Cancel</Button>
                </div>
              </div>
            ) : (
              <div
                className="group cursor-pointer rounded-lg px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted/30"
                onClick={() => canManageLead && startEdit("notes", lead.notes || "")}
              >
                {lead.notes || <span className="text-muted-foreground">No notes yet. Click to add.</span>}
                {canManageLead && (
                  <Pencil className="ml-2 inline h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
                )}
              </div>
            )}
          </div>

          {/* Custom Fields */}
          <CustomFieldsSection entityType="lead" entityId={id!} />
        </div>

        {/* Right Panel — Funnel Activity & Communication Log */}
        <div className="space-y-4 lg:col-span-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-primary" />
                <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                  Funnel Activity
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {lead.sales_reviewed && (
                  <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 font-mono text-[10px] text-success">
                    Sales Verified
                  </span>
                )}
                {lead.meeting_at && (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] text-primary">
                    Meeting: {new Date(lead.meeting_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
                {lead.scorecard_total !== null && lead.scorecard_total !== undefined && (
                  <span className="rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-mono text-[10px] text-foreground">
                    Scorecard: {lead.scorecard_total}/21
                  </span>
                )}
                {lead.status === "rejected" && (
                  <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-2.5 py-0.5 font-mono text-[10px] text-orange-400">
                    Exited: Rejected Leads
                  </span>
                )}
                {lead.status === "lead_lost" && (
                  <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 font-mono text-[10px] text-destructive">
                    Exited: Lead Lost
                  </span>
                )}
              </div>
            </div>

            {/* Visual Funnel Pipeline Progress */}
            {(() => {
              const currentStep = getCurrentFunnelStepIndex(lead);
              const isExited = lead.status === "rejected" || lead.status === "lead_lost";
              return (
                <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {FUNNEL_STAGES.map((stage, idx) => {
                    const isCompleted = !isExited && idx < currentStep;
                    const isCurrent = !isExited && idx === currentStep;
                    return (
                      <div
                        key={stage.key}
                        className={cn(
                          "rounded-lg border px-2.5 py-2 transition-colors",
                          isCurrent
                            ? "border-primary bg-primary/10"
                            : isCompleted
                              ? "border-success/30 bg-success/10"
                              : "border-border bg-muted/20 opacity-70"
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                            Step {idx + 1}
                          </span>
                          {isCurrent && (
                            <span className="font-mono text-[9px] font-semibold uppercase text-primary">Current</span>
                          )}
                          {isCompleted && <Check className="h-3 w-3 text-success" />}
                        </div>
                        <p className={cn("mt-0.5 text-xs font-medium", isCurrent ? "text-primary" : "text-foreground")}>
                          {stage.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* Funnel Stage History */}
            <h3 className="mb-3 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Funnel Stage History
            </h3>
            <div className="space-y-0">
              {(() => {
                const timelineEvents = [
                  ...activities.map((a) => ({
                    id: a.id,
                    type: a.type,
                    content: a.content,
                    created_at: a.created_at,
                    author: (a as any).profiles?.name || "System",
                  })),
                  ...(lead.created_at
                    ? [
                        {
                          id: `created-${lead.id}`,
                          type: "funnel",
                          content: `Lead entered funnel (${getLeadStatusConfig(lead.status).label})`,
                          created_at: lead.created_at,
                          author: "CRM Funnel",
                        },
                      ]
                    : []),
                ];

                return timelineEvents.map((event, idx) => {
                  const { badge, Icon } = getFunnelEventDisplay(event.type, event.content);
                  const isLast = idx === timelineEvents.length - 1;
                  return (
                    <div key={event.id} className="relative flex gap-3 pb-4">
                      {!isLast && (
                        <div className="absolute left-[15px] top-8 h-[calc(100%-16px)] w-px bg-border" />
                      )}
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface">
                        <Icon className="h-3.5 w-3.5 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex items-baseline gap-2">
                          <span className="text-sm font-medium text-foreground">{event.author}</span>
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
                            {badge}
                          </span>
                          <span className="ml-auto text-xs text-muted-foreground">
                            {event.created_at
                              ? new Date(event.created_at).toLocaleString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : ""}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-foreground/80">{event.content}</p>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Communication Log */}
          <CommunicationLog entityType="lead" entityId={id!} />
        </div>
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete lead "{lead?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>This will soft-delete this lead. It can be recovered later if needed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={deleteLead.isPending} onClick={(e) => { e.preventDefault(); deleteLead.mutate(); }}>
              {deleteLead.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PriorityTierChangeDialog
        open={!!pendingTier}
        onOpenChange={(open) => {
          if (!open) setPendingTier(null);
        }}
        leadName={lead.name}
        currentTier={lead.priority_tier}
        targetTier={pendingTier}
        isPending={priorityMutation.isPending}
        onConfirm={async (reason) => {
          await priorityMutation.mutateAsync(reason);
        }}
      />

      <RejectLeadDialog
        open={rejectDialogOpen}
        onOpenChange={setRejectDialogOpen}
        leadName={lead.name}
        isPending={rejectMutation.isPending}
        onConfirm={async (reasons, notes) => {
          await rejectMutation.mutateAsync({ reasons, notes });
        }}
      />

      <MeetingQualificationDialog
        open={qualDialogMode !== null}
        onOpenChange={(open) => {
          if (!open) setQualDialogMode(null);
        }}
        lead={lead}
        mode={qualDialogMode || "meeting"}
        onSaved={() => {
          invalidateLeadRelatedQueries(queryClient);
          queryClient.invalidateQueries({ queryKey: ["lead-activities", id] });
        }}
        onSwitchToLost={(currentScore) => {
          setQualDialogMode(null);
          setLostDefaultCode("below-benchmark");
          setLostCurrentScore(currentScore);
          setLostDialogOpen(true);
        }}
      />

      <LeadLostDialog
        open={lostDialogOpen}
        onOpenChange={setLostDialogOpen}
        leadName={lead.name}
        currentScore={lostCurrentScore}
        defaultCode={lostDefaultCode}
        isPending={lostMutation.isPending}
        onConfirm={async (lostCode, notes) => {
          await lostMutation.mutateAsync({ lostCode, notes });
        }}
      />
      <LeadEvidenceDialog
        open={evidenceMode !== null}
        onOpenChange={(open) => {
          if (!open) setEvidenceMode(null);
        }}
        mode={evidenceMode || "outreach"}
        lead={lead}
      />
    </div>
  );
};

export default LeadDetailPage;
