import { Bar, BarChart, Line, LineChart, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";

interface SparklineMetricCardProps {
  icon?: React.ElementType;
  label: string;
  value: string | number;
  color?: string;
  badge?: string;
  badgeTone?: "amber" | "emerald" | "neutral" | "red";
  subtext?: string;
  sparkData?: number[];
  sparkVariant?: "line" | "bars";
  sparkColor?: string;
  onClick?: () => void;
}

const BADGE_STYLES: Record<NonNullable<SparklineMetricCardProps["badgeTone"]>, string> = {
  amber: "bg-amber-500/15 text-amber-500 border-amber-500/25",
  emerald: "bg-emerald-500/15 text-emerald-500 border-emerald-500/25",
  red: "bg-destructive/15 text-destructive border-destructive/25",
  neutral: "bg-muted text-muted-foreground border-border",
};

export function SparklineMetricCard({
  icon: Icon,
  label,
  value,
  badge,
  badgeTone = "neutral",
  subtext,
  sparkData,
  sparkVariant = "bars",
  sparkColor = "hsl(var(--primary))",
  onClick,
}: SparklineMetricCardProps) {
  const chartData = sparkData?.map((v, i) => ({ v: Math.max(v, 0.2), i })) || [];

  return (
    <div
      className={cn(
        "group relative rounded-xl border border-border bg-card p-4 transition-colors",
        onClick && "cursor-pointer hover:border-foreground/20"
      )}
      onClick={onClick}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {Icon && !badge && (
          <Icon className="h-3.5 w-3.5 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
        )}
      </div>

      <div className="mt-2.5 flex items-end justify-between gap-3">
        <span className="font-display text-2xl font-bold tracking-tight text-foreground leading-none">
          {value}
        </span>

        {badge ? (
          <span
            className={cn(
              "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium",
              BADGE_STYLES[badgeTone]
            )}
          >
            {badge}
          </span>
        ) : subtext ? (
          <span className="rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {subtext}
          </span>
        ) : chartData.length > 1 ? (
          <div className="h-7 w-16 opacity-75 group-hover:opacity-100 transition-opacity">
            <ResponsiveContainer width="100%" height="100%">
              {sparkVariant === "line" ? (
                <LineChart data={chartData}>
                  <Line type="monotone" dataKey="v" stroke={sparkColor} strokeWidth={2} dot={false} />
                </LineChart>
              ) : (
                <BarChart data={chartData} barCategoryGap={2}>
                  <Bar dataKey="v" fill={sparkColor} radius={[2, 2, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        ) : null}
      </div>
    </div>
  );
}
