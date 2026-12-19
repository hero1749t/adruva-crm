import { useState, useEffect } from "react";
import { logActivity } from "@/hooks/useActivityLog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { notifyTaskAssigned } from "@/lib/email-notifications";
import { notifyTaskAssignmentInApp } from "@/lib/in-app-notifications";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Database } from "@/integrations/supabase/types";

type TaskPriority = Database["public"]["Enums"]["task_priority"];
export type LeadTaskType = "general" | "call" | "follow_up" | "discovery" | "meeting_prep" | "proposal";

export const TASK_TYPE_OPTIONS: { value: LeadTaskType; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "follow_up", label: "Follow-up" },
  { value: "discovery", label: "Discovery Call" },
  { value: "meeting_prep", label: "Meeting Prep" },
  { value: "proposal", label: "Send Proposal" },
  { value: "general", label: "General Task" },
];

interface NewTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDate: Date;
  defaultLeadId?: string;
  defaultLeadName?: string;
  defaultEntityType?: "client" | "lead";
  defaultTaskType?: LeadTaskType;
  defaultTitle?: string;
}

const NewTaskDialog = ({
  open,
  onOpenChange,
  defaultDate,
  defaultLeadId,
  defaultLeadName,
  defaultEntityType,
  defaultTaskType = "general",
  defaultTitle = "",
}: NewTaskDialogProps) => {
  const { toast } = useToast();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { can, isOwner, isAdmin } = usePermissions();
  const isOwnerOrAdmin = isOwner || isAdmin || can("tasks", "create");

  const [entityMode, setEntityMode] = useState<"client" | "lead">(
    defaultLeadId ? "lead" : defaultEntityType || "client"
  );
  const [title, setTitle] = useState(defaultTitle);
  const [clientId, setClientId] = useState("");
  const [leadId, setLeadId] = useState(defaultLeadId || "");
  const [taskType, setTaskType] = useState<LeadTaskType>(defaultTaskType);
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [deadlineDate, setDeadlineDate] = useState(() => format(defaultDate, "yyyy-MM-dd"));
  const [deadlineTime, setDeadlineTime] = useState(() => format(defaultDate, "HH:mm"));
  const [notes, setNotes] = useState("");
  const [assignedTo, setAssignedTo] = useState("");

  useEffect(() => {
    if (open) {
      setDeadlineDate(format(defaultDate, "yyyy-MM-dd"));
      setDeadlineTime(format(defaultDate, "HH:mm"));
      setEntityMode(defaultLeadId ? "lead" : defaultEntityType || "client");
      setLeadId(defaultLeadId || "");
      setTaskType(defaultLeadId && defaultTaskType === "general" ? "follow_up" : defaultTaskType);
      if (defaultLeadId && profile?.id) {
        setAssignedTo(profile.id);
      }
      if (defaultTitle) setTitle(defaultTitle);
    }
  }, [open, defaultDate, defaultLeadId, defaultEntityType, defaultTaskType, defaultTitle, profile?.id]);

  const { data: clients = [] } = useQuery({
    queryKey: ["clients-select"],
    queryFn: async () => {
      const { data } = await supabase
        .from("clients")
        .select("id, client_name")
        .in("status", ["new", "active", "paused"])
        .order("client_name");
      return data || [];
    },
    enabled: open && entityMode === "client",
  });

  const { data: leadsList = [] } = useQuery({
    queryKey: ["leads-select"],
    queryFn: async () => {
      const { data } = await supabase
        .from("leads")
        .select("id, name, company_name, status")
        .eq("is_deleted", false)
        .not("status", "in", "(rejected,lead_lost)")
        .order("name");
      return data || [];
    },
    enabled: open && entityMode === "lead" && !defaultLeadId,
  });

  const { data: teamMembers = [] } = useQuery({
    queryKey: ["team-select"],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, name")
        .eq("status", "active")
        .order("name");
      return data || [];
    },
    enabled: open,
  });

  // Auto-assign to self for team members
  useEffect(() => {
    if (open && !isOwnerOrAdmin && profile?.id) {
      setAssignedTo(profile.id);
    }
  }, [open, isOwnerOrAdmin, profile?.id]);

  const resolvedDeadline = deadlineDate
    ? new Date(`${deadlineDate}T${deadlineTime || format(defaultDate, "HH:mm")}:00`)
    : defaultDate;

  const createTask = useMutation({
    mutationFn: async () => {
      const targetLeadId = entityMode === "lead" ? leadId : null;
      const targetClientId = entityMode === "client" ? clientId : null;
      const { data, error } = await supabase
        .from("tasks")
        .insert({
          task_title: title.trim(),
          client_id: targetClientId,
          lead_id: targetLeadId,
          task_type: taskType,
          priority,
          deadline: resolvedDeadline.toISOString(),
          assigned_to: assignedTo || null,
          notes: notes.trim() || null,
          status: "pending",
        } as any)
        .select("id")
        .single();
      if (error) throw error;

      if (targetLeadId) {
        await supabase.from("lead_activities").insert({
          lead_id: targetLeadId,
          type: "task",
          content: `Scheduled ${TASK_TYPE_OPTIONS.find((t) => t.value === taskType)?.label || "Follow-up"}: "${title.trim()}" (Due ${format(resolvedDeadline, "MMM d, h:mm a")})`,
          created_by: profile?.id || null,
        });
        await supabase
          .from("leads")
          .update({ next_followup_at: resolvedDeadline.toISOString() })
          .eq("id", targetLeadId);
      }

      return { id: data.id, targetLeadId };
    },
    onSuccess: (result) => {
      logActivity({ entity: "task", entityId: result.id, action: "created", metadata: { name: title, lead_id: result.targetLeadId } });
      toast({ title: "Task created", description: `"${title}" added for ${format(resolvedDeadline, "MMM d, yyyy")}` });

      if (assignedTo) {
        const member = teamMembers.find((m) => m.id === assignedTo);
        const client = clients.find((c) => c.id === clientId);
        const leadObj = leadsList.find((l) => l.id === leadId);
        const targetName =
          entityMode === "lead"
            ? defaultLeadName || leadObj?.company_name || leadObj?.name || "Lead"
            : client?.client_name;

        notifyTaskAssignmentInApp({
          taskId: result.id,
          taskTitle: title,
          assignedToId: assignedTo,
          assignedToName: member?.name,
          clientName: targetName,
        });
        notifyTaskAssigned({
          taskTitle: title,
          assignedToId: assignedTo,
          assignedToName: member?.name,
          clientName: targetName,
          deadline: resolvedDeadline.toISOString(),
        });
      }

      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (result.targetLeadId) {
        queryClient.invalidateQueries({ queryKey: ["lead-tasks", result.targetLeadId] });
        queryClient.invalidateQueries({ queryKey: ["lead-activities", result.targetLeadId] });
      }
      resetAndClose();
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const resetAndClose = () => {
    setTitle("");
    setClientId("");
    if (!defaultLeadId) setLeadId("");
    setPriority("medium");
    setNotes("");
    setAssignedTo("");
    onOpenChange(false);
  };

  const canSubmit = Boolean(title.trim() && (entityMode === "lead" ? leadId : clientId));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">
            {defaultLeadId ? `Schedule Follow-up — ${defaultLeadName || "Lead"}` : `New Task — ${format(resolvedDeadline, "MMM d, yyyy")}`}
          </DialogTitle>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) createTask.mutate();
          }}
          className="space-y-4"
        >
          {!defaultLeadId && (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/20 p-1">
              <button
                type="button"
                onClick={() => setEntityMode("client")}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  entityMode === "client" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Client Task
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntityMode("lead");
                  if (taskType === "general") setTaskType("call");
                }}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  entityMode === "lead" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Lead Call / Follow-up
              </button>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="task-title">Title</Label>
            <Input
              id="task-title"
              placeholder={entityMode === "lead" ? "e.g. Discovery call with decision maker" : "e.g. Monthly SEO report"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            {entityMode === "client" ? (
              <div className="space-y-2">
                <Label>Client</Label>
                <Select value={clientId} onValueChange={setClientId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select client" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.client_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Lead</Label>
                {defaultLeadId ? (
                  <Input value={defaultLeadName || defaultLeadId} disabled className="bg-muted/40 text-xs" />
                ) : (
                  <Select value={leadId} onValueChange={setLeadId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select lead" />
                    </SelectTrigger>
                    <SelectContent>
                      {leadsList.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.company_name ? `${l.name} (${l.company_name})` : l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>Task Type</Label>
              <Select value={taskType} onValueChange={(v) => setTaskType(v as LeadTaskType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className={defaultLeadId ? "grid grid-cols-3 gap-3" : "grid grid-cols-3 gap-3"}>
            <div className="space-y-2">
              <Label htmlFor="task-deadline">Date</Label>
              <Input
                id="task-deadline"
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="task-time">Time</Label>
              <Input
                id="task-time"
                type="time"
                value={deadlineTime}
                onChange={(e) => setDeadlineTime(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="urgent">Urgent</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {!defaultLeadId && isOwnerOrAdmin && (
            <div className="space-y-2">
              <Label>Assign to</Label>
              <Select value={assignedTo} onValueChange={setAssignedTo}>
                <SelectTrigger>
                  <SelectValue placeholder="Unassigned" />
                </SelectTrigger>
                <SelectContent>
                  {teamMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="task-notes">Notes (optional)</Label>
            <Textarea
              id="task-notes"
              placeholder="Call script notes, meeting prep checklist, etc."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={resetAndClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit || createTask.isPending}>
              {createTask.isPending ? "Creating…" : "Create Task"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default NewTaskDialog;
