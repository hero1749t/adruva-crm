import { useState } from "react";
import {
  DndContext,
  DragOverlay,
  DragStartEvent,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
} from "@dnd-kit/core";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { logActivity } from "@/hooks/useActivityLog";
import { sendStatusEmail } from "@/lib/send-status-email";
import { executeAutomationRules } from "@/lib/automation-engine";
import { RejectLeadDialog, rejectLeadsWithCriteria } from "./RejectLeadDialog";
import { MeetingQualificationDialog } from "./MeetingQualificationDialog";
import { LeadLostDialog, markLeadsAsLost } from "./LeadLostDialog";
import { LeadEvidenceDialog, type LeadEvidenceDialogMode } from "./LeadEvidenceDialog";
import { canUserAcceptOrRejectNewLead, type RejectionCriterionKey } from "@/lib/lead-config";
import KanbanColumn from "./KanbanColumn";
import KanbanCard from "./KanbanCard";

const COLUMNS = [
  {
    id: "new_lead",
    label: "New Lead",
    color: "border-muted-foreground/30",
    bgTint: "bg-surface/50",
    countColor: "bg-muted text-muted-foreground",
  },
  {
    id: "accepted",
    label: "Accepted",
    color: "border-emerald-500",
    bgTint: "bg-emerald-500/[0.04]",
    countColor: "bg-emerald-500/20 text-emerald-500",
  },
  {
    id: "contacted",
    label: "Contacted",
    color: "border-sky-500",
    bgTint: "bg-sky-500/[0.04]",
    countColor: "bg-sky-500/20 text-sky-500",
  },
  {
    id: "in_progress",
    label: "In Progress",
    color: "border-warning/40",
    bgTint: "bg-warning/[0.03]",
    countColor: "bg-warning/15 text-warning",
  },
  {
    id: "meeting_booked",
    label: "Meeting Booked",
    color: "border-violet-500",
    bgTint: "bg-violet-500/[0.05]",
    countColor: "bg-violet-500/20 text-violet-400",
  },
  {
    id: "lead_won",
    label: "Lead Won",
    color: "border-success",
    bgTint: "bg-success/[0.06]",
    countColor: "bg-success/20 text-success",
  },
  {
    id: "lead_lost",
    label: "Lead Lost",
    color: "border-destructive",
    bgTint: "bg-destructive/[0.06]",
    countColor: "bg-destructive/20 text-destructive",
  },
] as const;

function invalidateLeadRelatedQueries(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["leads"] });
  queryClient.invalidateQueries({ queryKey: ["leads-kanban"] });
  queryClient.invalidateQueries({ queryKey: ["clients"] });
  queryClient.invalidateQueries({ queryKey: ["tasks"] });
  queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["clients-dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["tasks-dashboard"] });
}

interface Lead {
  id: string;
  name: string;
  company_name: string | null;
  phone: string;
  status: string;
  assigned_to: string | null;
  scorecard_total?: number | null;
  profiles?: { name: string } | null;
}

interface Props {
  leads: Lead[];
  isLoading: boolean;
}

export default function LeadsKanbanView({ leads, isLoading }: Props) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingReject, setPendingReject] = useState<Lead | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [pendingWon, setPendingWon] = useState<Lead | null>(null);
  const [pendingLost, setPendingLost] = useState<Lead | null>(null);
  const [markingLost, setMarkingLost] = useState(false);
  const [evidenceModal, setEvidenceModal] = useState<{ mode: LeadEvidenceDialogMode; lead: Lead } | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { profile } = useAuth();
  const { can, isOwner, isAdmin } = usePermissions();
  const canDrag = isOwner || isAdmin || can("leads", "update");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const activeLead = leads.find((l) => l.id === activeId);

  const grouped = COLUMNS.reduce<Record<string, Lead[]>>((acc, col) => {
    acc[col.id] = leads.filter((l) => l.status === col.id);
    return acc;
  }, {});

  const handleDragStart = (event: DragStartEvent) => {
    if (!canDrag) return;
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveId(null);
    if (!canDrag) return;
    const { active, over } = event;
    if (!over) return;

    const leadId = active.id as string;
    const newStatus = over.id as string;
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.status === newStatus) return;

    if (!COLUMNS.some((c) => c.id === newStatus)) return;

    if (newStatus === "accepted") {
      const check = canUserAcceptOrRejectNewLead(lead, profile?.id);
      if (!check.allowed) {
        toast({ title: "Cannot accept lead", description: check.reason, variant: "destructive" });
        return;
      }
    }
    if (newStatus === "contacted") {
      if (lead.status !== "accepted") {
        toast({ title: "Accept lead first", description: "Only Accepted leads can be marked Contacted.", variant: "destructive" });
        return;
      }
      setEvidenceModal({ mode: "outreach", lead });
      return;
    }
    if (newStatus === "in_progress") {
      if (lead.status !== "contacted") {
        toast({ title: "Contact lead first", description: "Leads must be Accepted, Contacted with outreach screenshots, and have Response evidence before In Progress.", variant: "destructive" });
        return;
      }
      setEvidenceModal({ mode: "response", lead });
      return;
    }
    if (newStatus === "lead_won") {
      setPendingWon(lead);
      return;
    }
    if (newStatus === "lead_lost") {
      setPendingLost(lead);
      return;
    }

    const oldStatus = lead.status;
    const { error } = await supabase.from("leads").update({ status: newStatus as any }).eq("id", leadId);
    if (error) {
      toast({ title: "Status update failed", description: error.message, variant: "destructive" });
      return;
    }
    invalidateLeadRelatedQueries(queryClient);
    queryClient.invalidateQueries({ queryKey: ["lead-activities", leadId] });
    logActivity({ entity: "lead", entityId: leadId, action: "status_changed", metadata: { name: lead.name, from: oldStatus, to: newStatus } });
    await supabase.from("lead_activities").insert({
      lead_id: leadId,
      type: "note",
      content: `Status changed to ${COLUMNS.find((c) => c.id === newStatus)?.label || newStatus}`,
      created_by: profile?.id || null,
    });
    executeAutomationRules({
      triggerEvent: "lead_status_changed",
      entityId: leadId,
      entityData: {
        _entity_type: "lead",
        id: leadId,
        name: lead.name,
        status: newStatus,
        assigned_to: lead.assigned_to || null,
      },
      oldData: { status: oldStatus },
    });
    sendStatusEmail({ entity: "lead", entityName: lead.name, oldStatus, newStatus, assignedTo: lead.assigned_to });
    toast({ title: `${lead.name} → ${COLUMNS.find((c) => c.id === newStatus)?.label}` });
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {COLUMNS.map((col) => (
          <div key={col.id} className={`space-y-3 rounded-xl border-t-2 ${col.color} ${col.bgTint} p-3`}>
            <div className="flex items-center justify-between">
              <div className="h-4 w-20 animate-pulse rounded bg-muted" />
              <div className="h-5 w-5 animate-pulse rounded-full bg-muted" />
            </div>
            <div className="h-24 animate-pulse rounded-lg bg-muted/40" />
            <div className="h-24 animate-pulse rounded-lg bg-muted/30" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {COLUMNS.map((col) => (
          <KanbanColumn
            key={col.id}
            id={col.id}
            label={col.label}
            color={col.color}
            bgTint={col.bgTint}
            countColor={col.countColor}
            leads={grouped[col.id] || []}
            canDrag={canDrag}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{
        duration: 250,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      }}>
        {activeLead ? <KanbanCard lead={activeLead} isDragging /> : null}
      </DragOverlay>
      <RejectLeadDialog
        open={!!pendingReject}
        onOpenChange={(open) => {
          if (!open) setPendingReject(null);
        }}
        leadName={pendingReject?.name || ""}
        isPending={rejecting}
        onConfirm={async (reasons: RejectionCriterionKey[], notes: string) => {
          if (!pendingReject) return;
          setRejecting(true);
          try {
            await rejectLeadsWithCriteria({
              leadsInfo: [{
                id: pendingReject.id,
                name: pendingReject.name,
                status: pendingReject.status,
                assigned_to: pendingReject.assigned_to,
              }],
              reasons,
              notes,
              userId: profile?.id,
            });
            invalidateLeadRelatedQueries(queryClient);
            queryClient.invalidateQueries({ queryKey: ["rejected-leads"] });
            toast({ title: `${pendingReject.name} → Rejected Leads` });
            setPendingReject(null);
          } catch (err: any) {
            toast({ title: "Reject failed", description: err.message, variant: "destructive" });
          } finally {
            setRejecting(false);
          }
        }}
      />
      <MeetingQualificationDialog
        open={!!pendingWon}
        onOpenChange={(open) => {
          if (!open) setPendingWon(null);
        }}
        lead={pendingWon as any}
        mode="won"
        onSaved={() => {
          invalidateLeadRelatedQueries(queryClient);
        }}
        onSwitchToLost={(currentScore) => {
          if (!pendingWon) return;
          const target = pendingWon;
          setPendingWon(null);
          setPendingLost({ ...target, scorecard_total: currentScore });
        }}
      />
      <LeadLostDialog
        open={!!pendingLost}
        onOpenChange={(open) => {
          if (!open) setPendingLost(null);
        }}
        leadName={pendingLost?.name || ""}
        currentScore={pendingLost?.scorecard_total}
        isPending={markingLost}
        onConfirm={async (lostCode, notes) => {
          if (!pendingLost) return;
          setMarkingLost(true);
          try {
            await markLeadsAsLost({
              leadsInfo: [{
                id: pendingLost.id,
                name: pendingLost.name,
                status: pendingLost.status,
                assigned_to: pendingLost.assigned_to,
              }],
              lostCode,
              notes,
              userId: profile?.id,
            });
            invalidateLeadRelatedQueries(queryClient);
            toast({ title: `${pendingLost.name} → Lead Lost` });
            setPendingLost(null);
          } catch (err: any) {
            toast({ title: "Lead Lost update failed", description: err.message, variant: "destructive" });
          } finally {
            setMarkingLost(false);
          }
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
    </DndContext>
  );
}
