import { useState, useMemo, useCallback, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  format,
  isSameMonth,
  isSameDay,
  parseISO,
  setMonth,
  setYear,
  getMonth,
  getYear,
} from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import NewTaskDialog from "@/components/NewTaskDialog";
import TaskDetailDrawer from "@/components/TaskDetailDrawer";
import { priorityConfig, type CalendarTask } from "@/components/calendar/calendar-config";
import MonthView from "@/components/calendar/MonthView";
import WeekView from "@/components/calendar/WeekView";
import DayView from "@/components/calendar/DayView";
import { getAssignmentVisibilityMode } from "@/lib/assignment-visibility";
import { usePermissions } from "@/hooks/usePermissions";
import { runPaymentAutomationSweep } from "@/lib/payment-automation";

type ViewMode = "month" | "week" | "day";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const CalendarPage = () => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>("month");
  const [newTaskDate, setNewTaskDate] = useState<Date | null>(null);
  const [selectedTask, setSelectedTask] = useState<CalendarTask | null>(null);
  const [activeTask, setActiveTask] = useState<CalendarTask | null>(null);
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { can, isOwner, isAdmin } = usePermissions();
  const canCreate = isOwner || isAdmin || can("tasks", "create");
  const visibilityMode = getAssignmentVisibilityMode(profile);

  useEffect(() => {
    runPaymentAutomationSweep().catch(() => undefined);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const queryRange = useMemo(() => {
    if (viewMode === "month") {
      return {
        start: startOfWeek(startOfMonth(currentDate)),
        end: endOfWeek(endOfMonth(currentDate)),
      };
    }
    if (viewMode === "week") {
      return {
        start: startOfWeek(currentDate),
        end: endOfWeek(currentDate),
      };
    }
    return {
      start: startOfDay(currentDate),
      end: endOfDay(currentDate),
    };
  }, [currentDate, viewMode]);

  const { data: tasks = [] } = useQuery({
    queryKey: ["calendar-tasks", viewMode, format(queryRange.start, "yyyy-MM-dd")],
    queryFn: async () => {
      let query = supabase
        .from("tasks")
        .select("*, clients!tasks_client_id_fkey(client_name, company_name), leads!tasks_lead_id_fkey(id, name, company_name), profiles!tasks_assigned_to_fkey(name)")
        .gte("deadline", queryRange.start.toISOString())
        .lte("deadline", queryRange.end.toISOString())
        .order("deadline");

      if (visibilityMode === "own_only" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
        query = query.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
      }

      const { data } = await query;
      return (data || []) as CalendarTask[];
    },
  });

  const tasksByDate = useMemo(() => {
    const map = new Map<string, CalendarTask[]>();
    tasks.forEach((task) => {
      const key = format(parseISO(task.deadline), "yyyy-MM-dd");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(task);
    });
    return map;
  }, [tasks]);

  const reschedule = useMutation({
    mutationFn: async ({ taskId, newDate }: { taskId: string; newDate: Date; oldDate: Date }) => {
      const { error } = await supabase
        .from("tasks")
        .update({ deadline: newDate.toISOString() })
        .eq("id", taskId);
      if (error) throw error;
    },
    onSuccess: (_, { taskId, newDate, oldDate }) => {
      toast({
        title: "Task rescheduled",
        description: `Moved to ${format(newDate, "MMM d, yyyy h:mm a")}`,
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              rescheduleUndo.mutate({ taskId, newDate: oldDate });
            }}
          >
            Undo
          </Button>
        ),
      });
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (err: any) => {
      toast({ title: "Error rescheduling", description: err.message, variant: "destructive" });
    },
  });

  const rescheduleUndo = useMutation({
    mutationFn: async ({ taskId, newDate }: { taskId: string; newDate: Date }) => {
      const { error } = await supabase
        .from("tasks")
        .update({ deadline: newDate.toISOString() })
        .eq("id", taskId);
      if (error) throw error;
    },
    onSuccess: (_, { newDate }) => {
      toast({ title: "Undo successful", description: `Restored to ${format(newDate, "MMM d, yyyy h:mm a")}` });
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (err: any) => {
      toast({ title: "Undo failed", description: err.message, variant: "destructive" });
    },
  });

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveTask(event.active.data.current?.task || null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveTask(null);
      const { active, over } = event;
      if (!over || !active.data.current?.task) return;

      const task = active.data.current.task as CalendarTask;
      const newDate = over.data.current?.date as Date | undefined;
      if (!newDate) return;

      const oldDeadline = parseISO(task.deadline);
      if (isSameDay(oldDeadline, newDate) && oldDeadline.getHours() === newDate.getHours() && viewMode === "day") return;
      if (viewMode !== "day" && format(oldDeadline, "yyyy-MM-dd") === format(newDate, "yyyy-MM-dd")) return;

      reschedule.mutate({ taskId: task.id, newDate, oldDate: oldDeadline });
    },
    [reschedule, viewMode]
  );

  // Handle day click from month/week to switch to day view
  const handleDayClick = useCallback(
    (day: Date) => {
      if (!canCreate) return;
      setNewTaskDate(day);
    },
    [canCreate]
  );

  const openDayView = useCallback((day: Date) => {
    setCurrentDate(day);
    setViewMode("day");
  }, []);

  // Stats
  const visibleTasks = useMemo(() => {
    if (viewMode === "month") return tasks.filter((t) => isSameMonth(parseISO(t.deadline), currentDate));
    return tasks;
  }, [tasks, viewMode, currentDate]);

  const isTaskOverdue = (t: CalendarTask) => {
    if (t.status === "completed") return false;
    if (t.status === "overdue") return true;
    return Boolean(t.deadline && parseISO(t.deadline).getTime() < Date.now());
  };

  const completedCount = visibleTasks.filter((t) => t.status === "completed").length;
  const overdueCount = visibleTasks.filter(isTaskOverdue).length;

  // Navigation
  const goBack = () => {
    if (viewMode === "month") setCurrentDate(subMonths(currentDate, 1));
    else if (viewMode === "week") setCurrentDate(subWeeks(currentDate, 1));
    else setCurrentDate(subDays(currentDate, 1));
  };
  const goForward = () => {
    if (viewMode === "month") setCurrentDate(addMonths(currentDate, 1));
    else if (viewMode === "week") setCurrentDate(addWeeks(currentDate, 1));
    else setCurrentDate(addDays(currentDate, 1));
  };
  const goToday = () => setCurrentDate(new Date());

  const yearOptions = useMemo(() => {
    const base = new Date().getFullYear();
    return Array.from({ length: 11 }, (_, i) => base - 5 + i);
  }, []);

  const headerLabel = useMemo(() => {
    if (viewMode === "month") return format(currentDate, "MMMM yyyy");
    if (viewMode === "week")
      return `${format(startOfWeek(currentDate), "MMM d")} – ${format(endOfWeek(currentDate), "MMM d, yyyy")}`;
    return format(currentDate, "EEEE, MMMM d, yyyy");
  }, [viewMode, currentDate]);

  const statsLabel =
    viewMode === "month" ? "this month" : viewMode === "week" ? "this week" : "today";

  return (
    <div className="space-y-4">
      {/* Unified Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Calendar
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {visibleTasks.length} task{visibleTasks.length !== 1 ? "s" : ""} {statsLabel} · {completedCount} done · {overdueCount} overdue
          </p>
        </div>
        {canCreate && (
          <Button
            size="sm"
            className="h-9 gap-1.5 self-start bg-[#2563EB] px-3.5 text-xs font-medium text-white hover:bg-[#1D4ED8] sm:self-auto"
            onClick={() => setNewTaskDate(currentDate)}
          >
            <Plus className="h-3.5 w-3.5" /> New Task
          </Button>
        )}
      </div>

      {/* Unified Toolbar: Date Nav · Quick Jump · Priority Legend · View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg" onClick={goBack} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[140px] px-1.5 text-center font-display text-sm font-semibold text-foreground sm:text-base">
            {headerLabel}
          </span>
          <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg" onClick={goForward} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" className="ml-0.5 h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground" onClick={goToday}>
            Today
          </Button>

          <div className="ml-1 flex items-center gap-1.5 border-l border-border pl-2">
            <Select
              value={String(getMonth(currentDate))}
              onValueChange={(v) => setCurrentDate((prev) => setMonth(prev, Number(v)))}
            >
              <SelectTrigger className="h-8 w-[108px] border-border bg-muted/30 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MONTHS.map((m, idx) => (
                  <SelectItem key={m} value={String(idx)}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={String(getYear(currentDate))}
              onValueChange={(v) => setCurrentDate((prev) => setYear(prev, Number(v)))}
            >
              <SelectTrigger className="h-8 w-[82px] border-border bg-muted/30 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="date"
              aria-label="Jump to date"
              value={format(currentDate, "yyyy-MM-dd")}
              onChange={(e) => {
                if (!e.target.value) return;
                const parsed = parseISO(e.target.value);
                if (!Number.isNaN(parsed.getTime())) setCurrentDate(parsed);
              }}
              className="h-8 w-[134px] border-border bg-muted/30 px-2 text-xs [color-scheme:dark] [.light_&]:[color-scheme:light]"
            />
          </div>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          {Object.entries(priorityConfig).map(([key, conf]) => (
            <div key={key} className="flex items-center gap-1.5">
              <span className={cn("h-2 w-2 rounded-full", conf.dot)} />
              <span className="text-[11px] font-medium text-muted-foreground">
                {conf.label}
              </span>
            </div>
          ))}
        </div>

        <div className="flex rounded-lg border border-border bg-muted/30 p-0.5">
          {(["month", "week", "day"] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors",
                viewMode === mode
                  ? "bg-[#2563EB] text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Views with DnD */}
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        {viewMode === "month" && (
          <MonthView
            currentMonth={currentDate}
            tasksByDate={tasksByDate}
            canCreate={canCreate}
            canDrag={canCreate}
            onDayClick={handleDayClick}
            onDayDoubleClick={openDayView}
            onTaskClick={setSelectedTask}
          />
        )}
        {viewMode === "week" && (
          <WeekView
            currentWeekDate={currentDate}
            tasksByDate={tasksByDate}
            canCreate={canCreate}
            canDrag={canCreate}
            onDayClick={handleDayClick}
            onDayDoubleClick={openDayView}
            onTaskClick={setSelectedTask}
          />
        )}
        {viewMode === "day" && (
          <DayView
            currentDay={currentDate}
            tasks={tasks.filter((t) => isSameDay(parseISO(t.deadline), currentDate))}
            canCreate={canCreate}
            canDrag={canCreate}
            onHourClick={(d) => { if (canCreate) setNewTaskDate(d); }}
            onTaskClick={setSelectedTask}
          />
        )}

        <DragOverlay>
          {activeTask && (
            <div className="rounded bg-card px-2 py-1 text-xs font-medium text-foreground shadow-lg ring-1 ring-primary/30">
              {activeTask.task_title}
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {newTaskDate && (
        <NewTaskDialog
          open={!!newTaskDate}
          onOpenChange={(open) => !open && setNewTaskDate(null)}
          defaultDate={newTaskDate}
        />
      )}

      <TaskDetailDrawer
        task={selectedTask}
        open={!!selectedTask}
        onOpenChange={(open) => { if (!open) setSelectedTask(null); }}
      />
    </div>
  );
};

export default CalendarPage;
