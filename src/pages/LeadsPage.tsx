import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Search, Plus, Download, Upload, ChevronLeft, ChevronRight, Trash2, UserPlus, X, ArrowUpDown, LayoutGrid, List, CalendarCheck, UserX, SlidersHorizontal, User } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { sendStatusEmail } from "@/lib/send-status-email";
import { notifyLeadAssigned } from "@/lib/email-notifications";
import { notifyLeadAssignmentInApp } from "@/lib/in-app-notifications";
import NewLeadDrawer from "@/components/NewLeadDrawer";
import ImportLeadsDialog from "@/components/ImportLeadsDialog";
import LeadsKanbanView from "@/components/leads/LeadsKanbanView";
import { PriorityTierChangeDialog, updateLeadPriorityWithReason } from "@/components/leads/PriorityTierChangeDialog";
import { RejectLeadDialog, rejectLeadsWithCriteria } from "@/components/leads/RejectLeadDialog";
import { MeetingQualificationDialog } from "@/components/leads/MeetingQualificationDialog";
import { LeadLostDialog, markLeadsAsLost } from "@/components/leads/LeadLostDialog";
import { LeadEvidenceDialog, type LeadEvidenceDialogMode } from "@/components/leads/LeadEvidenceDialog";
import { LeadTimerBadge } from "@/components/leads/LeadTimerBadge";
import { computeLeadStageTimer } from "@/lib/lead-timer";
import { exportLeadsCsv } from "@/lib/csv-utils";
import { cn } from "@/lib/utils";
import { useDebounce } from "@/hooks/use-debounce";
import {
  fetchCustomFieldValuesRawMap,
  formatCustomFieldValue,
  useCustomFieldDefs,
  useCustomFieldValues,
  useCustomFieldValuesRaw,
} from "@/hooks/useCustomFields";
import { getAssignmentVisibilityMode } from "@/lib/assignment-visibility";
import { executeAutomationRules } from "@/lib/automation-engine";
import { InlineEditableCell } from "@/components/InlineEditableCell";
import { CustomFieldTableCell } from "@/components/CustomFieldTableCell";
import {
  LEAD_STATUS_CONFIG,
  LEAD_STATUS_TABS,
  LEAD_SUB_STATUS_CONFIG,
  PRIORITY_TIER_MAP,
  PRIORITY_TIER_OPTIONS,
  canUserAcceptOrRejectNewLead,
  getLeadDateRangeBounds,
  getLeadStatusConfig,
  getLeadSubStatusConfig,
  type PriorityTier,
  type RejectionCriterionKey,
} from "@/lib/lead-config";

function invalidateLeadRelatedQueries(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["leads"] });
  queryClient.invalidateQueries({ queryKey: ["leads-kanban"] });
  queryClient.invalidateQueries({ queryKey: ["meetings"] });
  queryClient.invalidateQueries({ queryKey: ["clients"] });
  queryClient.invalidateQueries({ queryKey: ["tasks"] });
  queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["clients-dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["tasks-dashboard"] });
}

function getInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatCompactDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-IN", sameYear
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "2-digit" }
  );
}

const AVATAR_TONES = [
  "bg-emerald-600/25 text-emerald-300 border-emerald-500/35 [.light_&]:bg-emerald-100 [.light_&]:text-emerald-700 [.light_&]:border-emerald-200",
  "bg-teal-600/25 text-teal-300 border-teal-500/35 [.light_&]:bg-teal-100 [.light_&]:text-teal-700 [.light_&]:border-teal-200",
  "bg-sky-600/25 text-sky-300 border-sky-500/35 [.light_&]:bg-sky-100 [.light_&]:text-sky-700 [.light_&]:border-sky-200",
  "bg-indigo-600/25 text-indigo-300 border-indigo-500/35 [.light_&]:bg-indigo-100 [.light_&]:text-indigo-700 [.light_&]:border-indigo-200",
  "bg-amber-600/25 text-amber-300 border-amber-500/35 [.light_&]:bg-amber-100 [.light_&]:text-amber-700 [.light_&]:border-amber-200",
];

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

const LeadsPage = () => {
  const [searchParams] = useSearchParams();
  const initialUrlStatus = searchParams.get("status");
  const validInitialStatus =
    initialUrlStatus && initialUrlStatus !== "rejected" && initialUrlStatus in LEAD_STATUS_CONFIG
      ? initialUrlStatus
      : "all";
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "kanban">("table");
  const debouncedSearch = useDebounce(search, 400);
  const [statusFilter, setStatusFilter] = useState<string>(validInitialStatus);
  const [subStatusFilter, setSubStatusFilter] = useState<string>(searchParams.get("sub_status") || "all");
  const [priorityFilter, setPriorityFilter] = useState<string>(searchParams.get("priority") || "all");
  const [assignedFilter, setAssignedFilter] = useState<string>(searchParams.get("assigned") || "all");
  const [dateFilter, setDateFilter] = useState<string>(searchParams.get("date") || "all");
  const [timerFilter, setTimerFilter] = useState<string>(searchParams.get("timer") || "all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleCustomFieldIds, setVisibleCustomFieldIds] = useState<string[]>([]);
  const [draftStatus, setDraftStatus] = useState<string>(validInitialStatus);
  const [draftPriority, setDraftPriority] = useState<string>(searchParams.get("priority") || "all");
  const [draftAssigned, setDraftAssigned] = useState<string>(searchParams.get("assigned") || "all");
  const [draftDate, setDraftDate] = useState<string>(searchParams.get("date") || "all");
  const [draftSubStatus, setDraftSubStatus] = useState<string>(searchParams.get("sub_status") || "all");
  const [draftTimer, setDraftTimer] = useState<string>(searchParams.get("timer") || "all");
  const [evidenceModal, setEvidenceModal] = useState<{ mode: LeadEvidenceDialogMode; lead: any } | null>(null);
  const [page, setPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [bulkAssignTo, setBulkAssignTo] = useState("");
  const [bulkStatus, setBulkStatus] = useState("");
  const [pendingPriorityChange, setPendingPriorityChange] = useState<{
    leadId: string;
    leadName: string;
    fromTier: string | null | undefined;
    toTier: PriorityTier;
  } | null>(null);
  const [pendingRejectLeads, setPendingRejectLeads] = useState<
    { id: string; name: string; status: string; assigned_to?: string | null }[]
  >([]);
  const [pendingWonLead, setPendingWonLead] = useState<any | null>(null);
  const [pendingLostLeads, setPendingLostLeads] = useState<
    { id: string; name: string; status: string; assigned_to?: string | null; scorecard_total?: number | null }[]
  >([]);
  const perPage = 25;
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { can, isOwner, isAdmin } = usePermissions();
  const isOwnerOrAdmin = can("leads", "create") || can("leads", "update");
  const canDeleteLeads = can("leads", "delete") || isOwner;
  const canSelectLeads = isOwnerOrAdmin || canDeleteLeads;
  const showAssignedFilter = isOwner || isAdmin;
  const visibilityMode = getAssignmentVisibilityMode(profile);

  useEffect(() => {
    const paramStatus = searchParams.get("status");
    if (paramStatus === "rejected") {
      navigate("/rejected-leads", { replace: true });
      return;
    }
    const paramAssigned = searchParams.get("assigned");
    const paramPriority = searchParams.get("priority");
    const paramDate = searchParams.get("date");
    const paramSubStatus = searchParams.get("sub_status");
    const paramTimer = searchParams.get("timer");

    setStatusFilter(paramStatus && paramStatus in LEAD_STATUS_CONFIG ? paramStatus : "all");
    setAssignedFilter(paramAssigned || "all");
    setPriorityFilter(paramPriority || "all");
    setDateFilter(paramDate || "all");
    setSubStatusFilter(paramSubStatus || "all");
    setTimerFilter(paramTimer || "all");
    setPage(1);
  }, [searchParams, navigate]);

  const { data, isLoading } = useQuery({
    queryKey: ["leads", statusFilter, subStatusFilter, priorityFilter, debouncedSearch, assignedFilter, dateFilter, timerFilter, page],
    queryFn: async () => {
      const from = (page - 1) * perPage;
      const to = from + perPage - 1;

      let query = supabase
        .from("leads")
        .select("*, profiles!leads_assigned_to_fkey(name)", { count: "exact" })
        .eq("is_deleted", false)
        .neq("status", "rejected")
        .or("moved_to_meeting.is.null,moved_to_meeting.eq.false")
        .order("created_at", { ascending: false })
        .range(from, to);

      if (visibilityMode === "own_only" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
        query = query.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
      }

      if (statusFilter !== "all") query = query.eq("status", statusFilter as any);
      if (subStatusFilter !== "all") query = query.eq("sub_status", subStatusFilter);
      if (priorityFilter !== "all") {
        if (priorityFilter === "unset") query = query.is("priority_tier", null);
        else query = query.eq("priority_tier", priorityFilter);
      }
      if (visibilityMode === "all" && assignedFilter !== "all") {
        if (assignedFilter === "unassigned") {
          query = query.is("assigned_to", null);
        } else {
          query = query.eq("assigned_to", assignedFilter);
        }
      }
      if (timerFilter === "overdue") {
        query = query
          .in("status", ["new_lead", "accepted", "contacted", "in_progress"] as any)
          .lt("stage_sla_deadline_at", new Date().toISOString());
      } else if (timerFilter === "due_today") {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
        query = query
          .in("status", ["new_lead", "accepted", "contacted", "in_progress"] as any)
          .gte("stage_sla_deadline_at", start)
          .lt("stage_sla_deadline_at", end);
      } else if (timerFilter === "pending_acceptance") {
        query = query.eq("status", "new_lead" as any).not("assigned_to", "is", null);
      }
      if (debouncedSearch) {
        query = query.or(`name.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%,phone.ilike.%${debouncedSearch}%,company_name.ilike.%${debouncedSearch}%`);
      }

      const { startDate, endDate } = getLeadDateRangeBounds(dateFilter);
      if (startDate) query = query.gte("created_at", startDate);
      if (endDate) query = query.lt("created_at", endDate);

      const { data, count } = await query;
      return { leads: data || [], total: count || 0 };
    },
  });

  const leads = data?.leads || [];
  const totalCount = data?.total || 0;
  const totalPages = Math.ceil(totalCount / perPage);

  // Kanban: fetch all leads (no pagination)
  const { data: kanbanData, isLoading: kanbanLoading } = useQuery({
    queryKey: ["leads-kanban", statusFilter, priorityFilter, debouncedSearch, assignedFilter, dateFilter],
    enabled: viewMode === "kanban",
    queryFn: async () => {
      let query = supabase
        .from("leads")
        .select("*, profiles!leads_assigned_to_fkey(name)")
        .eq("is_deleted", false)
        .neq("status", "rejected")
        .or("moved_to_meeting.is.null,moved_to_meeting.eq.false")
        .order("created_at", { ascending: false });

      if (visibilityMode === "own_only" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
        query = query.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
      }

      if (statusFilter !== "all") query = query.eq("status", statusFilter as any);
      if (priorityFilter !== "all") {
        if (priorityFilter === "unset") query = query.is("priority_tier", null);
        else query = query.eq("priority_tier", priorityFilter);
      }
      if (visibilityMode === "all" && assignedFilter !== "all") {
        if (assignedFilter === "unassigned") query = query.is("assigned_to", null);
        else query = query.eq("assigned_to", assignedFilter);
      }
      if (debouncedSearch) {
        query = query.or(`name.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%,phone.ilike.%${debouncedSearch}%,company_name.ilike.%${debouncedSearch}%`);
      }
      const { startDate, endDate } = getLeadDateRangeBounds(dateFilter);
      if (startDate) query = query.gte("created_at", startDate);
      if (endDate) query = query.lt("created_at", endDate);
      const { data } = await query;
      return data || [];
    },
  });

  const { data: teamMembers = [] } = useQuery({
    queryKey: ["team-members"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, name, role")
        .eq("status", "active")
        .order("name");
      return data || [];
    },
  });

  const { data: customFieldDefs = [] } = useCustomFieldDefs("lead");
  const leadIds = leads.map((l) => l.id);
  const { data: customFieldValues = {} } = useCustomFieldValues("lead", leadIds);
  const { data: customFieldValuesRaw = {} } = useCustomFieldValuesRaw("lead", leadIds);

  const { data: attachmentCounts = {} } = useQuery({
    queryKey: ["lead-attachments-counts", leadIds],
    enabled: leadIds.length > 0,
    queryFn: async () => {
      const [legacyRes, docsRes] = await Promise.all([
        supabase.from("lead_attachments").select("lead_id, file_path").in("lead_id", leadIds),
        supabase.from("crm_documents").select("lead_id, storage_path").in("lead_id", leadIds),
      ]);
      const counts: Record<string, number> = {};
      const seen = new Set<string>();
      for (const row of docsRes.data || []) {
        if (!row.lead_id) continue;
        seen.add(`${row.lead_id}:${row.storage_path}`);
        counts[row.lead_id] = (counts[row.lead_id] || 0) + 1;
      }
      for (const row of legacyRes.data || []) {
        if (seen.has(`${row.lead_id}:${row.file_path}`)) continue;
        counts[row.lead_id] = (counts[row.lead_id] || 0) + 1;
      }
      return counts;
    },
  });

  const priorityMutation = useMutation({
    mutationFn: async (params: {
      leadId: string;
      leadName: string;
      fromTier: string | null | undefined;
      toTier: PriorityTier;
      reason: string;
    }) => {
      await updateLeadPriorityWithReason({ ...params, userId: profile?.id });
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      toast({ title: "Priority tier updated" });
      setPendingPriorityChange(null);
    },
    onError: (err: Error) => {
      toast({ title: "Priority update failed", description: err.message, variant: "destructive" });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ reasons, notes }: { reasons: RejectionCriterionKey[]; notes: string }) => {
      await rejectLeadsWithCriteria({
        leadsInfo: pendingRejectLeads,
        reasons,
        notes,
        userId: profile?.id,
      });
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["rejected-leads"] });
      toast({ title: `${pendingRejectLeads.length} lead(s) marked as Rejected` });
      setPendingRejectLeads([]);
      clearSelection();
      setStatusDialogOpen(false);
      setBulkStatus("");
    },
    onError: (err: Error) => {
      toast({ title: "Reject failed", description: err.message, variant: "destructive" });
    },
  });

  const lostMutation = useMutation({
    mutationFn: async ({ lostCode, notes }: { lostCode: string; notes: string }) => {
      await markLeadsAsLost({
        leadsInfo: pendingLostLeads,
        lostCode,
        notes,
        userId: profile?.id,
      });
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      toast({ title: `${pendingLostLeads.length} lead(s) marked as Lead Lost` });
      setPendingLostLeads([]);
      clearSelection();
      setStatusDialogOpen(false);
      setBulkStatus("");
    },
    onError: (err: Error) => {
      toast({ title: "Lead Lost update failed", description: err.message, variant: "destructive" });
    },
  });

  const moveToMeeting = useMutation({
    mutationFn: async (ids: string[]) => {
      const targetLeads = leads.filter((l) => ids.includes(l.id));
      const wonLeads = targetLeads.filter((l) => l.status === "lead_won");
      if (wonLeads.length === 0) {
        throw new Error("Only 'Lead Won' leads can be moved to the Meeting tab.");
      }
      const wonIds = wonLeads.map((l) => l.id);
      const { error } = await supabase
        .from("leads")
        .update({ moved_to_meeting: true, moved_to_meeting_at: new Date().toISOString() })
        .in("id", wonIds);
      if (error) throw error;
      for (const l of wonLeads) {
        logActivity({ entity: "lead", entityId: l.id, action: "moved_to_meeting", metadata: { name: l.name } });
      }
      await supabase.from("lead_activities").insert(
        wonLeads.map((l) => ({
          lead_id: l.id,
          type: "meeting",
          content: "Moved to Meeting stage",
          created_by: profile?.id || null,
        }))
      );
      return { movedCount: wonIds.length, skippedCount: ids.length - wonIds.length };
    },
    onSuccess: ({ movedCount, skippedCount }) => {
      invalidateLeadRelatedQueries(queryClient);
      clearSelection();
      toast({
        title: `${movedCount} won lead${movedCount > 1 ? "s" : ""} moved to Meeting`,
        description: skippedCount > 0 ? `${skippedCount} non-won lead(s) skipped.` : undefined,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Move to Meeting failed", description: err.message, variant: "destructive" });
    },
  });

  const updateLead = useMutation({
    mutationFn: async ({ leadId, updates }: { leadId: string; updates: Record<string, unknown> }) => {
      const { error } = await supabase.from("leads").update(updates).eq("id", leadId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      toast({ title: "Lead updated" });
    },
    onError: (err: Error) => {
      toast({ title: "Lead update failed", description: err.message, variant: "destructive" });
    },
  });

  const allPageSelected = leads.length > 0 && leads.every((l) => selected.has(l.id));

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allPageSelected) {
      setSelected((prev) => {
        const next = new Set(prev);
        leads.forEach((l) => next.delete(l.id));
        return next;
      });
    } else {
      setSelected((prev) => {
        const next = new Set(prev);
        leads.forEach((l) => next.add(l.id));
        return next;
      });
    }
  };

  const clearSelection = () => setSelected(new Set());

  const bulkAssign = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selected);
      const nextAssignee = bulkAssignTo === "unassigned" || !bulkAssignTo ? null : bulkAssignTo;
      const { error } = await supabase
        .from("leads")
        .update({ assigned_to: nextAssignee })
        .in("id", ids);
      if (error) throw error;
      const assigneeName = teamMembers.find((m) => m.id === nextAssignee)?.name || "Unassigned";
      for (const id of ids) {
        const lead = leads.find((l) => l.id === id);
        logActivity({ entity: "lead", entityId: id, action: "assigned", metadata: { name: lead?.name, to: assigneeName } });
      }
      await supabase.from("lead_activities").insert(
        ids.map((id) => ({
          lead_id: id,
          type: "funnel",
          content: nextAssignee ? `Assigned to ${assigneeName}` : "Lead unassigned",
          created_by: profile?.id || null,
        }))
      );
      if (nextAssignee) {
        for (const id of ids) {
          const lead = leads.find((l) => l.id === id);
          notifyLeadAssignmentInApp({
            leadName: lead?.name || "",
            assignedToId: nextAssignee,
            assignedToName: assigneeName,
          });
          notifyLeadAssigned({ leadName: lead?.name || "", assignedToId: nextAssignee, assignedToName: assigneeName });
        }
      }
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      toast({
        title:
          bulkAssignTo === "unassigned"
            ? `${selected.size} lead(s) unassigned`
            : `${selected.size} lead(s) reassigned`,
      });
      clearSelection();
      setAssignDialogOpen(false);
      setBulkAssignTo("");
    },
    onError: (err: Error) => {
      toast({ title: "Assign failed", description: err.message, variant: "destructive" });
    },
  });

  const bulkStatusChange = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selected);
      if (bulkStatus === "rejected") {
        const selectedLeads = leads.filter((l) => ids.includes(l.id));
        setPendingRejectLeads(selectedLeads.map((l) => ({ id: l.id, name: l.name, status: l.status, assigned_to: l.assigned_to })));
        setStatusDialogOpen(false);
        return "OPEN_DIALOG";
      }
      if (bulkStatus === "lead_lost") {
        const selectedLeads = leads.filter((l) => ids.includes(l.id));
        setPendingLostLeads(
          selectedLeads.map((l) => ({
            id: l.id,
            name: l.name,
            status: l.status,
            assigned_to: l.assigned_to,
            scorecard_total: l.scorecard_total,
          }))
        );
        setStatusDialogOpen(false);
        return "OPEN_DIALOG";
      }
      if (bulkStatus === "lead_won") {
        const selectedLeads = leads.filter((l) => ids.includes(l.id));
        if (selectedLeads.length === 1) {
          setPendingWonLead(selectedLeads[0]);
          setStatusDialogOpen(false);
          return "OPEN_DIALOG";
        }
        throw new Error("Lead Won requires completing the 5-Gate & 12/21 Scorecard per lead. Please qualify leads individually.");
      }
      if (bulkStatus === "accepted") {
        const selectedLeads = leads.filter((l) => ids.includes(l.id));
        const invalid = selectedLeads.find((l) => !canUserAcceptOrRejectNewLead(l, profile?.id).allowed);
        if (invalid) {
          const check = canUserAcceptOrRejectNewLead(invalid, profile?.id);
          throw new Error(check.reason || "Selected lead cannot be accepted by you.");
        }
      }
      if (bulkStatus === "contacted" || bulkStatus === "in_progress") {
        const selectedLeads = leads.filter((l) => ids.includes(l.id));
        if (selectedLeads.length === 1) {
          const target = selectedLeads[0];
          if (bulkStatus === "contacted" && target.status !== "accepted") {
            throw new Error("Accept the lead before marking Contacted.");
          }
          if (bulkStatus === "in_progress" && target.status !== "contacted") {
            throw new Error("Mark the lead Contacted with outreach screenshots before moving to In Progress.");
          }
          setEvidenceModal({
            mode: bulkStatus === "contacted" ? "outreach" : "response",
            lead: target,
          });
          setStatusDialogOpen(false);
          return "OPEN_DIALOG";
        }
        throw new Error(`Moving to ${getLeadStatusConfig(bulkStatus).label} requires screenshot evidence per lead.`);
      }
      const { error } = await supabase.from("leads").update({ status: bulkStatus as any }).in("id", ids);
      if (error) throw error;
      const targetLeads = leads.filter((l) => ids.includes(l.id));
      await supabase.from("lead_activities").insert(
        targetLeads.map((lead) => ({
          lead_id: lead.id,
          type: "note",
          content: `Status changed from ${getLeadStatusConfig(lead.status).label} to ${getLeadStatusConfig(bulkStatus).label}`,
          created_by: profile?.id || null,
        }))
      );
      for (const lead of targetLeads) {
        logActivity({ entity: "lead", entityId: lead.id, action: "status_changed", metadata: { name: lead.name, from: lead.status, to: bulkStatus } });
        executeAutomationRules({
          triggerEvent: "lead_status_changed",
          entityId: lead.id,
          entityData: {
            _entity_type: "lead",
            id: lead.id,
            name: lead.name,
            email: lead.email || "",
            status: bulkStatus,
            assigned_to: lead.assigned_to || null,
          },
          oldData: { status: lead.status },
        });
        sendStatusEmail({ entity: "lead", entityName: lead.name, oldStatus: lead.status, newStatus: bulkStatus, assignedTo: lead.assigned_to });
      }
      return "DONE";
    },
    onSuccess: (res) => {
      if (res === "OPEN_DIALOG") return;
      invalidateLeadRelatedQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["lead-activities"] });
      toast({ title: `${selected.size} lead(s) status updated` });
      clearSelection();
      setStatusDialogOpen(false);
      setBulkStatus("");
    },
    onError: (err: Error) => {
      toast({ title: "Status update failed", description: err.message, variant: "destructive" });
    },
  });

  const bulkDelete = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selected);
      const { error } = await supabase.from("leads").update({ is_deleted: true }).in("id", ids);
      if (error) throw error;
      for (const id of ids) {
        const lead = leads.find((l) => l.id === id);
        logActivity({ entity: "lead", entityId: id, action: "deleted", metadata: { name: lead?.name } });
      }
    },
    onSuccess: () => {
      invalidateLeadRelatedQueries(queryClient);
      toast({ title: `${selected.size} lead(s) deleted` });
      clearSelection();
      setDeleteDialogOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const startItem = totalCount === 0 ? 0 : (page - 1) * perPage + 1;
  const endItem = Math.min(page * perPage, totalCount);

  const totalTableCols = (canSelectLeads ? 1 : 0) + 7;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {isOwnerOrAdmin ? "Leads" : "My Leads"}
          </h1>
          <span className="inline-flex items-center rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-sans text-xs font-medium tabular-nums text-foreground/80">
            {isLoading ? "Loading…" : `${totalCount} ${isOwnerOrAdmin ? "total" : "assigned"}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-border bg-muted/30 p-0.5">
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 gap-1.5 px-2.5",
                viewMode === "table"
                  ? "bg-card text-foreground shadow-sm border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setViewMode("table")}
            >
              <List className="h-3.5 w-3.5" /> <span className="hidden xs:inline">Table</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 gap-1.5 px-2.5",
                viewMode === "kanban"
                  ? "bg-card text-foreground shadow-sm border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setViewMode("kanban")}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> <span className="hidden xs:inline">Kanban</span>
            </Button>
          </div>
          {isOwnerOrAdmin && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="gap-2" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> <span className="hidden sm:inline">Import</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={async () => {
                  let exportQuery = supabase
                    .from("leads")
                    .select("*, profiles!leads_assigned_to_fkey(name)")
                    .eq("is_deleted", false)
                    .neq("status", "rejected")
                    .or("moved_to_meeting.is.null,moved_to_meeting.eq.false")
                    .order("created_at", { ascending: false })
                    .limit(1000);
                  if (visibilityMode === "own_only" && profile?.id) {
                    exportQuery = exportQuery.eq("assigned_to", profile.id);
                  } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
                    exportQuery = exportQuery.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
                  }
                  if (statusFilter !== "all") exportQuery = exportQuery.eq("status", statusFilter as any);
                  if (priorityFilter !== "all") {
                    exportQuery = priorityFilter === "unset"
                      ? exportQuery.is("priority_tier", null)
                      : exportQuery.eq("priority_tier", priorityFilter);
                  }
                  if (visibilityMode === "all" && assignedFilter !== "all") {
                    exportQuery = assignedFilter === "unassigned"
                      ? exportQuery.is("assigned_to", null)
                      : exportQuery.eq("assigned_to", assignedFilter);
                  }
                  if (debouncedSearch) {
                    exportQuery = exportQuery.or(`name.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%,phone.ilike.%${debouncedSearch}%,company_name.ilike.%${debouncedSearch}%`);
                  }
                  const { startDate, endDate } = getLeadDateRangeBounds(dateFilter);
                  if (startDate) exportQuery = exportQuery.gte("created_at", startDate);
                  if (endDate) exportQuery = exportQuery.lt("created_at", endDate);
                  const { data: allRows } = await exportQuery;
                  const rowsToExport = allRows || [];
                  const exportIds = rowsToExport.map((r) => r.id);
                  const rawExportCf = customFieldDefs.length > 0 && exportIds.length > 0
                    ? await fetchCustomFieldValuesRawMap("lead", exportIds)
                    : {};
                  const formattedExportCf: Record<string, Record<string, string>> = Object.fromEntries(
                    Object.entries(rawExportCf).map(([entityId, fields]) => [
                      entityId,
                      Object.fromEntries(
                        Object.entries(fields).map(([defId, rawVal]) => [defId, formatCustomFieldValue(rawVal)])
                      ),
                    ])
                  );
                  exportLeadsCsv(rowsToExport, customFieldDefs, formattedExportCf);
                  toast({ title: `Exported ${rowsToExport.length} lead(s)` });
                }}
              >
                <Download className="h-4 w-4" /> <span className="hidden sm:inline">Export</span>
              </Button>
              <Button
                size="sm"
                className="gap-2 bg-blue-600 text-white shadow-sm hover:bg-blue-500 [.light_&]:bg-blue-600 [.light_&]:hover:bg-blue-700"
                onClick={() => setDrawerOpen(true)}
              >
                <Plus className="h-4 w-4" /> <span className="hidden sm:inline">New Lead</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 animate-in fade-in slide-in-from-top-2">
          <span className="text-sm font-medium text-foreground">
            {selected.size} lead{selected.size !== 1 ? "s" : ""} selected
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {(() => {
              const selectedWonCount = leads.filter((l) => selected.has(l.id) && l.status === "lead_won").length;
              return (
                <Button
                  variant="default"
                  size="sm"
                  className="gap-2"
                  disabled={selectedWonCount === 0 || moveToMeeting.isPending}
                  title={selectedWonCount === 0 ? "Select 'Lead Won' leads to move to Meeting" : "Move selected won leads to Meeting tab"}
                  onClick={() => moveToMeeting.mutate(Array.from(selected))}
                >
                  <CalendarCheck className="h-4 w-4" />
                  Move to Meeting{selectedWonCount > 0 ? ` (${selectedWonCount})` : ""}
                </Button>
              );
            })()}
            {can("leads", "update") && (
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-orange-500/40 bg-orange-500/10 text-orange-400 hover:bg-orange-500/20 hover:text-orange-300"
                disabled={rejectMutation.isPending}
                onClick={() => {
                  const targetLeads = leads.filter((l) => selected.has(l.id));
                  if (targetLeads.length === 0) return;
                  setPendingRejectLeads(
                    targetLeads.map((l) => ({
                      id: l.id,
                      name: l.name,
                      status: l.status,
                      assigned_to: l.assigned_to,
                    }))
                  );
                }}
              >
                <UserX className="h-4 w-4" />
                Move to Rejected ({selected.size})
              </Button>
            )}
            {isOwnerOrAdmin && (
              <>
                <Button variant="outline" size="sm" className="gap-2" onClick={() => setStatusDialogOpen(true)}>
                  <ArrowUpDown className="h-4 w-4" /> Status
                </Button>
                <Button variant="outline" size="sm" className="gap-2" onClick={() => setAssignDialogOpen(true)}>
                  <UserPlus className="h-4 w-4" /> Assign
                </Button>
              </>
            )}
            {canDeleteLeads && (
              <Button variant="outline" size="sm" className="gap-2 border-destructive/30 text-destructive hover:bg-destructive/10" onClick={() => setDeleteDialogOpen(true)}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={clearSelection}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search name, email, phone..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="h-9 border-border bg-muted/30 pl-9 text-sm"
          />
        </div>

        <div className="flex items-center gap-2">
          {profile?.id && (
            <Button
              type="button"
              size="sm"
              variant={assignedFilter === profile.id ? "default" : "outline"}
              className={cn(
                "h-9 gap-1.5 rounded-lg px-3 text-xs font-medium",
                assignedFilter === profile.id
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300 [.light_&]:bg-amber-100 [.light_&]:text-amber-800 [.light_&]:border-amber-300 hover:bg-amber-500/20"
                  : "border-border bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
              onClick={() => {
                setAssignedFilter((prev) => (prev === profile.id ? "all" : profile.id));
                setPage(1);
              }}
            >
              <User className="h-3.5 w-3.5" />
              My Leads
            </Button>
          )}

          {customFieldDefs.length > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-lg px-3 text-xs font-medium">
                  <Columns3 className="h-3.5 w-3.5" />
                  Columns
                  {activeCustomFieldDefs.length > 0 && (
                    <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
                      {activeCustomFieldDefs.length}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[240px] border-border bg-card p-3 shadow-xl">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Extra Columns</p>
                  {activeCustomFieldDefs.length > 0 && (
                    <button
                      type="button"
                      className="text-[11px] text-primary hover:underline"
                      onClick={() => setVisibleCustomFieldIds([])}
                    >
                      Hide all
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {customFieldDefs.map((def) => {
                    const checked = visibleCustomFieldIds.includes(def.id);
                    return (
                      <label
                        key={def.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs text-foreground hover:bg-muted/40"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => {
                            setVisibleCustomFieldIds((prev) =>
                              prev.includes(def.id) ? prev.filter((id) => id !== def.id) : [...prev, def.id]
                            );
                          }}
                        />
                        <span className="truncate">{def.label}</span>
                      </label>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          )}

          <Popover
            open={filtersOpen}
            onOpenChange={(open) => {
              if (open) {
                setDraftStatus(statusFilter);
                setDraftPriority(priorityFilter);
                setDraftAssigned(assignedFilter);
                setDraftDate(dateFilter);
                setDraftSubStatus(subStatusFilter);
                setDraftTimer(timerFilter);
              }
              setFiltersOpen(open);
            }}
          >
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-lg px-3 text-xs font-medium">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters
                {(() => {
                  const activeCount = [
                    statusFilter !== "all",
                    priorityFilter !== "all",
                    assignedFilter !== "all",
                    dateFilter !== "all",
                    subStatusFilter !== "all",
                    timerFilter !== "all",
                  ].filter(Boolean).length;
                  return activeCount > 0 ? (
                    <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
                      {activeCount}
                    </span>
                  ) : null;
                })()}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[340px] border-border bg-card p-4 shadow-xl sm:w-[400px]">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-semibold text-foreground">Filter Leads</p>
                <span className="font-mono text-[10px] text-muted-foreground">6 filters grouped</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Status</label>
                  <Select value={draftStatus} onValueChange={setDraftStatus}>
                    <SelectTrigger className="h-9 border-border bg-muted/30 text-xs">
                      <SelectValue placeholder="All Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Status</SelectItem>
                      {Object.entries(LEAD_STATUS_CONFIG)
                        .filter(([key]) => key !== "rejected")
                        .map(([key, config]) => (
                          <SelectItem key={key} value={key}>{config.label}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Priority</label>
                  <Select value={draftPriority} onValueChange={setDraftPriority}>
                    <SelectTrigger className="h-9 border-border bg-muted/30 text-xs">
                      <SelectValue placeholder="All Priority" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Priority</SelectItem>
                      <SelectItem value="unset">Unset</SelectItem>
                      {PRIORITY_TIER_OPTIONS.map((t) => (
                        <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {showAssignedFilter && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">Assigned To</label>
                    <Select value={draftAssigned} onValueChange={setDraftAssigned}>
                      <SelectTrigger className="h-9 border-border bg-muted/30 text-xs">
                        <SelectValue placeholder="All Assigned" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Assigned</SelectItem>
                        <SelectItem value="unassigned">Unassigned</SelectItem>
                        {teamMembers.map((m) => (
                          <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Time Range</label>
                  <Select value={draftDate} onValueChange={setDraftDate}>
                    <SelectTrigger className="h-9 border-border bg-muted/30 text-xs">
                      <SelectValue placeholder="All Time" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Time</SelectItem>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="yesterday">Yesterday</SelectItem>
                      <SelectItem value="this_month">This Month</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Sub-Status</label>
                  <Select value={draftSubStatus} onValueChange={setDraftSubStatus}>
                    <SelectTrigger className="h-9 border-border bg-muted/30 text-xs">
                      <SelectValue placeholder="All Sub-Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Sub-Status</SelectItem>
                      {Object.entries(LEAD_SUB_STATUS_CONFIG).map(([key, cfg]) => (
                        <SelectItem key={key} value={key}>{cfg.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">Timers / SLA</label>
                  <Select value={draftTimer} onValueChange={setDraftTimer}>
                    <SelectTrigger className="h-9 border-border bg-muted/30 text-xs">
                      <SelectValue placeholder="All Timers" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Timers</SelectItem>
                      <SelectItem value="overdue">Overdue Timers</SelectItem>
                      <SelectItem value="due_today">SLA Due Today</SelectItem>
                      <SelectItem value="pending_acceptance">Pending Acceptance</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setDraftStatus("all");
                    setDraftPriority("all");
                    setDraftAssigned("all");
                    setDraftDate("all");
                    setDraftSubStatus("all");
                    setDraftTimer("all");
                    setStatusFilter("all");
                    setPriorityFilter("all");
                    setAssignedFilter("all");
                    setDateFilter("all");
                    setSubStatusFilter("all");
                    setTimerFilter("all");
                    setPage(1);
                    setFiltersOpen(false);
                  }}
                >
                  Reset all
                </button>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 bg-[#2563EB] px-4 text-xs text-white hover:bg-[#1D4ED8]"
                  onClick={() => {
                    setStatusFilter(draftStatus);
                    setPriorityFilter(draftPriority);
                    setAssignedFilter(draftAssigned);
                    setDateFilter(draftDate);
                    setSubStatusFilter(draftSubStatus);
                    setTimerFilter(draftTimer);
                    setPage(1);
                    setFiltersOpen(false);
                  }}
                >
                  Apply Filters
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {LEAD_STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          const tabTone =
            tab.key === "all"
              ? active
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
              : active
                ? LEAD_STATUS_CONFIG[tab.key]?.color
                : "border-border bg-card/60 text-muted-foreground hover:border-foreground/25 hover:text-foreground";
          return (
            <button
              key={tab.key}
              type="button"
              className={cn(
                "inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors",
                tabTone
              )}
              onClick={() => {
                setStatusFilter(tab.key);
                setPage(1);
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {viewMode === "kanban" ? (
        <LeadsKanbanView leads={kanbanData || []} isLoading={kanbanLoading} />
      ) : (
      <>
      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
        <table className="w-full min-w-[1000px] table-fixed border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/35">
              {canSelectLeads && (
                <th className="w-[44px] px-4 py-2.5 text-left">
                  <Checkbox checked={allPageSelected && leads.length > 0} onCheckedChange={toggleAll} aria-label="Select all" />
                </th>
              )}
              <th className="w-[21%] px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Lead</th>
              <th className="w-[26%] px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Contact</th>
              <th className="w-[82px] px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Priority</th>
              <th className="w-[150px] px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Status</th>
              <th className="w-[152px] px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Timer</th>
              <th className="w-[156px] px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Assigned To</th>
              <th className="w-[84px] px-4 py-2.5 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: totalTableCols }).map((__, j) => (
                    <td key={j} className="px-4 py-3.5">
                      <div className={cn("h-4 animate-pulse rounded bg-muted/70", j === 1 ? "w-36" : "w-20")} />
                    </td>
                  ))}
                </tr>
              ))
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={totalTableCols} className="px-4 py-14 text-center text-sm text-muted-foreground">
                  No leads match the current filters.
                </td>
              </tr>
            ) : (
              leads.map((lead) => {
                const statusConf = getLeadStatusConfig(lead.status);
                const priorityConf = lead.priority_tier && lead.priority_tier in PRIORITY_TIER_MAP
                  ? PRIORITY_TIER_MAP[lead.priority_tier as PriorityTier]
                  : null;
                const assignedName = (lead as any).profiles?.name || "Unassigned";
                const isSelected = selected.has(lead.id);
                const canManageLead = isOwnerOrAdmin || lead.assigned_to === profile?.id;
                const companyText = (lead.company_name || "").trim();
                const showCompanySub = Boolean(companyText) && companyText.toLowerCase() !== lead.name.trim().toLowerCase();
                const timerPreview = computeLeadStageTimer(lead);
                const isUrgentDue = timerPreview.isDueToday && timerPreview.remainingMs !== null && timerPreview.remainingMs < 2 * 3600_000;
                return (
                  <tr
                    key={lead.id}
                    className={cn(
                      "group cursor-pointer transition-colors",
                      timerPreview.isOverdue
                        ? "border-l-2 border-l-red-500 bg-red-500/[0.04] hover:bg-red-500/[0.08]"
                        : isUrgentDue
                          ? "border-l-2 border-l-amber-500 hover:bg-muted/40"
                          : isSelected
                            ? "border-l-2 border-l-blue-500 bg-blue-500/[0.06]"
                            : "border-l-2 border-l-transparent hover:bg-muted/35"
                    )}
                    onClick={() => navigate(`/leads/${lead.id}`)}
                  >
                    {canSelectLeads && (
                      <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={isSelected} onCheckedChange={() => toggleSelect(lead.id)} aria-label={`Select ${lead.name}`} />
                      </td>
                    )}
                    <td className="px-4 py-3 align-middle">
                      <button
                        type="button"
                        className="block w-full min-w-0 text-left"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/leads/${lead.id}`);
                        }}
                      >
                        <span className="block truncate text-[13.5px] font-medium leading-snug text-foreground group-hover:text-blue-400 [.light_&]:group-hover:text-blue-600" title={lead.name}>
                          {lead.name}
                        </span>
                        {showCompanySub && (
                          <span className="block truncate text-[11.5px] text-muted-foreground" title={companyText}>
                            {companyText}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                      <div className="min-w-0 space-y-0.5">
                        <div className="truncate font-sans text-[12.5px] font-medium text-foreground tabular-nums">
                          <InlineEditableCell
                            value={lead.phone}
                            type="phone"
                            editable={canManageLead}
                            onSave={(value) => updateLead.mutateAsync({ leadId: lead.id, updates: { phone: value } })}
                          />
                        </div>
                        <div className="truncate text-[11.5px] text-muted-foreground" title={lead.email || ""}>
                          {lead.email || "—"}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                      {canManageLead ? (
                        <Select
                          value={lead.priority_tier || "unset"}
                          onValueChange={(v) => {
                            if (v === "unset" || v === lead.priority_tier) return;
                            setPendingPriorityChange({
                              leadId: lead.id,
                              leadName: lead.name,
                              fromTier: lead.priority_tier,
                              toTier: v as PriorityTier,
                            });
                          }}
                        >
                          <SelectTrigger
                            className={cn(
                              "h-6 w-[44px] justify-center rounded-md border px-0 py-0 font-sans text-[11px] font-semibold tabular-nums transition-opacity hover:opacity-90 [&>svg]:hidden",
                              priorityConf?.color || "border-border bg-muted/40 text-muted-foreground"
                            )}
                          >
                            <SelectValue>{lead.priority_tier || "—"}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {PRIORITY_TIER_OPTIONS.map((t) => (
                              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span
                          className={cn(
                            "inline-flex h-6 w-[44px] items-center justify-center rounded-md border font-sans text-[11px] font-semibold tabular-nums",
                            priorityConf?.color || "border-border bg-muted/40 text-muted-foreground"
                          )}
                        >
                          {lead.priority_tier || "—"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center">
                          {canManageLead ? (
                            <Select
                              value={lead.status}
                              onValueChange={async (v) => {
                                if (v === lead.status) return;
                                if (v === "rejected") {
                                  if (lead.status === "new_lead") {
                                    const check = canUserAcceptOrRejectNewLead(lead, profile?.id);
                                    if (!check.allowed) {
                                      toast({ title: "Cannot reject", description: check.reason, variant: "destructive" });
                                      return;
                                    }
                                  }
                                  setPendingRejectLeads([{ id: lead.id, name: lead.name, status: lead.status, assigned_to: lead.assigned_to }]);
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
                                    toast({ title: "Accept lead first", description: "Only Accepted leads can move to Contacted.", variant: "destructive" });
                                    return;
                                  }
                                  setEvidenceModal({ mode: "outreach", lead });
                                  return;
                                }
                                if (v === "in_progress") {
                                  if (lead.status !== "contacted") {
                                    toast({ title: "Complete Contacted first", description: "Upload Outreach and Response screenshots before moving to In Progress.", variant: "destructive" });
                                    return;
                                  }
                                  setEvidenceModal({ mode: "response", lead });
                                  return;
                                }
                                if (v === "lead_won") {
                                  setPendingWonLead(lead);
                                  return;
                                }
                                if (v === "lead_lost") {
                                  setPendingLostLeads([{
                                    id: lead.id,
                                    name: lead.name,
                                    status: lead.status,
                                    assigned_to: lead.assigned_to,
                                    scorecard_total: lead.scorecard_total,
                                  }]);
                                  return;
                                }
                                const oldStatus = lead.status;
                                const { error } = await supabase.from("leads").update({ status: v as any }).eq("id", lead.id);
                                if (error) {
                                  toast({ title: "Status update failed", description: error.message, variant: "destructive" });
                                  return;
                                }
                                invalidateLeadRelatedQueries(queryClient);
                                queryClient.invalidateQueries({ queryKey: ["lead-activities", lead.id] });
                                logActivity({ entity: "lead", entityId: lead.id, action: "status_changed", metadata: { name: lead.name, from: oldStatus, to: v } });
                                executeAutomationRules({
                                  triggerEvent: "lead_status_changed",
                                  entityId: lead.id,
                                  entityData: {
                                    _entity_type: "lead",
                                    id: lead.id,
                                    name: lead.name,
                                    email: lead.email || "",
                                    status: v,
                                    assigned_to: lead.assigned_to || null,
                                  },
                                  oldData: { status: oldStatus },
                                });
                                void supabase.from("lead_activities").insert({
                                  lead_id: lead.id,
                                  type: "note",
                                  content: `Status changed from ${getLeadStatusConfig(oldStatus).label} to ${getLeadStatusConfig(v).label}`,
                                  created_by: profile?.id || null,
                                });
                                sendStatusEmail({ entity: "lead", entityName: lead.name, oldStatus, newStatus: v, assignedTo: lead.assigned_to });
                              }}
                            >
                              <SelectTrigger className={cn("h-6 w-fit min-w-[88px] justify-center rounded-full px-2.5 py-0 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90 [&>svg]:hidden", statusConf.color)}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {Object.entries(LEAD_STATUS_CONFIG)
                                  .filter(([key]) => key !== "rejected")
                                  .map(([key, config]) => (
                                    <SelectItem key={key} value={key}>{config.label}</SelectItem>
                                  ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap", statusConf.color)}>
                              {statusConf.label}
                            </span>
                          )}
                        </div>

                        {lead.sub_status && lead.sub_status !== "none" && (
                          <div className="truncate text-[11px] leading-tight text-muted-foreground">
                            {getLeadSubStatusConfig(lead.sub_status).label}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle whitespace-nowrap">
                      <LeadTimerBadge lead={lead} compact />
                    </td>
                    <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                      {isOwnerOrAdmin ? (
                        <Select
                          value={lead.assigned_to || "unassigned"}
                          disabled={updateLead.isPending}
                          onValueChange={async (v) => {
                            const nextAssignee = v === "unassigned" ? null : v;
                            if (nextAssignee === (lead.assigned_to || null)) return;
                            await updateLead.mutateAsync({
                              leadId: lead.id,
                              updates: { assigned_to: nextAssignee },
                            });
                            const member = teamMembers.find((m) => m.id === nextAssignee);
                            logActivity({
                              entity: "lead",
                              entityId: lead.id,
                              action: "assigned",
                              metadata: { name: lead.name, to: member?.name || "Unassigned" },
                            });
                            void supabase.from("lead_activities").insert({
                              lead_id: lead.id,
                              type: "funnel",
                              content: nextAssignee ? `Assigned to ${member?.name || "member"}` : "Lead unassigned",
                              created_by: profile?.id || null,
                            });
                            if (nextAssignee) {
                              notifyLeadAssignmentInApp({
                                leadName: lead.name,
                                assignedToId: nextAssignee,
                                assignedToName: member?.name,
                              });
                              notifyLeadAssigned({
                                leadName: lead.name,
                                assignedToId: nextAssignee,
                                assignedToName: member?.name,
                              });
                            }
                          }}
                        >
                          <SelectTrigger className="-mx-2 h-8 w-[144px] rounded-md border-transparent bg-transparent px-2 text-[12px] text-foreground hover:border-border/60 hover:bg-muted/50 [&>span]:!flex [&>span]:min-w-0 [&>span]:items-center [&>span]:gap-2 [&>svg]:hidden">
                            <span className="flex min-w-0 items-center gap-2">
                              {lead.assigned_to ? (
                                <span className={cn(
                                  "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-sans text-[9px] font-semibold",
                                  getAvatarTone(assignedName)
                                )}>
                                  {getInitials(assignedName)}
                                </span>
                              ) : null}
                              <span className={cn("truncate", !lead.assigned_to && "text-muted-foreground")}>
                                {assignedName}
                              </span>
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Unassigned</SelectItem>
                            {teamMembers.map((m) => (
                              <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="inline-flex min-w-0 items-center gap-2 text-[12px] text-foreground">
                          {lead.assigned_to ? (
                            <span className={cn(
                              "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-sans text-[9px] font-semibold",
                              getAvatarTone(assignedName)
                            )}>
                              {getInitials(assignedName)}
                            </span>
                          ) : null}
                          <span className={cn("truncate", !lead.assigned_to && "text-muted-foreground")}>
                            {assignedName}
                          </span>
                        </span>
                      )}
                    </td>
                    <td
                      className="px-4 py-3 text-right align-middle font-sans text-[12px] tabular-nums text-muted-foreground whitespace-nowrap"
                      title={lead.created_at ? new Date(lead.created_at).toLocaleString("en-IN") : undefined}
                    >
                      {formatCompactDate(lead.created_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {!isLoading && (
        <div className="flex items-center justify-between pt-1">
          <p className="text-xs tabular-nums text-muted-foreground">
            {totalCount > 0 ? `Showing ${startItem}–${endItem} of ${totalCount} leads` : "No leads found"}
          </p>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-xs tabular-nums text-muted-foreground">Page {page} of {totalPages}</span>
              <Button variant="outline" size="sm" className="h-8 w-8 p-0" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" className="h-8 w-8 p-0" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      )}
      </>
      )}

      <NewLeadDrawer open={drawerOpen} onOpenChange={setDrawerOpen} />
      <ImportLeadsDialog open={importOpen} onOpenChange={setImportOpen} />

      <AlertDialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Assign {selected.size} lead{selected.size !== 1 ? "s" : ""}</AlertDialogTitle>
            <AlertDialogDescription>Select a team member to assign the selected leads to.</AlertDialogDescription>
          </AlertDialogHeader>
          <Select value={bulkAssignTo} onValueChange={setBulkAssignTo}>
            <SelectTrigger className="w-full border-border"><SelectValue placeholder="Select team member" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="unassigned">Unassigned</SelectItem>
              {teamMembers.map((m) => (<SelectItem key={m.id} value={m.id}>{m.name} ({m.role})</SelectItem>))}
            </SelectContent>
          </Select>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setBulkAssignTo("")}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!bulkAssignTo || bulkAssign.isPending} onClick={(e) => { e.preventDefault(); bulkAssign.mutate(); }}>
              {bulkAssign.isPending ? "Assigning..." : "Assign"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selected.size} lead{selected.size !== 1 ? "s" : ""}?</AlertDialogTitle>
            <AlertDialogDescription>This will soft-delete the selected leads.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={bulkDelete.isPending} onClick={(e) => { e.preventDefault(); bulkDelete.mutate(); }}>
              {bulkDelete.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={statusDialogOpen} onOpenChange={setStatusDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change status for {selected.size} lead{selected.size !== 1 ? "s" : ""}</AlertDialogTitle>
            <AlertDialogDescription>Select a new status to apply to all selected leads.</AlertDialogDescription>
          </AlertDialogHeader>
          <Select value={bulkStatus} onValueChange={setBulkStatus}>
            <SelectTrigger className="w-full border-border"><SelectValue placeholder="Select status" /></SelectTrigger>
            <SelectContent>
              {Object.entries(LEAD_STATUS_CONFIG)
                .filter(([key]) => key !== "rejected")
                .map(([key, config]) => (
                  <SelectItem key={key} value={key}>
                    <div className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", config.color.split(" ")[0])} />
                      {config.label}
                    </div>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setBulkStatus("")}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!bulkStatus || bulkStatusChange.isPending} onClick={(e) => { e.preventDefault(); bulkStatusChange.mutate(); }}>
              {bulkStatusChange.isPending ? "Updating..." : "Update Status"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PriorityTierChangeDialog
        open={!!pendingPriorityChange}
        onOpenChange={(open) => {
          if (!open) setPendingPriorityChange(null);
        }}
        leadName={pendingPriorityChange?.leadName || ""}
        currentTier={pendingPriorityChange?.fromTier}
        targetTier={pendingPriorityChange?.toTier || null}
        isPending={priorityMutation.isPending}
        onConfirm={async (reason) => {
          if (!pendingPriorityChange) return;
          await priorityMutation.mutateAsync({ ...pendingPriorityChange, reason });
        }}
      />

      <RejectLeadDialog
        open={pendingRejectLeads.length > 0}
        onOpenChange={(open) => {
          if (!open) setPendingRejectLeads([]);
        }}
        leadName={pendingRejectLeads[0]?.name || ""}
        leadCount={pendingRejectLeads.length}
        isPending={rejectMutation.isPending}
        onConfirm={async (reasons, notes) => {
          await rejectMutation.mutateAsync({ reasons, notes });
        }}
      />

      <MeetingQualificationDialog
        open={!!pendingWonLead}
        onOpenChange={(open) => {
          if (!open) setPendingWonLead(null);
        }}
        lead={pendingWonLead}
        mode="won"
        onSaved={() => {
          invalidateLeadRelatedQueries(queryClient);
          if (pendingWonLead?.id) {
            queryClient.invalidateQueries({ queryKey: ["lead-activities", pendingWonLead.id] });
          }
        }}
        onSwitchToLost={(currentScore) => {
          if (!pendingWonLead) return;
          const target = pendingWonLead;
          setPendingWonLead(null);
          setPendingLostLeads([{
            id: target.id,
            name: target.name,
            status: target.status,
            assigned_to: target.assigned_to,
            scorecard_total: currentScore,
          }]);
        }}
      />

      <LeadLostDialog
        open={pendingLostLeads.length > 0}
        onOpenChange={(open) => {
          if (!open) setPendingLostLeads([]);
        }}
        leadName={pendingLostLeads[0]?.name || ""}
        leadCount={pendingLostLeads.length}
        currentScore={pendingLostLeads[0]?.scorecard_total}
        isPending={lostMutation.isPending}
        onConfirm={async (lostCode, notes) => {
          await lostMutation.mutateAsync({ lostCode, notes });
        }}
      />
      <LeadEvidenceDialog
        open={!!evidenceModal}
        onOpenChange={(open) => {
          if (!open) setEvidenceModal(null);
        }}
        mode={evidenceModal?.mode || "outreach"}
        lead={evidenceModal?.lead || null}
      />
    </div>
  );
};

export default LeadsPage;
