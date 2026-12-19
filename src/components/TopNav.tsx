import { useState } from "react";
import { LogOut, Search, Sun, Moon, Menu } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import { NotificationDropdown } from "@/components/NotificationDropdown";
import { useTheme } from "@/contexts/ThemeContext";

function formatRoleLabel(role?: string | null): string {
  switch (role) {
    case "owner":
      return "Owner";
    case "admin":
      return "Admin";
    case "task_manager":
      return "Task Manager";
    default:
      return "Team";
  }
}

function getInitials(name?: string | null): string {
  const clean = String(name || "").trim();
  if (!clean) return "U";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

interface TopNavProps {
  onMenuClick?: () => void;
}

export function TopNav({ onMenuClick }: TopNavProps) {
  const { profile, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [searchValue, setSearchValue] = useState("");

  const handleSignOut = async () => {
    await signOut();
    navigate("/login");
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchValue.trim();
    navigate(q ? `/leads?search=${encodeURIComponent(q)}` : "/leads");
  };

  const initials = getInitials(profile?.name);
  const roleLabel = formatRoleLabel(profile?.role);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-background px-3 sm:px-6">
      {/* Left side */}
      <div className="flex items-center gap-2 sm:gap-3">
        {onMenuClick && (
          <button
            onClick={onMenuClick}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        <div className="flex items-center gap-2 md:hidden">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg gradient-primary border border-border/40 font-display text-xs font-bold text-white">
            A
          </div>
        </div>

        <form onSubmit={handleSearchSubmit} className="relative hidden sm:block sm:w-64 lg:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            placeholder="Search leads, clients..."
            className="h-8 rounded-lg border-border bg-card pl-8 text-xs placeholder:text-muted-foreground/70 focus-visible:ring-1"
          />
        </form>
      </div>

      {/* Right side */}
      <div className="flex items-center gap-1.5 sm:gap-2.5">
        <button
          type="button"
          onClick={() => navigate("/leads")}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:hidden"
          title="Search leads"
        >
          <Search className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-card hover:text-foreground"
          title={theme === "dark" ? "Switch to Light Swiss theme" : "Switch to Matte Graphite Dark theme"}
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <NotificationDropdown />

        <button
          type="button"
          onClick={() => navigate("/profile")}
          className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1 text-xs transition-colors hover:bg-muted/60"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted font-mono text-[10px] font-semibold text-foreground">
            {initials}
          </span>
          <span className="font-medium text-foreground">{profile?.name || "User"}</span>
          <span className="text-muted-foreground">({roleLabel})</span>
        </button>

        <button
          type="button"
          onClick={handleSignOut}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          title="Sign out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
