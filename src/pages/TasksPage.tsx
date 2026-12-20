import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search, Plus, Download, UserPlus, CheckCircle2, X, ChevronLeft, ChevronRight, User, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { notifyTaskAssigned } from "@/lib/email-notifications";
import { notifyTaskAssignmentInApp } from "@/lib/in-app-notifications";
import { cn } from "@/lib/utils";
import TaskDetailDrawer from "@/components/TaskDetailDrawer";
import NewTaskDialog from "@/components/NewTaskDialog";
import { useDebounce } from "@/hooks/use-debounce";
import { getAssignmentVisibilityMode } from "@/lib/assignment-visibility";
import { runPaymentAutomationSweep } from "@/lib/payment-automation";
import { exportTasksCsv } from "@/lib/csv-utils";

const taskPriorityConfig: Record<string, { label: string; color: string }> = {
  urgent: { label: "Urgent", color: "bg-destructive/20 text-destructive" },
  high: { label: "High", color: "bg-orange-500/20 text-orange-400" },
  medium: { label: "Medium", color: "bg-warning/20 text-warning" },
  low: { label: "Low", color: "bg-success/20 text-success" },
};

const taskStatusConfig: Record<string, { label: string; color: string }> = {
  pending: { label: "Pending", color: "bg-muted text-muted-foreground" },
  in_progress: { label: "In Progress", color: "bg-primary/20 text-primary" },
  completed: { label: "Completed", color: "bg-success/20 text-success" },
  overdue: { label: "Overdue", color: "bg-destructive/20 text-destructive" },
  paused: { label: "Paused", color: "bg-warning/20 text-warning" },
};

const TasksPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 400);
  const initialStatusParam = searchParams.get("status");
  const [viewFilter, setViewFilter] = useState<"active" | "completed">(
    initialStatusParam === "completed" ? "completed" : "active"
  );
  const [statusFilter, setStatusFilter] = useState(
    initialStatusParam && initialStatusParam !== "completed" ? initialStatusParam : "all"
  );
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assignedFilter, setAssignedFilter] = useState(searchParams.get("assigned_to") || "all");
  const [dateFilter, setDateFilter] = useState(searchParams.get("due") || "all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const perPage = 25;
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [completeDialogOpen, setCompleteDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [bulkAssignTo, setBulkAssignTo] = useState("");
  const [detailTask, setDetailTask] = useState<any | null>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { can, isOwner, isAdmin } = usePermissions();
  const canCreateTasks = can("tasks", "create") || isOwner || isAdmin;
  const canDeleteTasks = can("tasks", "delete") || isOwner || isAdmin;
  const isOwnerOrAdmin = can("tasks", "create") || can("tasks", "update") || isOwner || isAdmin;
  const canSelectTasks = isOwnerOrAdmin || canDeleteTasks;
  const showAssignedFilter = isOwner || isAdmin;
  const visibilityMode = getAssignmentVisibilityMode(profile);

  useEffect(() => {
    const paramStatus = searchParams.get("status");
    const paramAssigned = searchParams.get("assigned_to");
    const paramDue = searchParams.get("due");

    if (paramStatus === "completed") {
      setViewFilter("completed");
      setStatusFilter("all");
    } else if (paramStatus && paramStatus in taskStatusConfig) {
      setViewFilter("active");
      setStatusFilter(paramStatus);
    } else {
      setViewFilter("active");
      setStatusFilter("all");
    }

    setAssignedFilter(paramAssigned || "all");
    setDateFilter(paramDue || "all");
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    runPaymentAutomationSweep().catch(() => undefined);
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["tasks", viewFilter, statusFilter, priorityFilter, debouncedSearch, assignedFilter, dateFilter, page],
    queryFn: async () => {
      const from = (page - 1) * perPage;
      const to = from + perPage - 1;

      let query = supabase
        .from("tasks")
        .select("*, clients!tasks_client_id_fkey(client_name, company_name), leads!tasks_lead_id_fkey(id, name, company_name), profiles!tasks_assigned_to_fkey(name)", { count: "exact" })
        .order("deadline", { ascending: true })
        .range(from, to);

      if (visibilityMode === "own_only" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
        query = query.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
      }

      // Apply view filter (active vs completed)
      if (viewFilter === "active") {
        query = query.in("status", ["pending", "in_progress", "overdue", "paused"]);
      } else {
        query = query.eq("status", "completed");
      }

      if (statusFilter !== "all") query = query.eq("status", statusFilter as any);
      if (priorityFilter !== "all") query = query.eq("priority", priorityFilter as any);
      if (debouncedSearch) query = query.ilike("task_title", `%${debouncedSearch}%`);
      if (visibilityMode === "all" && assignedFilter !== "all") {
        if (assignedFilter === "unassigned") {
          query = query.is("assigned_to", null);
        } else {
          query = query.eq("assigned_to", assignedFilter);
        }
      }

      if (dateFilter !== "all") {
        const now = new Date();
        let startDate = "";
        let endDate = "";
        if (dateFilter === "today") {
          const todayPrefix = now.toISOString().split("T")[0];
          const tomorrow = new Date(now);
          tomorrow.setDate(tomorrow.getDate() + 1);
          startDate = todayPrefix;
          endDate = tomorrow.toISOString().split("T")[0];
        } else if (dateFilter === "yesterday") {
          const yesterday = new Date(now);
          yesterday.setDate(yesterday.getDate() - 1);
          startDate = yesterday.toISOString().split("T")[0];
          endDate = now.toISOString().split("T")[0];
        } else if (dateFilter === "this_week") {
          const weekStart = new Date(now);
          weekStart.setDate(now.getDate() - now.getDay());
          startDate = weekStart.toISOString().split("T")[0];
        } else if (dateFilter === "this_month") {
          startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
        }
        if (startDate) query = query.gte("deadline", startDate);
        if (endDate) query = query.lt("deadline", endDate);
      }

      const { data, count } = await query;
      return { tasks: data || [], total: count || 0 };
    },
  });

  const tasks = data?.tasks || [];
  const totalCount = data?.total || 0;
  const totalPages = Math.ceil(totalCount / perPage);

  const { data: teamMembers = [] } = useQuery({
    queryKey: ["team-members"],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, name, role")
        .eq("status", "active")
        .order("name");
      return data || [];
    },
  });

  const allSelected = tasks.length > 0 && tasks.every((t) => selected.has(t.id));

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(tasks.map((t) => t.id)));
  };

  const clearSelection = () => setSelected(new Set());

  const bulkAssign = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selected);
      const nextAssignee = bulkAssignTo === "unassigned" || !bulkAssignTo ? null : bulkAssignTo;
      const { error } = await supabase.from("tasks").update({ assigned_to: nextAssignee }).in("id", ids);
      if (error) throw error;
      const assigneeName = teamMembers.find((m) => m.id === nextAssignee)?.name || "Unassigned";
      for (const id of ids) {
        const task = tasks.find((t) => t.id === id);
        logActivity({ entity: "task", entityId: id, action: "assigned", metadata: { title: task?.task_title, to: assigneeName } });
      }
      if (nextAssignee) {
        for (const id of ids) {
          const task = tasks.find((t) => t.id === id);
          const clientName = (task as any)?.clients?.client_name;
          notifyTaskAssignmentInApp({
            taskId: id,
            taskTitle: task?.task_title || "",
            assignedToId: nextAssignee,
            assignedToName: assigneeName,
            clientName,
          });
          notifyTaskAssigned({ taskTitle: task?.task_title || "", assignedToId: nextAssignee, assignedToName: assigneeName, clientName, deadline: task?.deadline });
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast({ title: `${selected.size} task(s) reassigned` });
      clearSelection();
      setAssignDialogOpen(false);
      setBulkAssignTo("");
    },
    onError: (err: Error) => {
      toast({ title: "Assign failed", description: err.message, variant: "destructive" });
    },
  });

  const bulkComplete = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selected);
      const { error } = await supabase.from("tasks").update({ status: "completed" as any, completed_at: new Date().toISOString() }).in("id", ids);
      if (error) throw error;
      for (const id of ids) {
        const task = tasks.find((t) => t.id === id);
        logActivity({ entity: "task", entityId: id, action: "completed", metadata: { title: task?.task_title } });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast({ title: `${selected.size} task(s) marked as completed` });
      clearSelection();
      setCompleteDialogOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Complete failed", description: err.message, variant: "destructive" });
    },
  });

  const bulkDelete = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selected);
      const { error } = await supabase.from("tasks").delete().in("id", ids);
      if (error) throw error;
      for (const id of ids) {
        const task = tasks.find((t) => t.id === id);
        logActivity({ entity: "task", entityId: id, action: "deleted", metadata: { title: task?.task_title } });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast({ title: `${selected.size} task(s) deleted` });
      clearSelection();
      setDeleteDialogOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const startItem = totalCount === 0 ? 0 : (page - 1) * perPage + 1;
  const endItem = Math.min(page * perPage, totalCount);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-foreground">Tasks</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {totalCount} {visibilityMode === "all" ? "total" : "assigned"} task{totalCount !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex gap-2">
          {isOwnerOrAdmin && (
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={async () => {
                let exportQuery = supabase
                  .from("tasks")
                  .select("*, clients!tasks_client_id_fkey(client_name, company_name), profiles!tasks_assigned_to_fkey(name)")
                  .order("deadline", { ascending: true })
                  .limit(1000);
                if (visibilityMode === "own_only" && profile?.id) {
                  exportQuery = exportQuery.eq("assigned_to", profile.id);
                } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
                  exportQuery = exportQuery.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
                }
                if (viewFilter === "active") {
                  exportQuery = exportQuery.in("status", ["pending", "in_progress", "overdue", "paused"]);
                } else {
                  exportQuery = exportQuery.eq("status", "completed");
                }
                if (statusFilter !== "all") exportQuery = exportQuery.eq("status", statusFilter as any);
                if (priorityFilter !== "all") exportQuery = exportQuery.eq("priority", priorityFilter as any);
                if (debouncedSearch) exportQuery = exportQuery.ilike("task_title", `%${debouncedSearch}%`);
                if (visibilityMode === "all" && assignedFilter !== "all") {
                  exportQuery = assignedFilter === "unassigned"
                    ? exportQuery.is("assigned_to", null)
                    : exportQuery.eq("assigned_to", assignedFilter);
                }
                if (dateFilter !== "all") {
                  const now = new Date();
                  let startDate = "";
                  let endDate = "";
                  if (dateFilter === "today") {
                    startDate = now.toISOString().split("T")[0];
                  } else if (dateFilter === "yesterday") {
                    const yesterday = new Date(now);
                    yesterday.setDate(yesterday.getDate() - 1);
                    startDate = yesterday.toISOString().split("T")[0];
                    endDate = now.toISOString().split("T")[0];
                  } else if (dateFilter === "this_week") {
                    const weekStart = new Date(now);
                    weekStart.setDate(now.getDate() - now.getDay());
                    startDate = weekStart.toISOString().split("T")[0];
                  } else if (dateFilter === "this_month") {
                    startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
                  }
                  if (startDate) exportQuery = exportQuery.gte("deadline", startDate);
                  if (endDate) exportQuery = exportQuery.lt("deadline", endDate);
                }
                const { data: allRows } = await exportQuery;
                const rowsToExport = allRows || [];
                exportTasksCsv(rowsToExport);
                toast({ title: `Exported ${rowsToExport.length} task(s)` });
              }}
            >
              <Download className="h-4 w-4" /> Export
            </Button>
          )}
          {canCreateTasks && (
            <Button size="sm" className="gap-2" onClick={() => setNewTaskOpen(true)}><Plus className="h-4 w-4" /> New Task</Button>
          )}
        </div>
      </div>

      <div className="sticky top-0 z-10 -mx-6 bg-background px-6 pb-4 pt-2 space-y-4">
        <Tabs value={viewFilter} onValueChange={(v) => { setViewFilter(v as "active" | "completed"); setPage(1); }} className="w-full">
          <TabsList className="grid w-full max-w-md grid-cols-2">
            <TabsTrigger value="active">Active & Pending</TabsTrigger>
            <TabsTrigger value="completed">Completed</TabsTrigger>
          </TabsList>
        </Tabs>

        {selected.size > 0 && (
          <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 animate-in fade-in slide-in-from-top-2">
            <span className="text-sm font-medium text-foreground">{selected.size} task{selected.size !== 1 ? "s" : ""} selected</span>
            <div className="ml-auto flex items-center gap-2">
              {isOwnerOrAdmin && (
                <>
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => setCompleteDialogOpen(true)}>
                    <CheckCircle2 className="h-4 w-4" /> Complete
                  </Button>
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => setAssignDialogOpen(true)}>
                    <UserPlus className="h-4 w-4" /> Assign
                  </Button>
                </>
              )}
              {canDeleteTasks && (
                <Button variant="outline" size="sm" className="gap-2 border-destructive/30 text-destructive hover:bg-destructive/10" onClick={() => setDeleteDialogOpen(true)}>
                  <Trash2 className="h-4 w-4" /> Delete
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={clearSelection}><X className="h-4 w-4" /></Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
        {profile?.id && (profile.role === "owner" || profile.role === "admin") && (
          <Button
            variant={assignedFilter === profile.id ? "default" : "outline"}
            size="sm"
            className="h-9 gap-2"
            onClick={() => { setAssignedFilter(assignedFilter === profile.id ? "all" : profile.id); setPage(1); }}
          >
            <User className="h-4 w-4" /> My Tasks
          </Button>
        )}
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search tasks..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="h-9 border-border bg-muted/30 pl-9 text-sm" />
        </div>
        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
          <SelectTrigger className="h-9 w-36 border-border bg-muted/30 text-sm"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {Object.entries(taskStatusConfig).map(([key, config]) => (<SelectItem key={key} value={key}>{config.label}</SelectItem>))}
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={(v) => { setPriorityFilter(v); setPage(1); }}>
          <SelectTrigger className="h-9 w-36 border-border bg-muted/30 text-sm"><SelectValue placeholder="Priority" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priority</SelectItem>
            {Object.entries(taskPriorityConfig).map(([key, config]) => (<SelectItem key={key} value={key}>{config.label}</SelectItem>))}
          </SelectContent>
        </Select>
        {showAssignedFilter && (
          <Select value={assignedFilter} onValueChange={(v) => { setAssignedFilter(v); setPage(1); }}>
            <SelectTrigger className="h-9 w-44 border-border bg-muted/30 text-sm"><SelectValue placeholder="All Assigned" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Assigned</SelectItem>
              <SelectItem value="unassigned">Unassigned</SelectItem>
              {teamMembers.map((m) => (<SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>))}
            </SelectContent>
          </Select>
        )}
        <Select value={dateFilter} onValueChange={(v) => { setDateFilter(v); setPage(1); }}>
          <SelectTrigger className="h-9 w-40 border-border bg-muted/30 text-sm"><SelectValue placeholder="All Dates" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Dates</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="this_week">This Week</SelectItem>
            <SelectItem value="this_month">This Month</SelectItem>
          </SelectContent>
        </Select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-surface">
              {canSelectTasks && (
                <th className="w-10 px-3 py-3"><Checkbox checked={allSelected && tasks.length > 0} onCheckedChange={toggleAll} aria-label="Select all" /></th>
              )}
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Task</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Client / Lead</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Priority</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Status</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Assigned To</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Deadline</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-border/50">
                  {Array.from({ length: canSelectTasks ? 7 : 6 }).map((_, j) => (
                    <td key={j} className="px-4 py-3"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></td>
                  ))}
                </tr>
              ))
            ) : tasks.length === 0 ? (
              <tr><td colSpan={canSelectTasks ? 7 : 6} className="px-4 py-12 text-center text-muted-foreground">No tasks found</td></tr>
            ) : (
              tasks.map((task) => {
                const priorityConf = taskPriorityConfig[task.priority || "medium"];
                const statusConf = taskStatusConfig[task.status || "pending"];
                const isOverdue =
                  task.status === "overdue" ||
                  (task.status !== "completed" && Boolean(task.deadline && new Date(task.deadline).getTime() < Date.now()));
                const clientName = task.business_name || (task as any).clients?.company_name || (task as any).clients?.client_name;
                const leadInfo = (task as any).leads as { id?: string; name?: string; company_name?: string | null } | null;
                const leadLabel = leadInfo ? (leadInfo.company_name || leadInfo.name || "Lead") : null;
                const taskTypeLabel = (task as any).task_type && (task as any).task_type !== "general"
                  ? String((task as any).task_type).replace("_", " ")
                  : null;
                const assignedName = (task as any).profiles?.name || "Unassigned";
                const isSelected = selected.has(task.id);
                const canManageTask = isOwnerOrAdmin || task.assigned_to === profile?.id;
                return (
                  <tr
                    key={task.id}
                    className={cn(
                      "border-b border-border/50 transition-colors cursor-pointer",
                      isOverdue && "border-l-2 border-l-destructive",
                      isSelected ? "bg-primary/[0.06]" : "hover:bg-primary/[0.03]"
                    )}
                    onClick={() => setDetailTask(task)}
                  >
                    {canSelectTasks && (
                      <td className="w-10 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={isSelected} onCheckedChange={() => toggleSelect(task.id)} aria-label={`Select ${task.task_title}`} />
                      </td>
                    )}
                    <td className="px-4 py-3 font-medium text-foreground">
                      <div>{task.task_title}</div>
                      {taskTypeLabel && (
                        <span className="mt-0.5 inline-block rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-sky-400">
                          {taskTypeLabel}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground" onClick={(e) => leadInfo?.id && e.stopPropagation()}>
                      {leadInfo?.id ? (
                        <Link to={`/leads/${leadInfo.id}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
                          <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[9px] uppercase">Lead</span>
                          <span>{leadLabel}</span>
                        </Link>
                      ) : (
                        <div>{clientName || "—"}</div>
                      )}
                      {task.service_template_name && (
                        <div className="text-[10px] uppercase tracking-wider text-primary">{task.service_template_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={task.priority || "medium"}
                        disabled={!canManageTask}
                        onValueChange={async (v) => {
                          const oldPriority = task.priority || "medium";
                          const { error } = await supabase.from("tasks").update({ priority: v as any }).eq("id", task.id);
                          if (error) {
                            toast({ title: "Priority update failed", description: error.message, variant: "destructive" });
                            return;
                          }
                          queryClient.invalidateQueries({ queryKey: ["tasks"] });
                          logActivity({ entity: "task", entityId: task.id, action: "priority_changed", metadata: { title: task.task_title, from: oldPriority, to: v } });
                        }}
                      >
                        <SelectTrigger className={`h-7 w-[100px] border-none px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${priorityConf.color}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(taskPriorityConfig).map(([key, config]) => (<SelectItem key={key} value={key}>{config.label}</SelectItem>))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <Select
                        value={task.status || "pending"}
                        disabled={!canManageTask}
                        onValueChange={async (v) => {
                          const updates: any = { status: v };
                          if (v === "completed") updates.completed_at = new Date().toISOString();
                          const oldStatus = task.status || "pending";
                          const { error } = await supabase.from("tasks").update(updates).eq("id", task.id);
                          if (error) {
                            toast({ title: "Status update failed", description: error.message, variant: "destructive" });
                            return;
                          }
                          queryClient.invalidateQueries({ queryKey: ["tasks"] });
                          logActivity({ entity: "task", entityId: task.id, action: "status_changed", metadata: { title: task.task_title, from: oldStatus, to: v } });
                          sendStatusEmail({ entity: "task", entityName: task.task_title, oldStatus, newStatus: v, assignedTo: task.assigned_to });
                        }}
                      >
                        <SelectTrigger className={`h-7 w-[120px] border-none px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${statusConf.color}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(taskStatusConfig).map(([key, config]) => (<SelectItem key={key} value={key}>{config.label}</SelectItem>))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      {isOwnerOrAdmin ? (
                        <Select
                          value={task.assigned_to || "unassigned"}
                          onValueChange={async (v) => {
                            const newAssignedTo = v === "unassigned" ? null : v;
                            const oldName = (task as any).profiles?.name || "Unassigned";
                            const newName = v === "unassigned" ? "Unassigned" : teamMembers.find((m) => m.id === v)?.name || "Unknown";
                            const { error } = await supabase.from("tasks").update({ assigned_to: newAssignedTo }).eq("id", task.id);
                            if (error) {
                              toast({ title: "Assignment update failed", description: error.message, variant: "destructive" });
                              return;
                            }
                            queryClient.invalidateQueries({ queryKey: ["tasks"] });
                            logActivity({ entity: "task", entityId: task.id, action: "assigned", metadata: { title: task.task_title, from: oldName, to: newName } });
                            if (newAssignedTo) {
                              notifyTaskAssignmentInApp({
                                taskId: task.id,
                                taskTitle: task.task_title,
                                assignedToId: newAssignedTo,
                                assignedToName: newName,
                                clientName: (task as any).clients?.client_name,
                              });
                              notifyTaskAssigned({ taskTitle: task.task_title, assignedToId: newAssignedTo, assignedToName: newName, clientName: (task as any).clients?.client_name, deadline: task.deadline });
                            }
                            queryClient.invalidateQueries({ queryKey: ["notifications"] });
                          }}
                        >
                          <SelectTrigger className="h-7 w-[140px] border-none px-2 py-0.5 text-xs text-muted-foreground">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Unassigned</SelectItem>
                            {teamMembers.map((m) => (<SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="text-muted-foreground">{assignedName}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                      <div className={cn("inline-flex items-center gap-1.5", isOverdue && "font-medium text-destructive")}>
                        <span>{task.deadline ? new Date(task.deadline).toLocaleDateString() : "—"}</span>
                        {isOverdue && (
                          <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-destructive">
                            Overdue
                          </span>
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

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {totalCount > 0 ? `Showing ${startItem}–${endItem} of ${totalCount} results` : "No results"}
        </p>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </div>

      <AlertDialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Assign {selected.size} task{selected.size !== 1 ? "s" : ""}</AlertDialogTitle>
            <AlertDialogDescription>Select a team member to assign the selected tasks to.</AlertDialogDescription>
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

      <AlertDialog open={completeDialogOpen} onOpenChange={setCompleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Complete {selected.size} task{selected.size !== 1 ? "s" : ""}?</AlertDialogTitle>
            <AlertDialogDescription>This will mark the selected tasks as completed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={bulkComplete.isPending} onClick={(e) => { e.preventDefault(); bulkComplete.mutate(); }}>
              {bulkComplete.isPending ? "Completing..." : "Mark Complete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selected.size} task{selected.size !== 1 ? "s" : ""}?</AlertDialogTitle>
            <AlertDialogDescription>This will permanently delete the selected tasks. This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={bulkDelete.isPending} onClick={(e) => { e.preventDefault(); bulkDelete.mutate(); }}>
              {bulkDelete.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TaskDetailDrawer task={detailTask} open={!!detailTask} onOpenChange={(open) => { if (!open) setDetailTask(null); }} />
      <NewTaskDialog open={newTaskOpen} onOpenChange={setNewTaskOpen} defaultDate={new Date()} />
    </div>
  );
};

export default TasksPage;
