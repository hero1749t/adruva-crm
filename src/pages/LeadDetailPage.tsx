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
import { HourglassRingTimer } from "@/components/leads/HourglassRingTimer";
import { CompanyLogoAvatar } from "@/components/leads/BrandSquircleIcons";
import { LeadContactCard } from "@/components/leads/LeadContactCard";
import NewTaskDialog from "@/components/NewTaskDialog";
import { getCategoryLabel, openOrDownloadCrmDocument, type CrmDocumentRow } from "@/lib/drive-documents";
import {
  ArrowLeft, Phone, Mail, Building2, Globe, StickyNote,
  Check, X, Pencil, Calendar, FileText, Loader2, Trash2, CalendarCheck, Link2, Sparkles, ExternalLink, UserX, GitBranch, UserCheck, ClipboardCheck, Clock, ImagePlus, Lock, ListTodo, Plus, History, CheckCircle2, ShieldCheck, Eye,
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
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { computeLeadStageTimer, formatDurationCompact } from "@/lib/lead-timer";
import { useToast } from "@/hooks/use-toast";
import {
  LEAD_STATUS_CONFIG,
  PRIMARY_OFFER_OPTIONS,
  PRIORITY_TIER_MAP,
  PRIORITY_TIER_OPTIONS,
  canAccessLeadQualification,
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
  { key: "meeting_booked", label: "Meeting" },
  { key: "lead_won", label: "Lead Won" },
  { key: "client", label: "Client" },
] as const;

function getCurrentFunnelStepIndex(lead: {
  status?: string | null;
  moved_to_meeting?: boolean | null;
  converted_client_id?: string | null;
}): number {
  if (lead.converted_client_id) return 6;
  if (lead.status === "lead_won") return 5;
  if (lead.status === "meeting_booked" || lead.moved_to_meeting) return 4;
  if (lead.status === "in_progress") return 3;
  if (lead.status === "contacted") return 2;
  if (lead.status === "accepted") return 1;
  return 0;
}

function getFunnelEventDisplay(type: string, content: string): { badge: string; Icon: typeof GitBranch } {
  const lower = content.toLowerCase();
  if (type === "contact_audit" || lower.includes("updated (#") || lower.includes("verified (blue tick)")) {
    return { badge: "Contact Audit", Icon: History };
  }
  if (type === "task" || lower.includes("assigned discovery") || lower.includes("assigned call") || lower.includes("assigned follow-up")) {
    return { badge: "Task", Icon: ListTodo };
  }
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
  const [leadTaskDialogOpen, setLeadTaskDialogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bookMeetingOpen, setBookMeetingOpen] = useState(false);
  const [meetingDate, setMeetingDate] = useState(() => {
    const tomorrow = new Date(Date.now() + 86_400_000);
    return `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  });
  const [meetingTime, setMeetingTime] = useState("11:00");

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

  // Fetch tasks linked to this lead
  const { data: leadTasks = [] } = useQuery({
    queryKey: ["lead-tasks", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("*, profiles!tasks_assigned_to_fkey(name)")
        .eq("lead_id", id!)
        .order("deadline", { ascending: true });
      if (error) return [];
      return data || [];
    },
    enabled: !!id,
  });

  // Fetch outreach/response evidence & lead documents for Funnel Activity
  const { data: funnelEvidenceDocs = [] } = useQuery({
    queryKey: ["lead-funnel-evidence", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_documents")
        .select("*")
        .or(`lead_id.eq.${id},entity_id.eq.${id}`)
        .order("created_at", { ascending: false });
      if (error) return [];
      return (data || []) as CrmDocumentRow[];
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
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate("/leads")} className="shrink-0 gap-1.5 px-2 text-muted-foreground">
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
          <CompanyLogoAvatar
            companyName={lead.company_name}
            leadName={lead.name}
            websiteUrl={lead.website_url}
            logoUrl={lead.company_logo_url}
            size="lg"
          />
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              {lead.name}
            </h1>
            {lead.company_name && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {lead.company_name}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lead.status === "new_lead" && canUserAcceptOrRejectNewLead(lead, profile?.id).allowed && (
            <Button
              size="sm"
              className="h-8 gap-1.5 bg-emerald-600 text-xs text-white whitespace-nowrap hover:bg-emerald-500"
              disabled={updateLead.isPending}
              onClick={() => updateLead.mutate({ status: "accepted" })}
            >
              <Check className="h-3.5 w-3.5" /> Accept Lead
            </Button>
          )}
          {lead.status === "accepted" && canManageLead && (
            <Button
              size="sm"
              className="h-8 gap-1.5 bg-[#2563EB] text-xs text-white whitespace-nowrap shadow-sm hover:bg-[#1D4ED8]"
              onClick={() => setEvidenceMode("outreach")}
            >
              <ImagePlus className="h-3.5 w-3.5" /> Upload Proof → Contacted
            </Button>
          )}
          {lead.status === "contacted" && canManageLead && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-amber-500/40 bg-amber-500/10 text-xs whitespace-nowrap text-amber-500 hover:bg-amber-500/20"
                onClick={() => setEvidenceMode("schedule_followup")}
              >
                <Clock className="h-3.5 w-3.5" /> Schedule Follow-up
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 bg-emerald-600 text-xs text-white whitespace-nowrap hover:bg-emerald-500"
                onClick={() => setEvidenceMode("response")}
              >
                <ImagePlus className="h-3.5 w-3.5" /> Responded → In Progress
              </Button>
            </>
          )}
          {lead.status === "in_progress" && canManageLead && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs whitespace-nowrap"
                onClick={() => setLeadTaskDialogOpen(true)}
              >
                <Plus className="h-3.5 w-3.5 text-primary" /> Create Task
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 bg-[#2563EB] text-xs text-white whitespace-nowrap hover:bg-[#1D4ED8]"
                disabled={updateLead.isPending}
                onClick={() => setBookMeetingOpen(true)}
              >
                <CalendarCheck className="h-3.5 w-3.5" /> Book Meeting
              </Button>
            </>
          )}
          {lead.status === "meeting_booked" && canManageLead && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs whitespace-nowrap"
                onClick={() => navigate("/meetings")}
              >
                <CalendarCheck className="h-3.5 w-3.5 text-primary" /> Meetings Tab
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 bg-emerald-600 text-xs text-white whitespace-nowrap hover:bg-emerald-500"
                disabled={updateLead.isPending}
                onClick={() => setQualDialogMode("won")}
              >
                <Check className="h-3.5 w-3.5" /> Mark Lead Won
              </Button>
            </>
          )}
          {lead.status === "lead_won" && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs whitespace-nowrap"
              onClick={() => navigate("/meetings")}
            >
              <CalendarCheck className="h-3.5 w-3.5 text-primary" /> In Meeting Tab
            </Button>
          )}
          {lead.status === "new_lead" && canUserAcceptOrRejectNewLead(lead, profile?.id).allowed && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 border-red-500/40 bg-red-500/10 text-xs whitespace-nowrap text-red-500 hover:bg-red-500/20 hover:text-red-400"
              onClick={() => setRejectDialogOpen(true)}
            >
              <UserX className="h-3.5 w-3.5" /> Reject
            </Button>
          )}
        </div>
      </div>

      {/* Horizontal Chevron Arrow Stage Stepper (exact mockup match) */}
      {(() => {
        const currentStep = getCurrentFunnelStepIndex(lead);
        const isExited = lead.status === "rejected" || lead.status === "lead_lost";
        return (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-1 min-w-0 items-center overflow-x-auto py-0.5">
              {FUNNEL_STAGES.map((stage, idx) => {
                const isCompleted = !isExited && idx < currentStep;
                const isCurrent = !isExited && idx === currentStep;
                const isFirst = idx === 0;
                const isLast = idx === FUNNEL_STAGES.length - 1;
                const clipPath = isFirst
                  ? "polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%)"
                  : isLast
                    ? "polygon(0 0, 100% 0, 100% 100%, 0 100%, 12px 50%)"
                    : "polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%)";
                return (
                  <div
                    key={stage.key}
                    style={{ clipPath }}
                    className={cn(
                      "flex flex-1 min-w-[96px] items-center justify-center gap-1.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors",
                      !isFirst && "-ml-2 pl-5 pr-4",
                      isFirst && "rounded-l-lg pl-4 pr-5",
                      isLast && "rounded-r-lg",
                      isCurrent
                        ? "bg-[#2563EB] text-white shadow-[0_0_16px_rgba(37,99,235,0.3)] font-semibold"
                        : isCompleted
                          ? "bg-emerald-500/20 text-emerald-500 font-medium"
                          : "bg-muted text-muted-foreground"
                    )}
                  >
                    <span>{stage.label}</span>
                    {isCompleted && <Check className="h-3 w-3 shrink-0" />}
                  </div>
                );
              })}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 rounded-lg px-3 text-xs whitespace-nowrap"
                onClick={() => setHistoryOpen(true)}
              >
                <History className="h-3.5 w-3.5" />
                History
              </Button>
              {(() => {
                const score = lead.scorecard_total ?? 0;
                const pct = Math.min(100, Math.round((score / 21) * 100));
                const passedThreshold = score >= 12;
                const qualAccess = canAccessLeadQualification(lead.status);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (canManageLead && qualAccess.unlocked) {
                        setQualDialogMode("meeting");
                      } else {
                        document.getElementById("scorecard-section")?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }
                    }}
                    title={qualAccess.unlocked ? "Open 5-Gate & 21-Pt Scorecard" : qualAccess.reason || "View 5-Gate & 21-Pt Scorecard"}
                    className={cn(
                      "relative h-9 overflow-hidden rounded-lg border bg-card px-3 font-mono text-[11px] font-semibold whitespace-nowrap transition-colors hover:brightness-110",
                      passedThreshold
                        ? "border-emerald-500/50 text-emerald-700 dark:text-emerald-200"
                        : score > 0
                          ? "border-amber-500/45 text-amber-700 dark:text-amber-300"
                          : "border-border text-foreground"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute inset-y-0 left-0 transition-all duration-300",
                        passedThreshold ? "bg-emerald-500/30" : "bg-amber-500/25"
                      )}
                      style={{ width: `${pct}%` }}
                    />
                    <span className="relative z-10">
                      Scorecard: {score}/21
                    </span>
                  </button>
                );
              })()}
            </div>
          </div>
        );
      })()}

      {/* Two-panel asymmetric layout matching reference mockup */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Primary Work Area */}
        <div className="space-y-4 lg:col-span-8">
          {/* Contact Info Card (Branded Squircle Icons, Validation, Blue Tick & Audit History) */}
          <LeadContactCard
            lead={lead}
            canEdit={canManageLead}
            onSaveLeadFields={(updates) => updateLead.mutateAsync(updates)}
            isSaving={updateLead.isPending}
            teamMembers={teamMembers}
          />

          {/* Communication Log */}
          <CommunicationLog entityType="lead" entityId={id!} />

          {/* Stage Evidence Card (grouped Outreach & Response Proof, View Only) */}
          {(() => {
            const showStageEvidence = ["contacted", "in_progress", "meeting_booked", "lead_won", "lead_lost"].includes(lead.status);
            const outreachDocs = funnelEvidenceDocs.filter((doc) => doc.category === "outreach_evidence");
            const responseDocs = funnelEvidenceDocs.filter((doc) => doc.category === "response_evidence");
            const totalProofs = outreachDocs.length + responseDocs.length;
            if (!showStageEvidence || totalProofs === 0) return null;

            const renderGroup = (
              label: string,
              docs: CrmDocumentRow[],
              accentClass: string,
              mode: LeadEvidenceDialogMode
            ) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className={cn("font-mono text-[10px] font-semibold uppercase tracking-widest", accentClass)}>
                    {label} ({docs.length}/5)
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {docs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() =>
                        openOrDownloadCrmDocument(doc).catch(() =>
                          toast({ title: "Could not open file", variant: "destructive" })
                        )
                      }
                      className="group relative flex h-20 flex-col items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/20 p-2 text-center transition-colors hover:border-primary/50 hover:bg-primary/5"
                    >
                      <ImagePlus className={cn("mb-1 h-4 w-4 opacity-80", accentClass)} />
                      <span className="line-clamp-2 w-full text-[10px] font-medium leading-tight text-foreground">
                        {doc.file_name}
                      </span>
                      <div className="absolute inset-0 flex items-center justify-center gap-1 bg-background/80 opacity-0 backdrop-blur-[1px] transition-opacity group-hover:opacity-100">
                        <Eye className="h-3.5 w-3.5 text-primary" />
                        <span className="text-[11px] font-medium text-foreground">View</span>
                      </div>
                    </button>
                  ))}
                  {canManageLead && docs.length < 5 && (
                    <button
                      type="button"
                      onClick={() => setEvidenceMode(mode)}
                      className="flex h-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border/80 bg-muted/10 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
                    >
                      <Plus className="h-4 w-4" />
                      <span className="text-[10px] font-medium">Add Proof</span>
                    </button>
                  )}
                </div>
              </div>
            );

            return (
              <div className="rounded-xl border border-border bg-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground leading-none">Stage Evidence</h3>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {totalProofs} screenshot{totalProofs !== 1 ? "s" : ""} attached
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    <Eye className="h-3 w-3" /> View Only
                  </span>
                </div>

                {outreachDocs.length > 0 && renderGroup("Outreach Proof", outreachDocs, "text-sky-400", "outreach")}
                {responseDocs.length > 0 && renderGroup("Response Proof", responseDocs, "text-emerald-400", "response")}
              </div>
            );
          })()}

          {/* PDF & Drive Documents */}
          <LeadPdfAttachments
            leadId={lead.id}
            leadName={lead.name}
            status={lead.status}
            priority={lead.priority_tier}
            tags={lead.business_type ? [lead.business_type] : []}
            canEdit={canManageLead}
          />
        </div>

        {/* Right Sidebar — Status, SLA Timer, Qualification, Tasks & Custom Fields */}
        <div className="space-y-4 lg:col-span-4">
          {/* Status & Assignment Card */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3.5">
            <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
              Status & Assignment
            </h2>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">Status</span>
                <div className="w-[180px]">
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
                    <SelectTrigger className="h-8 border-border bg-muted/30 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const STAGE_ORDER: Record<string, number> = {
                          new_lead: 0,
                          accepted: 1,
                          contacted: 2,
                          in_progress: 3,
                          meeting_booked: 4,
                          lead_won: 5,
                        };
                        const curRank = STAGE_ORDER[lead.status] ?? -1;
                        return Object.entries(LEAD_STATUS_CONFIG)
                          .filter(([key]) => {
                            if (key === lead.status) return true;
                            if (lead.status === "rejected" || lead.status === "lead_lost" || lead.status === "lead_won") return false;
                            if (key === "rejected") return lead.status === "new_lead";
                            if (key === "lead_lost") return lead.status !== "new_lead";
                            const targetRank = STAGE_ORDER[key] ?? -1;
                            // Strict one-way forward progression only
                            return targetRank > curRank;
                          })
                          .map(([key, conf]) => (
                            <SelectItem key={key} value={key}>{conf.label}</SelectItem>
                          ));
                      })()}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {lead.status === "rejected" && (
                <p className="text-[11px] text-orange-400/90">
                  One-way exit: export from Rejected Leads for marketing, clear, and re-import via CSV to re-enter the funnel.
                </p>
              )}

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">Priority</span>
                <div className="w-[180px]">
                  <Select
                    value={lead.priority_tier || "unset"}
                    onValueChange={(v) => {
                      if (v === "unset" || v === lead.priority_tier) return;
                      setPendingTier(v as PriorityTier);
                    }}
                    disabled={!canManageLead}
                  >
                    <SelectTrigger className="h-8 border-border bg-muted/30 text-xs">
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
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">Assigned SDR</span>
                <div className="w-[180px]">
                  <Select
                    value={lead.assigned_to || "unassigned"}
                    onValueChange={(v) => updateLead.mutate({ assigned_to: v === "unassigned" ? null : v })}
                    disabled={!isOwnerOrAdmin || lead.status !== "new_lead" || Boolean(lead.accepted_at)}
                  >
                    <SelectTrigger className="h-8 border-border bg-muted/30 text-xs">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                      {teamMembers.map((m) => (
                        <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {(lead.status !== "new_lead" || Boolean(lead.accepted_at)) && (
                    <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                      <Lock className="h-2.5 w-2.5 shrink-0" /> Locked after acceptance
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Prominent SLA Timer Card (Circular Progress Ring + Animated Hourglass) */}
            {(() => {
              const timer = computeLeadStageTimer(lead);
              if (!timer) return null;
              const isOverdue = timer.isOverdue || timer.tone === "red";
              const isEmerald = timer.tone === "emerald";
              const isNeutral = timer.tone === "neutral";
              const headline =
                timer.remainingMs !== null
                  ? isOverdue
                    ? `${formatDurationCompact(Math.abs(timer.remainingMs))} overdue`
                    : `${formatDurationCompact(timer.remainingMs)} left`
                  : timer.badgeText;
              const subtitle = timer.deadlineMs
                ? `${timer.schedulerLabel} deadline · ${new Date(timer.deadlineMs).toLocaleString("en-IN", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`
                : timer.schedulerLabel;
              const windowMs = 24 * 3600_000;
              const remainingRatio =
                timer.remainingMs === null
                  ? 0.65
                  : isOverdue
                    ? 0
                    : Math.max(0, Math.min(1, timer.remainingMs / windowMs));
              const elapsedRatio = 1 - remainingRatio;
              const ringTone: "emerald" | "amber" | "red" | "neutral" = isOverdue
                ? "red"
                : isEmerald
                  ? "emerald"
                  : isNeutral
                    ? "neutral"
                    : "amber";
              return (
                <div
                  className={cn(
                    "flex items-center gap-3.5 rounded-xl border p-3.5",
                    isOverdue
                      ? "border-red-500/35 bg-red-500/10 text-red-500"
                      : isEmerald
                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-500"
                        : isNeutral
                          ? "border-border bg-muted/40 text-muted-foreground"
                          : "border-amber-500/35 bg-amber-500/10 text-amber-500"
                  )}
                >
                  <HourglassRingTimer
                    elapsedRatio={elapsedRatio}
                    tone={ringTone}
                    isOverdue={isOverdue}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg font-bold leading-tight tracking-tight text-foreground tabular-nums">
                      {headline}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] font-medium opacity-90">
                      {subtitle}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* 5-Gate & 21-Point Qualification Progress Bar */}
            {canManageLead && (() => {
              const qualAccess = canAccessLeadQualification(lead.status);
              const score = lead.scorecard_total ?? 0;
              const pct = Math.min(100, Math.round((score / 21) * 100));
              const passedThreshold = score >= 12;
              return (
                <div
                  id="scorecard-section"
                  className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3"
                >
                  <button
                    type="button"
                    disabled={!qualAccess.unlocked}
                    onClick={() => setQualDialogMode("meeting")}
                    className="flex w-full items-center justify-between gap-2 text-left text-xs disabled:cursor-not-allowed"
                  >
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      {qualAccess.unlocked ? (
                        <ClipboardCheck className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                      5-Gate & 21-Pt Qualification
                    </span>
                    <span
                      className={cn(
                        "font-mono text-[11px] font-semibold",
                        passedThreshold
                          ? "text-emerald-600 dark:text-emerald-400"
                          : score > 0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-muted-foreground"
                      )}
                    >
                      {score} / 21 pts
                    </span>
                  </button>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted dark:bg-[#262B36]">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-300",
                        passedThreshold ? "bg-emerald-500" : "bg-amber-500"
                      )}
                      style={{ width: `${Math.max(pct, score > 0 ? 12 : 0)}%` }}
                    />
                  </div>
                  {!qualAccess.unlocked && qualAccess.reason && (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {qualAccess.reason}
                    </p>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Custom Fields */}
          <CustomFieldsSection entityType="lead" entityId={id!} />
        </div>
      </div>

      {/* Lead History Slide-Over Drawer (Image 2) */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto border-border bg-card sm:max-w-md">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2 font-display text-lg">
              <History className="h-4 w-4 text-primary" />
              Lead History
            </SheetTitle>
            <SheetDescription>
              Chronological funnel transitions, contact audit changes, and assignments for {lead.name}.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-3">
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

              return timelineEvents.map((event) => {
                const { badge, Icon } = getFunnelEventDisplay(event.type, event.content);
                return (
                  <div
                    key={event.id}
                    className="rounded-xl border border-border bg-muted/20 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="text-xs font-semibold text-foreground">{event.content}</span>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{event.author}</span>
                      <span>·</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider">
                        {badge}
                      </span>
                      <span className="ml-auto">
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
                  </div>
                );
              });
            })()}
          </div>
        </SheetContent>
      </Sheet>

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
      <NewTaskDialog
        open={leadTaskDialogOpen}
        onOpenChange={setLeadTaskDialogOpen}
        defaultDate={new Date()}
        defaultEntityType="lead"
        defaultLeadId={lead.id}
        defaultLeadName={lead.company_name ? `${lead.name} (${lead.company_name})` : lead.name}
        defaultTaskType="call"
      />
      <Dialog open={bookMeetingOpen} onOpenChange={setBookMeetingOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <CalendarCheck className="h-4 w-4 text-primary" />
              Schedule Meeting
            </DialogTitle>
            <DialogDescription className="text-xs">
              Pick the meeting date &amp; time for <span className="font-medium text-foreground">{lead.name}</span> before moving to Meeting Booked.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 py-2 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Meeting Date
              </label>
              <Input
                type="date"
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                className="h-9 border-border bg-muted/30 text-sm [color-scheme:dark] [.light_&]:[color-scheme:light]"
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Meeting Time
              </label>
              <Input
                type="time"
                value={meetingTime}
                onChange={(e) => setMeetingTime(e.target.value)}
                className="h-9 border-border bg-muted/30 text-sm [color-scheme:dark] [.light_&]:[color-scheme:light]"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setBookMeetingOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
              disabled={!meetingDate || updateLead.isPending}
              onClick={() => {
                const [y, m, d] = meetingDate.split("-").map(Number);
                const [hh, mm] = (meetingTime || "11:00").split(":").map(Number);
                const scheduled = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
                updateLead.mutate(
                  {
                    status: "meeting_booked",
                    moved_to_meeting: true,
                    moved_to_meeting_at: new Date().toISOString(),
                    meeting_scheduled_at: scheduled.toISOString(),
                  },
                  {
                    onSuccess: () => setBookMeetingOpen(false),
                  }
                );
              }}
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              Confirm Meeting
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LeadDetailPage;
