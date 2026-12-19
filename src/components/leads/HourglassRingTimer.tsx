import { cn } from "@/lib/utils";

interface HourglassRingTimerProps {
  /** 0 = just started (full top bulb, full ring), 1 = deadline reached / overdue (empty top, full bottom) */
  elapsedRatio: number;
  tone: "emerald" | "amber" | "red" | "neutral";
  isOverdue?: boolean;
  className?: string;
}

export function HourglassRingTimer({
  elapsedRatio,
  tone,
  isOverdue = false,
  className,
}: HourglassRingTimerProps) {
  const clamped = Math.max(0.05, Math.min(1, isOverdue ? 1 : elapsedRatio));
  const remainingRatio = Math.max(0, 1 - clamped);
  const circumference = 2 * Math.PI * 20;
  const dashOffset = circumference * (1 - (isOverdue ? 1 : Math.max(0.06, remainingRatio)));

  const palette =
    isOverdue || tone === "red"
      ? {
          ring: "#DC2626",
          track: "rgba(220,38,38,0.18)",
          sand: "#EF4444",
          frame: "#991B1B",
        }
      : tone === "emerald"
        ? {
            ring: "#059669",
            track: "rgba(5,150,105,0.18)",
            sand: "#10B981",
            frame: "#065F46",
          }
        : tone === "neutral"
          ? {
              ring: "#475569",
              track: "rgba(100,116,139,0.2)",
              sand: "#64748B",
              frame: "#334155",
            }
          : {
              ring: "#D97706",
              track: "rgba(217,119,6,0.2)",
              sand: "#F59E0B",
              frame: "#92400E",
            };

  // Top bulb sand height (drains as elapsedRatio approaches 1)
  const topH = Math.max(0, Math.min(1, remainingRatio)) * 8.5;
  const topY = 19.5 - topH;

  // Bottom bulb sand height (fills as elapsedRatio approaches 1)
  const botH = Math.max(0, Math.min(1, clamped)) * 8.5;
  const botY = 30.5 - botH;

  return (
    <div
      className={cn(
        "relative flex h-12 w-12 shrink-0 items-center justify-center",
        isOverdue && "animate-pulse",
        className
      )}
    >
      <svg viewBox="0 0 48 48" className="h-12 w-12" aria-hidden="true">
        <defs>
          <clipPath id="hg-top-bulb">
            <path d="M17.5 11.5 H30.5 C30.5 16 26.5 19 24 21.5 C21.5 19 17.5 16 17.5 11.5 Z" />
          </clipPath>
          <clipPath id="hg-bot-bulb">
            <path d="M24 22.5 C26.5 25 30.5 28 30.5 32.5 H17.5 C17.5 28 21.5 25 24 22.5 Z" />
          </clipPath>
        </defs>

        {/* Outer SLA radial progress ring */}
        <g transform="rotate(-90 24 24)">
          <circle
            cx="24"
            cy="24"
            r="20"
            fill="none"
            stroke={palette.track}
            strokeWidth="3.5"
          />
          <circle
            cx="24"
            cy="24"
            r="20"
            fill="none"
            stroke={palette.ring}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500"
          />
        </g>

        {/* Crisp Hourglass Top & Bottom Caps */}
        <rect x="16" y="10" width="16" height="2.4" rx="1.2" fill={palette.frame} className="dark:fill-slate-200" />
        <rect x="16" y="31.6" width="16" height="2.4" rx="1.2" fill={palette.frame} className="dark:fill-slate-200" />

        {/* Glass silhouette */}
        <path
          d="M17.5 12 H30.5 C30.5 16.5 26.6 19.3 24 22 C21.4 19.3 17.5 16.5 17.5 12 Z M24 22 C26.6 24.7 30.5 27.5 30.5 32 H17.5 C17.5 27.5 21.4 24.7 24 22 Z"
          fill="rgba(148,163,184,0.14)"
          stroke={palette.frame}
          strokeWidth="1.5"
          strokeLinejoin="round"
          className="dark:stroke-slate-300"
        />

        {/* Top sand (draining) */}
        <g clipPath="url(#hg-top-bulb)">
          <rect x="16" y={topY} width="16" height={topH + 2} fill={palette.sand} />
        </g>

        {/* Bottom sand (filling) */}
        <g clipPath="url(#hg-bot-bulb)">
          <rect x="16" y={botY + 2} width="16" height={botH + 2} fill={palette.sand} />
        </g>

        {/* Falling sand stream while active */}
        {!isOverdue && remainingRatio > 0.02 && (
          <line
            x1="24"
            y1="21.5"
            x2="24"
            y2="31"
            stroke={palette.sand}
            strokeWidth="1.4"
            strokeDasharray="2 2.5"
            strokeLinecap="round"
          >
            <animate
              attributeName="stroke-dashoffset"
              from="4.5"
              to="0"
              dur="0.7s"
              repeatCount="indefinite"
            />
          </line>
        )}
      </svg>
    </div>
  );
}
