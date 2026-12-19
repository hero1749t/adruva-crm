import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, ResponsiveContainer, XAxis } from "recharts";

interface TaskRow {
  assigned_to: string | null;
  status: string | null;
  created_at?: string | null;
  completed_at?: string | null;
  profiles?: { name: string } | null;
}

interface TeamLeaderboardProps {
  tasks: TaskRow[];
  dateRange?: string;
}

interface MemberStats {
  id: string;
  name: string;
  initials: string;
  completed: number;
  pending: number;
  overdue: number;
  total: number;
  rate: number;
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TeamLeaderboard({ tasks }: TeamLeaderboardProps) {
  const navigate = useNavigate();

  const leaderboard = useMemo<MemberStats[]>(() => {
    const map = new Map<string, MemberStats>();

    tasks.forEach((t) => {
      if (!t.assigned_to) return;
      const id = t.assigned_to;
      const profileName = (t.profiles as any)?.name || "Unknown";

      if (!map.has(id)) {
        const words = profileName.split(" ");
        const initials =
          words.length >= 2
            ? (words[0][0] + words[words.length - 1][0]).toUpperCase()
            : profileName.slice(0, 2).toUpperCase();
        map.set(id, { id, name: profileName, initials, completed: 0, pending: 0, overdue: 0, total: 0, rate: 0 });
      }

      const s = map.get(id)!;
      s.total++;
      if (t.status === "completed") s.completed++;
      else if (t.status === "overdue") s.overdue++;
      else s.pending++;
    });

    const arr = Array.from(map.values());
    arr.forEach((s) => (s.rate = s.total > 0 ? Math.round((s.completed / s.total) * 100) : 0));
    arr.sort((a, b) => b.completed - a.completed || b.rate - a.rate);
    return arr;
  }, [tasks]);

  const weekdayData = useMemo(() => {
    const counts = Array(7).fill(0);
    tasks.forEach((t) => {
      const refDate = t.completed_at || t.created_at;
      if (!refDate) return;
      const jsDay = new Date(refDate).getDay(); // 0=Sun..6=Sat
      const idx = jsDay === 0 ? 6 : jsDay - 1;
      counts[idx] += 1;
    });
    return WEEKDAY_LABELS.map((day, idx) => ({ day, value: counts[idx] }));
  }, [tasks]);

  return (
    <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-foreground">
            Team Leaderboard{" "}
            <span className="font-normal text-muted-foreground">
              · {leaderboard.length} member{leaderboard.length !== 1 ? "s" : ""}
            </span>
          </h3>
        </div>

        {leaderboard.length === 0 ? (
          <p className="py-4 text-xs text-muted-foreground">No assigned tasks yet</p>
        ) : (
          <div className="space-y-3">
            {leaderboard.slice(0, 3).map((member) => (
              <div
                key={member.id}
                onClick={() => navigate(`/tasks?assigned_to=${member.id}`)}
                className="cursor-pointer space-y-1.5 rounded-lg p-1.5 -mx-1.5 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[10px] font-semibold text-foreground">
                      {member.initials}
                    </span>
                    <span className="truncate font-medium text-foreground">{member.name}</span>
                    <span className="font-semibold text-foreground">{member.rate}%</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {member.completed} done / {member.pending + member.overdue} pending
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-foreground/90 light:bg-primary transition-all duration-500"
                    style={{ width: `${Math.max(member.rate, member.total > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mini Mon-Sun Task Completion Rate */}
      <div className="pt-2 border-t border-border/60">
        <p className="mb-2 text-[11px] font-medium text-muted-foreground">Task Completion Rate</p>
        <div className="h-16 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekdayData} barCategoryGap="24%">
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
              />
              <Bar
                dataKey="value"
                fill="hsl(var(--foreground))"
                className="fill-foreground/85 light:fill-primary"
                radius={[3, 3, 0, 0]}
                background={{ fill: "hsl(var(--muted))", radius: 3 }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
