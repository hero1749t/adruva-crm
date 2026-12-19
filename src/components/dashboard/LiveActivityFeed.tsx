import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { ArrowRight } from "lucide-react";

interface ActivityLog {
  id: string;
  action: string;
  entity: string;
  entity_id: string;
  created_at: string | null;
  metadata: any;
  profiles: { name: string } | null;
}

function formatCompactAgo(iso: string | null): string {
  if (!iso) return "";
  const mins = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function getActionDotColor(action: string): string {
  if (action.includes("won") || action.includes("created") || action.includes("paid")) return "bg-emerald-500";
  if (action.includes("deleted") || action.includes("lost") || action.includes("rejected")) return "bg-destructive";
  if (action.includes("assigned") || action.includes("priority")) return "bg-amber-400";
  return "bg-muted-foreground/60";
}

function formatActivityLabel(log: ActivityLog): { title: string; target: string } {
  const meta = (log.metadata as Record<string, string>) || {};
  const actionTitle = log.action
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const target =
    meta.name ||
    meta.member_name ||
    meta.invoice ||
    meta.file ||
    log.profiles?.name ||
    log.entity;
  return { title: actionTitle, target };
}

export function LiveActivityFeed() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const canViewLogs = profile?.role === "owner" || profile?.role === "admin";

  const { data: recentActivity = [] } = useQuery({
    queryKey: ["recent-activity-dashboard"],
    queryFn: async () => {
      const { data } = await supabase
        .from("activity_logs")
        .select("*, profiles!activity_logs_user_id_fkey(name)")
        .order("created_at", { ascending: false })
        .limit(8);
      return (data || []) as ActivityLog[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel("dashboard-activity")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "activity_logs" },
        (payload) => {
          queryClient.invalidateQueries({ queryKey: ["recent-activity-dashboard"] });
          const action = (payload.new as any).action?.replace(/_/g, " ") || "New activity";
          toast.info("New Activity", { description: action, duration: 4000 });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const getEntityLink = (log: ActivityLog) => {
    if (log.entity === "lead" && log.entity_id) return `/leads/${log.entity_id}`;
    if (log.entity === "client" && log.entity_id) return `/clients/${log.entity_id}`;
    if (log.entity === "task") return `/tasks`;
    if (log.entity === "team") return `/team`;
    return null;
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between">
      <div>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-foreground">Live Activity</h3>
          {canViewLogs && (
            <button
              type="button"
              onClick={() => navigate("/logs")}
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              Audit Logs <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>

        {recentActivity.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">No recent activity</p>
        ) : (
          <div className="divide-y divide-border/50">
            {recentActivity.slice(0, 6).map((log) => {
              const link = getEntityLink(log);
              const { title, target } = formatActivityLabel(log);
              return (
                <div
                  key={log.id}
                  onClick={() => link && navigate(link)}
                  className={`flex items-center justify-between gap-2 py-2.5 text-xs transition-colors ${
                    link ? "cursor-pointer hover:bg-muted/30 -mx-2 px-2 rounded-lg" : ""
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${getActionDotColor(log.action)}`} />
                    <span className="truncate text-foreground font-medium">{target}</span>
                    <span className="truncate text-muted-foreground">· {title}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {formatCompactAgo(log.created_at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
