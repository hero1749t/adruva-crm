import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { getAssignmentVisibilityMode } from "@/lib/assignment-visibility";
import { useDebounce } from "@/hooks/use-debounce";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { notifyLeadAssigned } from "@/lib/email-notifications";
import { notifyLeadAssignmentInApp } from "@/lib/in-app-notifications";
import { LeadPdfAttachments } from "@/components/leads/LeadPdfAttachments";
import {
  PriorityTierChangeDialog,
  updateLeadPriorityWithReason,
} from "@/components/leads/PriorityTierChangeDialog";
import { RejectLeadDialog, rejectLeadsWithCriteria } from "@/components/leads/RejectLeadDialog";
import { LeadLostDialog, markLeadsAsLost } from "@/components/leads/LeadLostDialog";
import { MeetingQualificationDialog } from "@/components/leads/MeetingQualificationDialog";
import { ConvertToClientDialog } from "@/components/leads/ConvertToClientDialog";
import {
  PRIORITY_TIER_MAP,
  PRIORITY_TIER_OPTIONS,
  getLeadGateCount,
  hasPassedWonQualification,
  type PriorityTier,
  type RejectionCriterionKey,
} from "@/lib/lead-config";
import { cn } from "@/lib/utils";
import { buildGmailComposeHref, buildTelHref, buildWhatsAppHref } from "@/lib/contact-validation";
import {
  CalendarCheck,
  Search,
  FileText,
  ExternalLink,
  ArrowLeft,
  Calendar,
  StickyNote,
  Check,
  X,
  ClipboardCheck,
  UserCheck,
  Phone,
  Mail,
  MessageSquare,
  MoreHorizontal,
  SlidersHorizontal,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Calendar as DatePickerCalendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Interactive date-time picker that opens a calendar popup when clicked. */
function MeetingSchedulePicker({
  value,
  disabled,
  onSave,
}: {
  value: string | null | undefined;
  disabled?: boolean;
  onSave: (nextIso: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const currentDate = value ? new Date(value) : undefined;
  const isValidDate = Boolean(currentDate && !Number.isNaN(currentDate.getTime()));
  const initialTime = isValidDate && currentDate ? format(currentDate, "HH:mm") : "10:00";
  const [draftDate, setDraftDate] = useState<Date | undefined>(isValidDate ? currentDate : undefined);
  const [draftTime, setDraftTime] = useState(initialTime);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const parsed = value ? new Date(value) : undefined;
      const valid = Boolean(parsed && !Number.isNaN(parsed.getTime()));
      setDraftDate(valid ? parsed : undefined);
      setDraftTime(valid && parsed ? format(parsed, "HH:mm") : "10:00");
    }
    setOpen(nextOpen);
  };

  const combineLocalIso = (date: Date, timeStr: string) => {
    const [hStr = "10", mStr = "00"] = timeStr.split(":");
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Number(hStr) || 0, Number(mStr) || 0, 0, 0);
    return next.toISOString();
  };

  const handleApply = () => {
    if (!draftDate) return;
    onSave(combineLocalIso(draftDate, draftTime));
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="h-8 w-44 justify-start gap-2 border-border bg-muted/30 px-2.5 text-left text-xs font-normal"
        >
          <Calendar className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className={cn("truncate", !isValidDate && "text-muted-foreground")}>
            {isValidDate && currentDate ? format(currentDate, "dd MMM yyyy, hh:mm a") : "Pick date & time"}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="z-50 w-auto border-border bg-card p-3" align="start">
        <DatePickerCalendar
          mode="single"
          selected={draftDate}
          onSelect={(date) => setDraftDate(date)}
          initialFocus
        />
        <div className="mt-2 flex items-center gap-2 border-t border-border pt-2">
          <Input
            type="time"
            value={draftTime}
            onChange={(e) => setDraftTime(e.target.value || "10:00")}
            className="h-8 flex-1 border-border bg-muted/30 text-xs"
          />
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs text-muted-foreground"
              onClick={() => {
                onSave(null);
                setOpen(false);
              }}
            >
              Clear
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="h-8 px-3 text-xs"
            disabled={!draftDate}
            onClick={handleApply}
          >
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const MeetingsPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { can, isOwner } = usePermissions();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 350);
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [assignedFilter, setAssignedFilter] = useState<string>("all");
  const [pdfLead, setPdfLead] = useState<{ id: string; name: string; canEdit: boolean } | null>(null);
  const [notesLead, setNotesLead] = useState<{ id: string; name: string; notes: string; canEdit: boolean } | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [pendingPriorityChange, setPendingPriorityChange] = useState<{
    leadId: string;
    leadName: string;
    fromTier: string | null | undefined;
    toTier: PriorityTier;
  } | null>(null);
  const [qualLead, setQualLead] = useState<any | null>(null);
  const [convertLead, setConvertLead] = useState<any | null>(null);
  const [rejectLead, setRejectLead] = useState<{ id: string; name: string; status: string; assigned_to?: string | null } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [lostLead, setLostLead] = useState<{ id: string; name: string; status: string; assigned_to?: string | null; scorecard_total?: number | null } | null>(null);
  const [markingLost, setMarkingLost] = useState(false);

  const canEditMeetings = can("meetings", "edit") || isOwner;
  const visibilityMode = getAssignmentVisibilityMode(profile);

  const { data: meetings = [], isLoading } = useQuery({
    queryKey: ["meetings", priorityFilter, assignedFilter, debouncedSearch],
    queryFn: async () => {
      let query = supabase
        .from("leads")
        .select("*, profiles!leads_assigned_to_fkey(id, name)")
        .eq("is_deleted", false)
        .eq("moved_to_meeting", true)
        .order("moved_to_meeting_at", { ascending: false, nullsFirst: false });

      if (visibilityMode === "own_only" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
        query = query.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
      }

      if (priorityFilter !== "all") {
        if (priorityFilter === "unset") query = query.is("priority_tier", null);
        else query = query.eq("priority_tier", priorityFilter);
      }

      if (visibilityMode === "all" && assignedFilter !== "all") {
        if (assignedFilter === "unassigned") query = query.is("assigned_to", null);
        else query = query.eq("assigned_to", assignedFilter);
      }

      if (debouncedSearch) {
        query = query.or(
          `name.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%,phone.ilike.%${debouncedSearch}%,company_name.ilike.%${debouncedSearch}%`
        );
      }

      const { data, error } = await query;
      if (error) throw error;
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

  const leadIds = meetings.map((m) => m.id);
  const { data: attachmentsByLead = {} } = useQuery({
    queryKey: ["lead-attachments-counts", leadIds],
    enabled: leadIds.length > 0,
    queryFn: async () => {
      const [legacyRes, docsRes] = await Promise.all([
        supabase.from("lead_attachments").select("id, lead_id, file_name, file_path").in("lead_id", leadIds),
        supabase.from("crm_documents").select("id, lead_id, file_name, storage_path").in("lead_id", leadIds),
      ]);
      const grouped: Record<string, { id: string; file_name: string }[]> = {};
      const seen = new Set<string>();
      for (const row of docsRes.data || []) {
        if (!row.lead_id) continue;
        seen.add(`${row.lead_id}:${row.storage_path}`);
        if (!grouped[row.lead_id]) grouped[row.lead_id] = [];
        grouped[row.lead_id].push({ id: row.id, file_name: row.file_name });
      }
      for (const row of legacyRes.data || []) {
        if (seen.has(`${row.lead_id}:${row.file_path}`)) continue;
        if (!grouped[row.lead_id]) grouped[row.lead_id] = [];
        grouped[row.lead_id].push({ id: row.id, file_name: row.file_name });
      }
      return grouped;
    },
  });

  const updateMeetingLead = useMutation({
    mutationFn: async ({ leadId, updates }: { leadId: string; updates: Record<string, unknown> }) => {
      const { error } = await supabase.from("leads").update(updates as any).eq("id", leadId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast({ title: "Meeting updated" });
    },
    onError: (err: Error) => {
      toast({ title: "Update failed", description: err.message, variant: "destructive" });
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
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
      queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast({ title: "Priority tier updated" });
      setPendingPriorityChange(null);
    },
    onError: (err: Error) => {
      toast({ title: "Priority update failed", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            <CalendarCheck className="h-6 w-6 text-primary" /> Meeting
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {meetings.length} meeting{meetings.length !== 1 ? "s" : ""} booked · qualify, win, and convert to Client
          </p>
        </div>
        <Button variant="outline" size="sm" className="gap-2 self-start whitespace-nowrap" onClick={() => navigate("/leads")}>
          <ArrowLeft className="h-4 w-4" /> Back to Leads
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search meetings..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-border bg-muted/30 pl-9 text-sm"
          />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-lg px-3 text-xs font-medium">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters
              {(priorityFilter !== "all" || assignedFilter !== "all") && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
                  {(priorityFilter !== "all" ? 1 : 0) + (assignedFilter !== "all" ? 1 : 0)}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[280px] space-y-3 border-border bg-card p-3.5 shadow-xl">
            <p className="text-xs font-semibold text-foreground">Filter Meetings</p>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Priority</label>
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger className="h-8 border-border bg-muted/30 text-xs">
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
            {isOwner && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Assigned Owner</label>
                <Select value={assignedFilter} onValueChange={setAssignedFilter}>
                  <SelectTrigger className="h-8 border-border bg-muted/30 text-xs">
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
            {(priorityFilter !== "all" || assignedFilter !== "all") && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-full text-xs text-muted-foreground"
                onClick={() => {
                  setPriorityFilter("all");
                  setAssignedFilter("all");
                }}
              >
                Reset filters
              </Button>
            )}
          </PopoverContent>
        </Popover>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground whitespace-nowrap">Lead</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground whitespace-nowrap">Schedule</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground whitespace-nowrap">Qualification</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground whitespace-nowrap">Owner</th>
              <th className="px-4 py-3 text-right font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground whitespace-nowrap">Action</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-border/50">
                  {Array.from({ length: 5 }).map((_, j) => (
                    <td key={j} className="px-4 py-3.5"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></td>
                  ))}
                </tr>
              ))
            ) : meetings.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-12 text-center text-muted-foreground">
                  No meetings booked yet. Move an In Progress lead to Meeting Booked to see it here.
                </td>
              </tr>
            ) : (
              meetings.map((lead) => {
                const priorityConf =
                  lead.priority_tier && lead.priority_tier in PRIORITY_TIER_MAP
                    ? PRIORITY_TIER_MAP[lead.priority_tier as PriorityTier]
                    : null;
                const leadAttachments = attachmentsByLead[lead.id] || [];
                const canManageRow = canEditMeetings || lead.assigned_to === profile?.id;
                const assignedName = (lead as any).profiles?.name || "Unassigned";
                const leadInitials = (lead.name || "L")
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() || "")
                  .join("");
                const ownerInitials =
                  assignedName !== "Unassigned"
                    ? assignedName
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((w: string) => w[0]?.toUpperCase() || "")
                        .join("")
                    : "—";
                const gatesPassed = getLeadGateCount(lead);
                const scoreTotal = lead.scorecard_total ?? 0;
                const passedQual = hasPassedWonQualification(lead);

                return (
                  <tr key={lead.id} className="border-b border-border/50 transition-colors hover:bg-muted/20">
                    {/* 1. LEAD */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 font-display text-xs font-bold text-primary">
                          {leadInitials}
                        </span>
                        <div className="min-w-0">
                          <button
                            type="button"
                            className="block max-w-[260px] truncate text-left text-sm font-semibold text-foreground hover:text-primary"
                            onClick={() => navigate(`/leads/${lead.id}`)}
                            title={lead.name}
                          >
                            {lead.name}
                          </button>
                          <div className="mt-1 flex items-center gap-2">
                            <span className="max-w-[180px] truncate text-[11px] text-muted-foreground">
                              {lead.email || lead.phone || "—"}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {buildTelHref(lead.phone) && (
                                <a
                                  href={buildTelHref(lead.phone)!}
                                  title={`Call ${lead.phone}`}
                                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                                >
                                  <Phone className="h-2.5 w-2.5" />
                                </a>
                              )}
                              {buildWhatsAppHref(lead.phone) && (
                                <a
                                  href={buildWhatsAppHref(lead.phone)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`WhatsApp ${lead.phone}`}
                                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-green-500/30 bg-green-500/10 text-green-600 hover:bg-green-500/20 dark:text-green-400"
                                >
                                  <MessageSquare className="h-2.5 w-2.5" />
                                </a>
                              )}
                              {lead.email && (
                                <a
                                  href={buildGmailComposeHref(lead.email) || `mailto:${lead.email}`}
                                  target={buildGmailComposeHref(lead.email) ? "_blank" : undefined}
                                  rel={buildGmailComposeHref(lead.email) ? "noopener noreferrer" : undefined}
                                  title={`Compose email to ${lead.email}`}
                                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20"
                                >
                                  <Mail className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* 2. SCHEDULE */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {canManageRow ? (
                        <MeetingSchedulePicker
                          value={lead.meeting_at}
                          disabled={updateMeetingLead.isPending}
                          onSave={(nextVal) => {
                            if (nextVal !== (lead.meeting_at || null)) {
                              updateMeetingLead.mutate({ leadId: lead.id, updates: { meeting_at: nextVal } });
                            }
                          }}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {lead.meeting_at ? new Date(lead.meeting_at).toLocaleString() : "Not scheduled"}
                        </span>
                      )}
                    </td>

                    {/* 3. QUALIFICATION + Notes & PDFs links */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex flex-col gap-1.5">
                        <button
                          type="button"
                          disabled={!canManageRow}
                          onClick={() => setQualLead(lead)}
                          className={cn(
                            "inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold transition-colors disabled:opacity-60",
                            passedQual
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                              : "border-amber-500/40 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                          )}
                          title="Open 5-Gate & 21-Point Qualification Scorecard"
                        >
                          <ClipboardCheck className="h-3 w-3 shrink-0" />
                          {gatesPassed}/5 · {scoreTotal}/21
                        </button>
                        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 hover:text-foreground"
                            onClick={() => {
                              setNotesLead({
                                id: lead.id,
                                name: lead.name,
                                notes: lead.meeting_notes || "",
                                canEdit: canManageRow,
                              });
                              setNotesDraft(lead.meeting_notes || "");
                            }}
                          >
                            <StickyNote className="h-3 w-3" />
                            <span>{lead.meeting_notes ? "Notes" : "Add note"}</span>
                          </button>
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 hover:text-foreground"
                            onClick={() => setPdfLead({ id: lead.id, name: lead.name, canEdit: canManageRow })}
                          >
                            <FileText className="h-3 w-3" />
                            <span>
                              {leadAttachments.length} PDF{leadAttachments.length !== 1 ? "s" : ""}
                            </span>
                          </button>
                        </div>
                      </div>
                    </td>

                    {/* 4. OWNER + Priority Chip */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-[10px] font-semibold text-foreground">
                          {ownerInitials}
                        </span>
                        <span className="max-w-[120px] truncate text-xs font-medium text-foreground">
                          {assignedName}
                        </span>
                        {lead.priority_tier && (
                          <span
                            className={cn(
                              "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                              priorityConf?.color || "border-border bg-muted text-muted-foreground"
                            )}
                          >
                            {lead.priority_tier}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 5. ACTION */}
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {lead.converted_client_id ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1 border-emerald-500/40 bg-emerald-500/10 px-3 text-xs text-emerald-700 whitespace-nowrap dark:text-emerald-300"
                            onClick={() => navigate(`/clients/${lead.converted_client_id}`)}
                          >
                            <UserCheck className="h-3.5 w-3.5 shrink-0" /> Client
                          </Button>
                        ) : lead.status === "meeting_booked" && canManageRow ? (
                          <Button
                            size="sm"
                            className="h-8 gap-1 bg-emerald-600 px-3 text-xs text-white whitespace-nowrap hover:bg-emerald-500"
                            onClick={() =>
                              updateMeetingLead.mutate({
                                leadId: lead.id,
                                updates: { status: "lead_won", moved_to_meeting: true },
                              })
                            }
                          >
                            <Check className="h-3.5 w-3.5 shrink-0" /> Lead Won
                          </Button>
                        ) : canManageRow ? (
                          <Button
                            size="sm"
                            disabled={!passedQual}
                            title={
                              passedQual
                                ? "Convert qualified lead to Client"
                                : "Complete 5/5 Gates & >= 12/21 Score before converting to Client"
                            }
                            className="h-8 gap-1 bg-[#2563EB] px-3 text-xs text-white whitespace-nowrap hover:bg-[#1D4ED8]"
                            onClick={() => setConvertLead(lead)}
                          >
                            <UserCheck className="h-3.5 w-3.5 shrink-0" /> Convert
                          </Button>
                        ) : null}

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              aria-label="More meeting actions"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem onClick={() => navigate(`/leads/${lead.id}`)}>
                              <ExternalLink className="mr-2 h-3.5 w-3.5" /> Open Lead
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setNotesLead({
                                  id: lead.id,
                                  name: lead.name,
                                  notes: lead.meeting_notes || "",
                                  canEdit: canManageRow,
                                });
                                setNotesDraft(lead.meeting_notes || "");
                              }}
                            >
                              <StickyNote className="mr-2 h-3.5 w-3.5" /> Meeting Notes
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setPdfLead({ id: lead.id, name: lead.name, canEdit: canManageRow })}
                            >
                              <FileText className="mr-2 h-3.5 w-3.5" /> View PDFs
                            </DropdownMenuItem>
                            {canManageRow && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() =>
                                    setLostLead({
                                      id: lead.id,
                                      name: lead.name,
                                      status: lead.status,
                                      assigned_to: lead.assigned_to,
                                      scorecard_total: lead.scorecard_total,
                                    })
                                  }
                                >
                                  <X className="mr-2 h-3.5 w-3.5" /> Mark Lead Lost
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={!!notesLead} onOpenChange={(open) => { if (!open) setNotesLead(null); }}>
        <DialogContent className="border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display">
              <StickyNote className="h-4 w-4 text-primary" />
              Meeting Notes — {notesLead?.name}
            </DialogTitle>
            <DialogDescription>
              Full discovery &amp; meeting summary. Notes stay linked to this lead cleanly without cluttering the table.
            </DialogDescription>
          </DialogHeader>
          {notesLead && (
            <div className="space-y-4">
              <Textarea
                rows={8}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                readOnly={!notesLead.canEdit}
                placeholder="Write detailed meeting summary, objections, requirements, and next steps..."
                className="min-h-[180px] border-border bg-muted/30 text-sm"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setNotesLead(null)}>
                  Close
                </Button>
                {notesLead.canEdit && (
                  <Button
                    type="button"
                    disabled={updateMeetingLead.isPending}
                    onClick={async () => {
                      await updateMeetingLead.mutateAsync({
                        leadId: notesLead.id,
                        updates: { meeting_notes: notesDraft.trim() || null },
                      });
                      setNotesLead(null);
                    }}
                  >
                    Save Notes
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!pdfLead} onOpenChange={(open) => { if (!open) setPdfLead(null); }}>
        <DialogContent className="border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Attached PDFs — {pdfLead?.name}</DialogTitle>
            <DialogDescription>
              PDF documents attached to this lead remain available during the meeting stage.
            </DialogDescription>
          </DialogHeader>
          {pdfLead && (
            <LeadPdfAttachments
              leadId={pdfLead.id}
              leadName={pdfLead.name}
              entityType="meeting"
              canEdit={pdfLead.canEdit}
              compact
            />
          )}
        </DialogContent>
      </Dialog>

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

      <MeetingQualificationDialog
        open={!!qualLead}
        onOpenChange={(open) => {
          if (!open) setQualLead(null);
        }}
        lead={qualLead}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["meetings"] });
          queryClient.invalidateQueries({ queryKey: ["leads"] });
        }}
        onSwitchToLost={(currentScore) => {
          if (!qualLead) return;
          const target = qualLead;
          setQualLead(null);
          setLostLead({
            id: target.id,
            name: target.name,
            status: target.status,
            assigned_to: target.assigned_to,
            scorecard_total: currentScore,
          });
        }}
      />

      <LeadLostDialog
        open={!!lostLead}
        onOpenChange={(open) => {
          if (!open) setLostLead(null);
        }}
        leadName={lostLead?.name || ""}
        currentScore={lostLead?.scorecard_total}
        isPending={markingLost}
        onConfirm={async (lostCode, notes) => {
          if (!lostLead) return;
          setMarkingLost(true);
          try {
            await markLeadsAsLost({
              leadsInfo: [{
                id: lostLead.id,
                name: lostLead.name,
                status: lostLead.status,
                assigned_to: lostLead.assigned_to,
              }],
              lostCode,
              notes,
              userId: profile?.id,
            });
            queryClient.invalidateQueries({ queryKey: ["meetings"] });
            queryClient.invalidateQueries({ queryKey: ["leads"] });
            queryClient.invalidateQueries({ queryKey: ["leads-kanban"] });
            queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
            toast({ title: `${lostLead.name} → Lead Lost` });
            setLostLead(null);
          } catch (err: any) {
            toast({ title: "Lead Lost update failed", description: err.message, variant: "destructive" });
          } finally {
            setMarkingLost(false);
          }
        }}
      />

      <ConvertToClientDialog
        open={!!convertLead}
        onOpenChange={(open) => {
          if (!open) setConvertLead(null);
        }}
        lead={convertLead}
        attachedPdfNames={convertLead ? (attachmentsByLead[convertLead.id] || []).map((a) => a.file_name) : []}
        onConverted={() => {
          queryClient.invalidateQueries({ queryKey: ["meetings"] });
          queryClient.invalidateQueries({ queryKey: ["leads"] });
          queryClient.invalidateQueries({ queryKey: ["clients"] });
        }}
      />

      <RejectLeadDialog
        open={!!rejectLead}
        onOpenChange={(open) => {
          if (!open) setRejectLead(null);
        }}
        leadName={rejectLead?.name || ""}
        isPending={rejecting}
        onConfirm={async (reasons: RejectionCriterionKey[], notes: string) => {
          if (!rejectLead) return;
          setRejecting(true);
          try {
            await rejectLeadsWithCriteria({
              leadsInfo: [rejectLead],
              reasons,
              notes,
              userId: profile?.id,
            });
            queryClient.invalidateQueries({ queryKey: ["meetings"] });
            queryClient.invalidateQueries({ queryKey: ["leads"] });
            queryClient.invalidateQueries({ queryKey: ["rejected-leads"] });
            toast({ title: `${rejectLead.name} → Rejected Leads` });
            setRejectLead(null);
          } catch (err: any) {
            toast({ title: "Reject failed", description: err.message, variant: "destructive" });
          } finally {
            setRejecting(false);
          }
        }}
      />
    </div>
  );
};

export default MeetingsPage;
