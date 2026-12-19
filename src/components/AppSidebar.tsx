import { cn } from "@/lib/utils";
import { Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  ClipboardList,
  Calendar,
  UsersRound,
  Settings,
  ScrollText,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  BarChart3,
  Zap,
  Layers,
  X,
  CalendarCheck,
  UserX,
  FolderOpen,
  ChevronsUpDown,
} from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions, type RolePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { BRAND } from "@/lib/brand";
import { preloadRoute } from "@/lib/route-preload";

type NavGroupKey = "MAIN" | "WORK" | "BUSINESS" | "ADMIN";

type NavItem = {
  icon: React.ElementType;
  label: string;
  path: string;
  group: NavGroupKey;
  roles?: string[];
  resource?: keyof RolePermissions;
  anyResources?: Array<keyof RolePermissions>;
};

const GROUP_ORDER: NavGroupKey[] = ["MAIN", "WORK", "BUSINESS", "ADMIN"];

const navItems: NavItem[] = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/dashboard", group: "MAIN" },
  { icon: Users, label: "Leads", path: "/leads", group: "MAIN", resource: "leads" },
  { icon: CalendarCheck, label: "Meetings", path: "/meetings", group: "MAIN", resource: "meetings" },
  { icon: UserCheck, label: "Clients", path: "/clients", group: "MAIN", resource: "clients" },

  { icon: ClipboardList, label: "Tasks", path: "/tasks", group: "WORK", resource: "tasks" },
  { icon: Calendar, label: "Calendar", path: "/calendar", group: "WORK" },
  { icon: FolderOpen, label: "Documents", path: "/documents", group: "WORK" },

  {
    icon: CreditCard,
    label: "Payments",
    path: "/payments",
    group: "BUSINESS",
    resource: "payments",
    anyResources: ["payments", "invoices"],
  },
  { icon: BarChart3, label: "Reports", path: "/reports", group: "BUSINESS", resource: "reports" },

  {
    icon: UsersRound,
    label: "Team",
    path: "/team",
    group: "ADMIN",
    resource: "team",
    anyResources: ["team", "roles"],
  },
  { icon: Zap, label: "Integrations", path: "/integrations", group: "ADMIN", resource: "integrations" },
  { icon: Settings, label: "Settings", path: "/settings", group: "ADMIN", resource: "settings" },
  { icon: Layers, label: "Custom Fields", path: "/custom-fields", group: "ADMIN", resource: "customFields" },
  { icon: UserX, label: "Rejected Leads", path: "/rejected-leads", group: "ADMIN", resource: "rejectedLeads" },
  { icon: ScrollText, label: "Logs", path: "/logs", group: "ADMIN", roles: ["owner", "admin"] },
];

interface AppSidebarProps {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

function getInitials(name?: string | null): string {
  const clean = String(name || "").trim();
  if (!clean) return "U";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function AppSidebar({ mobileOpen, onMobileClose }: AppSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const { profile } = useAuth();
  const { hasAccessLevel, isOwner } = usePermissions();
  const isMobile = useIsMobile();
  const userRole = profile?.role || "team";

  const filteredItems = navItems.filter((item) => {
    if (item.path === "/dashboard" || item.path === "/calendar" || item.path === "/documents") return true;
    if (isOwner) return true;
    if (item.anyResources && item.anyResources.length > 0) {
      return item.anyResources.some((res) => hasAccessLevel(res, "view"));
    }
    if (item.resource) {
      return hasAccessLevel(item.resource, "view");
    }
    return !item.roles || item.roles.includes(userRole);
  });

  const handleNavClick = () => {
    if (isMobile && onMobileClose) onMobileClose();
  };

  const NavContent = ({ isMobileView = false }: { isMobileView?: boolean }) => {
    const isExpanded = !collapsed || isMobileView;
    const grouped = GROUP_ORDER.map((group) => ({
      group,
      items: filteredItems.filter((item) => item.group === group),
    })).filter((g) => g.items.length > 0);

    return (
      <>
        {/* Brand Header */}
        <div
          className={cn(
            "flex items-center gap-2.5 border-b border-sidebar-border px-4",
            isMobileView ? "h-14 justify-between" : "h-14"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg gradient-primary border border-border/40 font-display text-sm font-bold text-white shadow-sm">
              A
            </div>
            {isExpanded && (
              <div className="min-w-0">
                <div className="truncate font-display text-sm font-semibold tracking-tight text-foreground">
                  {BRAND.shortName} Solution
                </div>
                <p className="truncate text-[10px] font-medium text-muted-foreground">
                  Digital Growth Systems
                </p>
              </div>
            )}
          </div>
          {isMobileView && (
            <button
              onClick={onMobileClose}
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          {grouped.map(({ group, items }) => (
            <div key={group} className="space-y-0.5">
              {isExpanded && (
                <div className="px-2.5 pb-1 pt-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                  {group}
                </div>
              )}
              {items.map((item) => {
                const isActive =
                  location.pathname === item.path || location.pathname.startsWith(item.path + "/");
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={handleNavClick}
                    onMouseEnter={() => preloadRoute(item.path)}
                    onFocus={() => preloadRoute(item.path)}
                    title={!isExpanded ? item.label : undefined}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                      isActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground"
                    )}
                  >
                    <item.icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        isActive ? "text-foreground light:text-primary" : "text-muted-foreground group-hover:text-foreground"
                      )}
                    />
                    {isExpanded && <span className="truncate">{item.label}</span>}
                    {isActive && isExpanded && (
                      <span className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-400 light:bg-primary" />
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Profile Pill */}
        <div className="border-t border-sidebar-border p-2.5">
          <Link
            to="/profile"
            onClick={handleNavClick}
            onMouseEnter={() => preloadRoute("/profile")}
            title={!isExpanded ? "My Profile" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-sidebar-accent/60",
              location.pathname === "/profile" && "bg-sidebar-accent"
            )}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-[11px] font-semibold text-foreground">
              {getInitials(profile?.name)}
            </div>
            {isExpanded && (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-foreground">
                    {profile?.name || "My Profile"}
                  </p>
                  <p className="truncate text-[10px] capitalize text-muted-foreground">
                    {(profile?.role || "team").replace("_", " ")}
                  </p>
                </div>
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </>
            )}
          </Link>
        </div>
      </>
    );
  };

  if (isMobile) {
    return (
      <>
        {mobileOpen && (
          <div
            className="fixed inset-0 z-40 bg-background/70 backdrop-blur-sm transition-opacity"
            onClick={onMobileClose}
          />
        )}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-sidebar-border bg-sidebar transition-transform duration-200",
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <NavContent isMobileView />
        </aside>
      </>
    );
  }

  return (
    <aside
      className={cn(
        "relative flex flex-col border-r border-sidebar-border bg-sidebar transition-all duration-200",
        collapsed ? "w-[64px]" : "w-[228px]"
      )}
    >
      <NavContent />

      <button
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -right-3 top-16 z-20 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:text-foreground"
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
      </button>
    </aside>
  );
}
