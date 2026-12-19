import { useState, useEffect, useMemo } from "react";
import {
  Users,
  UserPlus,
  Trophy,
  XCircle,
  UserCheck,
  ClipboardList,
  AlertTriangle,
  IndianRupee,
  ChevronRight,
  Target,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SparklineMetricCard } from "@/components/dashboard/SparklineMetricCard";
import { DateRangeToggle, type DateRange } from "@/components/dashboard/DateRangeToggle";
import { LiveActivityFeed } from "@/components/dashboard/LiveActivityFeed";
import { TeamLeaderboard } from "@/components/dashboard/TeamLeaderboard";
import { MyWorkCard } from "@/components/dashboard/MyWorkCard";
import { getAssignmentVisibilityMode } from "@/lib/assignment-visibility";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

const CLIENT_STATUS_COLORS: Record<string, string> = {
  active: "#10B981",
  new: "hsl(var(--primary))",
  paused: "#F59E0B",
  completed: "#64748B",
};

const TOOLTIP_STYLE = {
  background: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 10,
  color: "hsl(var(--popover-foreground))",
  fontSize: 12,
};

function getRangeDays(range: DateRange) {
  return range === "7d" ? 7 : range === "30d" ? 30 : 90;
}

function roleLabel(role: string | null | undefined) {
  switch (role) {
    case "owner":
      return "Owner";
    case "admin":
      return "Admin";
    case "task_manager":
      return "Task Manager";
    case "team":
      return "Team";
    default:
      return "Team Member";
  }
}

const DashboardPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const [dateRange, setDateRange] = useState<DateRange>("30d");
  const [dashboardScope, setDashboardScope] = useState("all");
  const [funnelTab, setFunnelTab] = useState<"stages" | "conversion">("stages");

  const isManager = profile?.role === "owner" || profile?.role === "admin";
  const visibilityMode = getAssignmentVisibilityMode(profile);
  const userId = profile?.id;

  const { data: leads = [] } = useQuery({
    queryKey: ["leads-dashboard"],
    queryFn: async () => {
      const { data } = await supabase.from("leads").select("*").eq("is_deleted", false);
      return data || [];
    },
  });

  const { data: clients = [] } = useQuery({
    queryKey: ["clients-dashboard"],
    queryFn: async () => {
      const { data } = await supabase.from("clients").select("*");
      return data || [];
    },
  });

  const { data: tasks = [] } = useQuery({
    queryKey: ["tasks-dashboard"],
    queryFn: async () => {
      const { data } = await supabase.from("tasks").select("*, profiles!tasks_assigned_to_fkey(name)");
      return data || [];
    },
  });

  const { data: invoices = [] } = useQuery({
    queryKey: ["invoices-dashboard"],
    enabled: profile?.role === "owner",
    queryFn: async () => {
      const { data } = await supabase
        .from("invoices")
        .select("id, status, payment_status, total_amount, paid_date, last_payment_date, created_at, client_id");
      return data || [];
    },
  });

  const { data: teamMembers = [] } = useQuery({
    queryKey: ["dashboard-team-members"],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, name, role, status")
        .eq("status", "active")
        .order("role")
        .order("name");
      return data || [];
    },
    enabled: isManager,
  });

  useEffect(() => {
    const channels = [
      supabase
        .channel("rt-leads")
        .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, (payload) => {
          queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
          if (payload.eventType === "INSERT") toast.success("New lead added!", { duration: 3000 });
        })
        .subscribe(),
      supabase
        .channel("rt-clients")
        .on("postgres_changes", { event: "*", schema: "public", table: "clients" }, () =>
          queryClient.invalidateQueries({ queryKey: ["clients-dashboard"] })
        )
        .subscribe(),
      supabase
        .channel("rt-tasks")
        .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, (payload) => {
          queryClient.invalidateQueries({ queryKey: ["tasks-dashboard"] });
          if (payload.eventType === "INSERT") toast.info("New task created", { duration: 3000 });
        })
        .subscribe(),
    ];
    return () => {
      channels.forEach((c) => supabase.removeChannel(c));
    };
  }, [queryClient]);

  const selectedMember = useMemo(
    () => teamMembers.find((member) => dashboardScope === `user:${member.id}`),
    [dashboardScope, teamMembers]
  );

  const selectedRoleScope = dashboardScope.startsWith("role:") ? dashboardScope.replace("role:", "") : null;

  const matchesScope = (assignedId: string | null | undefined, role?: string | null) => {
    if (!isManager) {
      if (visibilityMode === "own_or_unassigned") {
        return !assignedId || assignedId === userId;
      }
      return assignedId === userId;
    }
    if (dashboardScope === "all") return true;
    if (selectedRoleScope) return role === selectedRoleScope;
    if (selectedMember) return assignedId === selectedMember.id;
    return true;
  };

  const myLeads = useMemo(
    () =>
      leads.filter((lead) => {
        const assignee = teamMembers.find((member) => member.id === lead.assigned_to);
        return matchesScope(lead.assigned_to, assignee?.role);
      }),
    [leads, teamMembers, dashboardScope, isManager, userId, selectedMember, selectedRoleScope]
  );
  const myClients = useMemo(
    () =>
      clients.filter((client) => {
        const manager = teamMembers.find((member) => member.id === client.assigned_manager);
        return matchesScope(client.assigned_manager, manager?.role);
      }),
    [clients, teamMembers, dashboardScope, isManager, userId, selectedMember, selectedRoleScope]
  );
  const myTasks = useMemo(
    () =>
      tasks.filter((task) => {
        const assignee = teamMembers.find((member) => member.id === task.assigned_to);
        return matchesScope(task.assigned_to, assignee?.role);
      }),
    [tasks, teamMembers, dashboardScope, isManager, userId, selectedMember, selectedRoleScope]
  );

  const now = new Date();
  const days = getRangeDays(dateRange);
  const rangeStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const rangeStartISO = rangeStart.toISOString();
  const todayStr = now.toISOString().split("T")[0];

  const rangeLeads = useMemo(
    () => myLeads.filter((l) => l.created_at && l.created_at >= rangeStartISO),
    [myLeads, rangeStartISO]
  );
  const rangeTasks = useMemo(
    () => myTasks.filter((t) => t.created_at && t.created_at >= rangeStartISO),
    [myTasks, rangeStartISO]
  );

  const totalLeads = myLeads.length;
  const unassignedLeads = myLeads.filter((l) => !l.assigned_to && l.status !== "rejected" && !l.moved_to_meeting).length;
  const leadsAccepted = myLeads.filter((l) => l.status === "accepted").length;
  const leadsContacted = myLeads.filter((l) => l.status === "contacted").length;
  const leadsWon = myLeads.filter((l) => l.status === "lead_won").length;
  const leadsLost = myLeads.filter((l) => l.status === "lead_lost").length;
  const winRate = totalLeads > 0 ? Math.round((leadsWon / totalLeads) * 100) : 0;

  const activeClients = myClients.filter((c) => c.status === "active").length;
  const tasksDueToday = myTasks.filter((t) => t.deadline?.startsWith(todayStr) && t.status !== "completed").length;
  const overdueTasks = myTasks.filter((t) => t.status === "overdue").length;
  const pendingTasks = myTasks.filter((t) => t.status === "pending" || t.status === "in_progress").length;
  const completedTasks = myTasks.filter((t) => t.status === "completed").length;
  const revenueThisMonth = myClients
    .filter((c) => c.status === "active")
    .reduce((sum, c) => sum + (Number(c.monthly_payment) || 0), 0);

  const leadsSparkline = useMemo(() => {
    const buckets = Array(8).fill(0);
    const step = days / buckets.length;
    rangeLeads.forEach((l) => {
      if (!l.created_at) return;
      const daysAgo = (now.getTime() - new Date(l.created_at).getTime()) / (24 * 60 * 60 * 1000);
      const idx = Math.min(Math.floor((days - daysAgo) / step), buckets.length - 1);
      if (idx >= 0) buckets[idx]++;
    });
    return buckets;
  }, [rangeLeads, days]);

  const activePipelineLeads = myLeads.filter((l) => l.status !== "rejected");
  const acceptedOrLaterCount = activePipelineLeads.filter(
    (l) => l.status !== "new_lead"
  ).length;
  const inProgressOrLaterCount = activePipelineLeads.filter(
    (l) => l.status === "in_progress" || l.status === "lead_won" || l.status === "lead_lost"
  ).length;

  const conversionFunnelData = [
    {
      name: "New Lead",
      status: "new_lead",
      value: activePipelineLeads.length,
      pct: totalLeads > 0 ? Math.round((activePipelineLeads.length / totalLeads) * 100) : 0,
      barClass: "bg-foreground/90 light:bg-primary",
    },
    {
      name: "Accepted / Contacted",
      status: "accepted",
      value: acceptedOrLaterCount,
      pct: totalLeads > 0 ? Math.round((acceptedOrLaterCount / totalLeads) * 100) : 0,
      barClass: "bg-emerald-500/80 light:bg-primary",
    },
    {
      name: "In Progress",
      status: "in_progress",
      value: inProgressOrLaterCount,
      pct: totalLeads > 0 ? Math.round((inProgressOrLaterCount / totalLeads) * 100) : 0,
      barClass: "bg-foreground/80 light:bg-primary",
    },
    {
      name: "Won",
      status: "lead_won",
      value: leadsWon,
      pct: totalLeads > 0 ? Math.round((leadsWon / totalLeads) * 100) : 0,
      barClass: "bg-emerald-500 light:bg-primary",
    },
  ];

  const allStageCounts = [
    { name: "New Lead", status: "new_lead", count: myLeads.filter((l) => l.status === "new_lead").length },
    { name: "Accepted", status: "accepted", count: leadsAccepted },
    { name: "Contacted", status: "contacted", count: leadsContacted },
    { name: "In Progress", status: "in_progress", count: myLeads.filter((l) => l.status === "in_progress").length },
    { name: "Lead Won", status: "lead_won", count: leadsWon },
    { name: "Lead Lost", status: "lead_lost", count: leadsLost },
    { name: "Rejected Leads", status: "rejected", count: myLeads.filter((l) => l.status === "rejected").length },
  ];

  const clientDonut = [
    { name: "Active", value: myClients.filter((c) => c.status === "active").length, status: "active" },
    { name: "Onboarding", value: myClients.filter((c) => c.status === "new").length, status: "new" },
    { name: "Paused", value: myClients.filter((c) => c.status === "paused").length, status: "paused" },
    { name: "Completed", value: myClients.filter((c) => c.status === "completed").length, status: "completed" },
  ];
  const visibleClientDonut = clientDonut.filter((segment) => segment.value > 0);

  const myClientIds = useMemo(() => new Set(myClients.map((c) => c.id)), [myClients]);
  const revenueData = useMemo(() => {
    const months: { key: string; month: string; revenue: number }[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-IN", { month: "short" });
      months.push({ key, month: label, revenue: 0 });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));
    for (const inv of invoices) {
      if (inv.status !== "paid" && inv.payment_status !== "paid") continue;
      if (!myClientIds.has(inv.client_id)) continue;
      const dateStr = (inv.paid_date || inv.last_payment_date || inv.created_at || "").slice(0, 7);
      const bucket = byKey.get(dateStr);
      if (bucket) {
        bucket.revenue += Number(inv.total_amount) || 0;
      }
    }
    return months.map(({ month, revenue }) => ({ month, revenue }));
  }, [invoices, myClientIds]);

  const totalTasks = myTasks.length;
  const personalTaskDonut = [
    { name: "Completed", value: completedTasks, fill: "#10B981" },
    { name: "In Progress", value: myTasks.filter((t) => t.status === "in_progress").length, fill: "hsl(var(--primary))" },
    { name: "Pending", value: myTasks.filter((t) => t.status === "pending").length, fill: "#F59E0B" },
    { name: "Overdue", value: overdueTasks, fill: "#EF4444" },
  ];

  const handleStatusNavigate = (status: string) => {
    if (status === "rejected") navigate("/rejected-leads");
    else navigate(`/leads?status=${status}`);
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            {isManager ? "Growth System Dashboard" : "My Growth Dashboard"}
          </h1>

          {isManager ? (
            <Select value={dashboardScope} onValueChange={setDashboardScope}>
              <SelectTrigger className="h-8 w-auto min-w-[165px] rounded-lg border-border bg-card text-xs font-medium">
                <SelectValue placeholder="Agency Overview" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Overview</SelectLabel>
                  <SelectItem value="all">Agency Overview</SelectItem>
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Role Views</SelectLabel>
                  <SelectItem value="role:owner">Owners</SelectItem>
                  <SelectItem value="role:admin">Admins</SelectItem>
                  <SelectItem value="role:team">Team Members</SelectItem>
                  <SelectItem value="role:task_manager">Task Managers</SelectItem>
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Member Views</SelectLabel>
                  {teamMembers.map((member) => (
                    <SelectItem key={member.id} value={`user:${member.id}`}>
                      {member.name} ({roleLabel(member.role)})
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : (
            <p className="text-xs text-muted-foreground">
              Welcome back, {profile?.name || "Team Member"} · {BRAND.promise}
            </p>
          )}
        </div>

        <DateRangeToggle value={dateRange} onChange={setDateRange} />
      </div>

      {!isManager && (
        <MyWorkCard
          leadsCount={totalLeads}
          clientsCount={activeClients}
          pendingTasksCount={pendingTasks}
          onLeadsClick={() => navigate("/leads")}
          onClientsClick={() => navigate("/clients")}
          onTasksClick={() => navigate("/tasks?status=pending")}
        />
      )}

      {overdueTasks > 0 && (
        <div
          className="flex items-center justify-between rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 cursor-pointer transition-colors hover:bg-destructive/15"
          onClick={() => navigate("/tasks?status=overdue")}
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
            <p className="text-xs font-medium text-destructive">
              {overdueTasks} overdue task{overdueTasks !== 1 ? "s" : ""} need attention
            </p>
          </div>
          <ChevronRight className="h-4 w-4 text-destructive/70" />
        </div>
      )}

      {/* 8-Card Bento KPI Grid */}
      {isManager ? (
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <SparklineMetricCard
            label="Total Leads"
            value={totalLeads}
            sparkData={leadsSparkline}
            sparkVariant="bars"
            sparkColor="hsl(var(--muted-foreground))"
            onClick={() => navigate("/leads")}
          />
          <SparklineMetricCard
            label="New / Unassigned"
            value={unassignedLeads}
            badge={unassignedLeads > 0 ? "Needs owner" : "All assigned"}
            badgeTone={unassignedLeads > 0 ? "amber" : "emerald"}
            onClick={() => navigate("/leads?assigned=unassigned")}
          />
          <SparklineMetricCard
            label="Leads Won"
            value={leadsWon}
            badge={`${winRate}% rate`}
            badgeTone="emerald"
            onClick={() => navigate("/leads?status=lead_won")}
          />
          <SparklineMetricCard
            label="Leads Lost"
            value={leadsLost}
            onClick={() => navigate("/leads?status=lead_lost")}
          />
          <SparklineMetricCard
            label="Active Clients"
            value={activeClients}
            subtext={`From ${leadsWon} won`}
            onClick={() => navigate("/clients?status=active")}
          />
          <SparklineMetricCard
            label="Due Today"
            value={tasksDueToday}
            onClick={() => navigate("/tasks?due=today")}
          />
          <SparklineMetricCard
            label="Overdue Tasks"
            value={overdueTasks}
            badgeTone={overdueTasks > 0 ? "red" : "neutral"}
            onClick={() => navigate("/tasks?status=overdue")}
          />
          {profile?.role === "owner" ? (
            <SparklineMetricCard
              icon={IndianRupee}
              label="Revenue (Month)"
              value={`₹${(revenueThisMonth / 1000).toFixed(0)}K`}
              onClick={() => navigate("/payments")}
            />
          ) : (
            <SparklineMetricCard
              icon={ClipboardList}
              label="Pending Tasks"
              value={pendingTasks}
              onClick={() => navigate("/tasks?status=pending")}
            />
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <SparklineMetricCard icon={Target} label="My Leads" value={totalLeads} onClick={() => navigate("/leads")} />
          <SparklineMetricCard icon={UserCheck} label="My Clients" value={activeClients} onClick={() => navigate("/clients?status=active")} />
          <SparklineMetricCard icon={ClipboardList} label="Total Tasks" value={totalTasks} onClick={() => navigate("/tasks")} />
          <SparklineMetricCard icon={CheckCircle2} label="Completed" value={completedTasks} onClick={() => navigate("/tasks?status=completed")} />
          <SparklineMetricCard icon={Clock} label="Pending" value={pendingTasks} onClick={() => navigate("/tasks?status=pending")} />
          <SparklineMetricCard icon={ClipboardList} label="Due Today" value={tasksDueToday} onClick={() => navigate("/tasks?due=today")} />
          <SparklineMetricCard icon={AlertTriangle} label="Overdue" value={overdueTasks} onClick={() => navigate("/tasks?status=overdue")} />
          <SparklineMetricCard icon={Trophy} label="Won Leads" value={leadsWon} onClick={() => navigate("/leads?status=lead_won")} />
        </div>
      )}

      {/* Middle Charts Row: Monthly Revenue + Lead & Conversion Funnel */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left 6 cols: Monthly Revenue (Owner) OR Task Status (Non-owner) */}
        <div className="rounded-xl border border-border bg-card p-5 lg:col-span-6">
          {profile?.role === "owner" ? (
            <>
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-sm font-semibold text-foreground">Monthly Revenue</h3>
                  <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    ₹, INR
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground">Last 6 months</span>
              </div>
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenueData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revenueAreaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="month"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                      tickFormatter={(v) => `₹${v / 1000}K`}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(value: number) => [`₹${value.toLocaleString("en-IN")}`, "Revenue"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#10B981"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#revenueAreaFill)"
                      dot={{ r: 3.5, fill: "#10B981", strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: "#10B981" }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-foreground">My Task Status</h3>
                <span className="text-[11px] text-muted-foreground">{totalTasks} total</span>
              </div>
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={personalTaskDonut.filter((d) => d.value > 0)}
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      dataKey="value"
                      stroke="none"
                    >
                      {personalTaskDonut
                        .filter((d) => d.value > 0)
                        .map((entry, i) => (
                          <Cell key={i} fill={entry.fill} />
                        ))}
                    </Pie>
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </div>

        {/* Right 6 cols: Pipeline Conversion Funnel with Stages | Conversion toggle */}
        <div className="rounded-xl border border-border bg-card p-5 lg:col-span-6 flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-foreground">
                Pipeline Conversion Funnel
              </h3>
              <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
                <button
                  type="button"
                  onClick={() => setFunnelTab("stages")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                    funnelTab === "stages"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Stages
                </button>
                <button
                  type="button"
                  onClick={() => setFunnelTab("conversion")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                    funnelTab === "conversion"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Conversion
                </button>
              </div>
            </div>

            {totalLeads === 0 ? (
              <div className="flex h-[175px] items-center justify-center rounded-lg border border-dashed border-border">
                <p className="text-xs text-muted-foreground">No leads yet to show pipeline progression.</p>
              </div>
            ) : funnelTab === "stages" ? (
              <div className="space-y-4 pt-1">
                {conversionFunnelData.map((stage) => (
                  <div
                    key={stage.name}
                    onClick={() => handleStatusNavigate(stage.status)}
                    className="cursor-pointer space-y-1.5 group"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground group-hover:text-primary transition-colors">
                        {stage.name}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        <strong className="text-foreground">{stage.value}</strong> ({stage.pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn("h-full rounded-full transition-all duration-500", stage.barClass)}
                        style={{ width: `${Math.max(stage.pct, stage.value > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {allStageCounts.map((item) => {
                  const pct = totalLeads > 0 ? Math.round((item.count / totalLeads) * 100) : 0;
                  return (
                    <div
                      key={item.status}
                      onClick={() => handleStatusNavigate(item.status)}
                      className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-xs cursor-pointer hover:bg-muted/50 transition-colors"
                    >
                      <span className="text-foreground font-medium w-28 truncate">{item.name}</span>
                      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-500"
                          style={{ width: `${Math.max(pct, item.count > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                      <span className="w-16 text-right font-mono text-muted-foreground">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">
            Click any stage bar to open filtered leads
          </p>
        </div>
      </div>

      {/* Bottom 3-Column Bento Row: Client Status + Team Leaderboard + Live Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Col 1: Client Status Donut */}
        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-foreground">Client Status</h3>
            <button
              type="button"
              onClick={() => navigate("/clients")}
              className="text-xs text-muted-foreground hover:text-primary transition-colors"
            >
              View all
            </button>
          </div>

          <div className="flex items-center gap-4">
            <div className="relative h-[160px] w-[160px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      visibleClientDonut.length > 0
                        ? visibleClientDonut
                        : [{ name: "None", value: 1, status: "empty" }]
                    }
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={68}
                    dataKey="value"
                    stroke="none"
                    onClick={(data: any) => {
                      if (data?.status && data.status !== "empty") {
                        navigate(`/clients?status=${data.status}`);
                      }
                    }}
                  >
                    {visibleClientDonut.length > 0 ? (
                      visibleClientDonut.map((entry) => (
                        <Cell
                          key={entry.status}
                          fill={CLIENT_STATUS_COLORS[entry.status] || "#64748B"}
                          className="cursor-pointer"
                        />
                      ))
                    ) : (
                      <Cell fill="hsl(var(--muted))" />
                    )}
                  </Pie>
                  {visibleClientDonut.length > 0 && <Tooltip contentStyle={TOOLTIP_STYLE} />}
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-2xl font-bold text-foreground leading-none">
                  {activeClients}
                </span>
                <span className="mt-1 text-[11px] text-muted-foreground">Active</span>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 text-xs">
              {clientDonut.map((seg) => (
                <button
                  key={seg.status}
                  type="button"
                  onClick={() => navigate(`/clients?status=${seg.status}`)}
                  className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 hover:bg-muted/50 transition-colors"
                >
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: CLIENT_STATUS_COLORS[seg.status] || "#64748B" }}
                    />
                    {seg.name}
                  </span>
                  <span className="font-mono font-semibold text-foreground">{seg.value}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Col 2: Team Leaderboard (or Quick Summary for non-managers) */}
        {isManager ? (
          <TeamLeaderboard tasks={rangeTasks} dateRange={dateRange} />
        ) : (
          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-primary" />
              <h3 className="font-display text-sm font-semibold text-foreground">Quick Summary</h3>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2">
                <span className="text-muted-foreground">Tasks Total</span>
                <span className="font-mono font-semibold text-foreground">{totalTasks}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2">
                <span className="text-muted-foreground">Leads Won</span>
                <span className="font-mono font-semibold text-emerald-500">{leadsWon}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2">
                <span className="text-muted-foreground">Active Clients</span>
                <span className="font-mono font-semibold text-foreground">{activeClients}</span>
              </div>
            </div>
          </div>
        )}

        {/* Col 3: Live Activity */}
        <LiveActivityFeed />
      </div>
    </div>
  );
};

export default DashboardPage;
