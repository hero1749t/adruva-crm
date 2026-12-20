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
import { buildTelHref, buildWhatsAppHref } from "@/lib/contact-validation";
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
} from "lucide-react";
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
            {meetings.length} won lead{meetings.length !== 1 ? "s" : ""} moved to meeting with attached PDFs
          </p>
        </div>
        <Button variant="outline" size="sm" className="gap-2 self-start" onClick={() => navigate("/leads")}>
          <ArrowLeft className="h-4 w-4" /> Back to Leads
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search name, email, company..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-border bg-muted/30 pl-9 text-sm"
          />
        </div>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="h-9 w-40 border-border bg-muted/30 text-sm">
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
        {isOwner && (
          <Select value={assignedFilter} onValueChange={setAssignedFilter}>
            <SelectTrigger className="h-9 w-44 border-border bg-muted/30 text-sm">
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
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-surface">
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Lead</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Contact</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Priority</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Assigned To</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Meeting Schedule</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Meeting Notes</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Qualification</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">PDFs</th>
              <th className="px-4 py-3 text-right font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-border/50">
                  {Array.from({ length: 9 }).map((_, j) => (
                    <td key={j} className="px-4 py-3"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></td>
                  ))}
                </tr>
              ))
            ) : meetings.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center text-muted-foreground">
                  No leads in Meeting yet. Select "Lead Won" leads in the Leads tab and click "Move to Meeting".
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

                return (
                  <tr key={lead.id} className="border-b border-border/50 hover:bg-primary/[0.03]">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="text-left font-medium text-foreground hover:text-primary"
                        onClick={() => navigate(`/leads/${lead.id}`)}
                      >
                        {lead.name}
                      </button>
                      {lead.company_name && (
                        <p className="text-xs text-muted-foreground">{lead.company_name}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <div className="truncate max-w-[180px]">{lead.email}</div>
                      <div className="whitespace-nowrap">{lead.phone}</div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        {buildTelHref(lead.phone) && (
                          <a
                            href={buildTelHref(lead.phone)!}
                            title={`Call ${lead.phone}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
                          >
                            <Phone className="h-3 w-3" />
                          </a>
                        )}
                        {buildWhatsAppHref(lead.phone) && (
                          <a
                            href={buildWhatsAppHref(lead.phone)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`WhatsApp ${lead.phone}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-green-500/30 bg-green-500/10 text-green-500 hover:bg-green-500/20"
                          >
                            <MessageSquare className="h-3 w-3" />
                          </a>
                        )}
                        {lead.email && (
                          <a
                            href={`mailto:${lead.email}`}
                            title={`Email ${lead.email}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20"
                          >
                            <Mail className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {canManageRow ? (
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
                              "h-7 w-[86px] border px-2 py-0.5 font-mono text-[10px] font-semibold",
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
                            "inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold",
                            priorityConf?.color || "border-border bg-muted/40 text-muted-foreground"
                          )}
                        >
                          {lead.priority_tier || "—"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isOwner || can("meetings", "edit") ? (
                        <Select
                          value={lead.assigned_to || "unassigned"}
                          onValueChange={async (v) => {
                            const newAssignee = v === "unassigned" ? null : v;
                            await updateMeetingLead.mutateAsync({
                              leadId: lead.id,
                              updates: { assigned_to: newAssignee },
                            });
                            const member = teamMembers.find((m) => m.id === newAssignee);
                            logActivity({
                              entity: "lead",
                              entityId: lead.id,
                              action: "assigned",
                              metadata: { name: lead.name, to: member?.name || "Unassigned" },
                            });
                            if (newAssignee) {
                              notifyLeadAssignmentInApp({
                                leadName: lead.name,
                                assignedToId: newAssignee,
                                assignedToName: member?.name,
                              });
                              notifyLeadAssigned({
                                leadName: lead.name,
                                assignedToId: newAssignee,
                                assignedToName: member?.name,
                              });
                            }
                          }}
                        >
                          <SelectTrigger className="h-8 w-36 border-border bg-muted/30 text-xs">
                            <SelectValue>{assignedName}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Unassigned</SelectItem>
                            {teamMembers.map((m) => (
                              <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="text-xs text-muted-foreground">{assignedName}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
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
                    <td className="px-4 py-3 max-w-[220px]">
                      <button
                        type="button"
                        onClick={() => {
                          setNotesLead({
                            id: lead.id,
                            name: lead.name,
                            notes: lead.meeting_notes || "",
                            canEdit: canManageRow,
                          });
                          setNotesDraft(lead.meeting_notes || "");
                        }}
                        className="flex w-full items-start gap-1.5 rounded-md px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
                        title={lead.meeting_notes || "View / edit meeting notes"}
                      >
                        <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="line-clamp-2 break-words">
                          {lead.meeting_notes || "Add meeting notes..."}
                        </span>
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      {(() => {
                        const gatesPassed = getLeadGateCount(lead);
                        const scoreTotal = lead.scorecard_total ?? 0;
                        const passed = hasPassedWonQualification(lead);
                        return (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!canManageRow}
                            className={cn(
                              "h-7 gap-1.5 px-2.5 font-mono text-[10px] whitespace-nowrap",
                              passed && "border-success/50 bg-success/10 text-success"
                            )}
                            onClick={() => setQualLead(lead)}
                          >
                            <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                            {gatesPassed}/5 · {scoreTotal}/21
                          </Button>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1.5 px-2.5 text-xs whitespace-nowrap"
                        onClick={() => setPdfLead({ id: lead.id, name: lead.name, canEdit: canManageRow })}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                        {leadAttachments.length} PDF{leadAttachments.length !== 1 ? "s" : ""}
                      </Button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-nowrap items-center justify-end gap-1.5">
                        {lead.converted_client_id ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 border-success/40 bg-success/10 px-2.5 text-xs whitespace-nowrap text-success"
                            onClick={() => navigate(`/clients/${lead.converted_client_id}`)}
                          >
                            <UserCheck className="h-3.5 w-3.5 shrink-0" /> Client
                          </Button>
                        ) : lead.status === "meeting_booked" && canManageRow ? (
                          <Button
                            size="sm"
                            className="h-7 gap-1 bg-emerald-600 px-2.5 text-xs text-white whitespace-nowrap hover:bg-emerald-500"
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
                          (() => {
                            const passedQual = hasPassedWonQualification(lead);
                            return (
                              <Button
                                size="sm"
                                disabled={!passedQual}
                                title={
                                  passedQual
                                    ? "Convert qualified lead to Client"
                                    : "Complete 5/5 Gates & >= 12/21 Score before converting to Client"
                                }
                                className="h-7 gap-1 px-2.5 text-xs whitespace-nowrap"
                                onClick={() => setConvertLead(lead)}
                              >
                                <UserCheck className="h-3.5 w-3.5 shrink-0" /> Convert
                              </Button>
                            );
                          })()
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs whitespace-nowrap"
                          onClick={() => navigate(`/leads/${lead.id}`)}
                        >
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" /> Open
                        </Button>
                        {canManageRow && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs whitespace-nowrap text-destructive hover:bg-destructive/10"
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
                            Lost
                          </Button>
                        )}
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
