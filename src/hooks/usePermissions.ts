import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { readCachedCustomRoles } from "@/lib/auth-cache";
import {
  ACCESS_LEVELS,
  DEFAULT_PERMISSIONS,
  OWNER_PERMISSIONS,
  accessLevelToActions,
  actionsToAccessLevel,
  createDefaultResource,
  fetchAndCacheCustomRoles,
  type AccessLevel,
  type CustomRole,
  type ResourcePermissions,
  type RolePermissions,
} from "@/lib/permission-utils";

export {
  ACCESS_LEVELS,
  DEFAULT_PERMISSIONS,
  OWNER_PERMISSIONS,
  accessLevelToActions,
  actionsToAccessLevel,
  type AccessLevel,
  type CustomRole,
  type ResourcePermissions,
  type RolePermissions,
};

// ─── Role presets ─────────────────────────────────────────────────────────────
export const ROLE_PRESETS: Record<string, { label: string; description: string; color: string; permissions: RolePermissions }> = {
  sales_rep: {
    label: "Sales Representative",
    description: "Manage leads and prospects, track deals",
    color: "#3b82f6",
    permissions: {
      leads: createDefaultResource("full"),
      meetings: createDefaultResource("full"),
      rejectedLeads: createDefaultResource("edit"),
      clients: createDefaultResource("view"),
      tasks: createDefaultResource("edit"),
      invoices: createDefaultResource("view"),
      payments: createDefaultResource("none"),
      properties: createDefaultResource("view"),
      campaigns: createDefaultResource("view"),
      communications: createDefaultResource("full"),
      reports: createDefaultResource("view"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
  account_manager: {
    label: "Account Manager",
    description: "Full access to clients, leads and tasks",
    color: "#8b5cf6",
    permissions: {
      leads: createDefaultResource("full"),
      meetings: createDefaultResource("full"),
      rejectedLeads: createDefaultResource("full"),
      clients: createDefaultResource("full"),
      tasks: createDefaultResource("full"),
      invoices: createDefaultResource("edit"),
      payments: createDefaultResource("view"),
      properties: createDefaultResource("edit"),
      campaigns: createDefaultResource("edit"),
      communications: createDefaultResource("full"),
      reports: createDefaultResource("view"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
  project_manager: {
    label: "Project Manager",
    description: "Manage tasks, timelines, and team coordination",
    color: "#f59e0b",
    permissions: {
      leads: createDefaultResource("view"),
      meetings: createDefaultResource("edit"),
      rejectedLeads: createDefaultResource("view"),
      clients: createDefaultResource("edit"),
      tasks: createDefaultResource("full"),
      invoices: createDefaultResource("view"),
      payments: createDefaultResource("none"),
      properties: createDefaultResource("view"),
      campaigns: createDefaultResource("edit"),
      communications: createDefaultResource("full"),
      reports: createDefaultResource("view"),
      team: createDefaultResource("view"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("view"),
    },
  },
  content_writer: {
    label: "Content Writer",
    description: "View leads, update assigned tasks",
    color: "#10b981",
    permissions: {
      leads: createDefaultResource("view"),
      meetings: createDefaultResource("view"),
      rejectedLeads: createDefaultResource("view"),
      clients: createDefaultResource("view"),
      tasks: createDefaultResource("edit"),
      invoices: createDefaultResource("none"),
      payments: createDefaultResource("none"),
      properties: createDefaultResource("view"),
      campaigns: createDefaultResource("view"),
      communications: createDefaultResource("view"),
      reports: createDefaultResource("none"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
  designer: {
    label: "Designer",
    description: "View projects and tasks, limited access",
    color: "#ec4899",
    permissions: {
      leads: createDefaultResource("view"),
      meetings: createDefaultResource("view"),
      rejectedLeads: createDefaultResource("view"),
      clients: createDefaultResource("view"),
      tasks: createDefaultResource("edit"),
      invoices: createDefaultResource("none"),
      payments: createDefaultResource("none"),
      properties: createDefaultResource("view"),
      campaigns: createDefaultResource("edit"),
      communications: createDefaultResource("view"),
      reports: createDefaultResource("none"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
  seo_specialist: {
    label: "SEO Specialist",
    description: "Access to clients, campaigns and reports",
    color: "#06b6d4",
    permissions: {
      leads: createDefaultResource("view"),
      meetings: createDefaultResource("view"),
      rejectedLeads: createDefaultResource("view"),
      clients: createDefaultResource("view"),
      tasks: createDefaultResource("edit"),
      invoices: createDefaultResource("none"),
      payments: createDefaultResource("none"),
      properties: createDefaultResource("none"),
      campaigns: createDefaultResource("full"),
      communications: createDefaultResource("view"),
      reports: createDefaultResource("view"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
  billing_manager: {
    label: "Billing Manager",
    description: "Full invoices and payments access",
    color: "#22c55e",
    permissions: {
      leads: createDefaultResource("view"),
      meetings: createDefaultResource("view"),
      rejectedLeads: createDefaultResource("view"),
      clients: createDefaultResource("view"),
      tasks: createDefaultResource("view"),
      invoices: createDefaultResource("full"),
      payments: createDefaultResource("full"),
      properties: createDefaultResource("none"),
      campaigns: createDefaultResource("none"),
      communications: createDefaultResource("view"),
      reports: createDefaultResource("full"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
  read_only: {
    label: "Read Only",
    description: "Can only view data, no modifications",
    color: "#6b7280",
    permissions: {
      leads: createDefaultResource("view"),
      meetings: createDefaultResource("view"),
      rejectedLeads: createDefaultResource("view"),
      clients: createDefaultResource("view"),
      tasks: createDefaultResource("view"),
      invoices: createDefaultResource("view"),
      payments: createDefaultResource("view"),
      properties: createDefaultResource("view"),
      campaigns: createDefaultResource("view"),
      communications: createDefaultResource("view"),
      reports: createDefaultResource("view"),
      team: createDefaultResource("none"),
      settings: createDefaultResource("none"),
      roles: createDefaultResource("none"),
      integrations: createDefaultResource("none"),
      customFields: createDefaultResource("none"),
      automations: createDefaultResource("none"),
    },
  },
};

// ─── Resource groups for UI ───────────────────────────────────────────────────
export const RESOURCE_GROUPS = [
  {
    group: "CRM Core",
    color: "text-blue-500",
    icon: "👤",
    resources: [
      { key: "leads", label: "Leads", icon: "👤", description: "Prospect management" },
      { key: "meetings", label: "Meeting", icon: "📅", description: "Won leads & meeting PDFs" },
      { key: "rejectedLeads", label: "Rejected Leads", icon: "🚫", description: "5-point rejected leads & restore" },
      { key: "clients", label: "Clients", icon: "🏢", description: "Client accounts" },
      { key: "tasks", label: "Tasks", icon: "✅", description: "Task management" },
    ],
  },
  {
    group: "Properties & Listings",
    color: "text-purple-500",
    icon: "🏠",
    resources: [
      { key: "properties", label: "Properties", icon: "🏠", description: "Real estate listings" },
    ],
  },
  {
    group: "Marketing",
    color: "text-pink-500",
    icon: "📣",
    resources: [
      { key: "campaigns", label: "Campaigns", icon: "📣", description: "Marketing campaigns" },
      { key: "communications", label: "Communications", icon: "💬", description: "Emails, calls, messages" },
    ],
  },
  {
    group: "Finance",
    color: "text-emerald-500",
    icon: "💰",
    resources: [
      { key: "invoices", label: "Invoices", icon: "🧾", description: "Invoice management" },
      { key: "payments", label: "Payments", icon: "💳", description: "Payment tracking" },
    ],
  },
  {
    group: "Analytics",
    color: "text-cyan-500",
    icon: "📊",
    resources: [
      { key: "reports", label: "Reports", icon: "📊", description: "Analytics & reports" },
    ],
  },
  {
    group: "Administration",
    color: "text-amber-500",
    icon: "⚙️",
    resources: [
      { key: "team", label: "Team", icon: "👥", description: "Team management" },
      { key: "roles", label: "Roles", icon: "🔐", description: "Roles & permissions" },
      { key: "settings", label: "Settings", icon: "⚙️", description: "System settings" },
      { key: "integrations", label: "Integrations", icon: "🔌", description: "Third-party connections" },
      { key: "customFields", label: "Custom Fields", icon: "📝", description: "Custom properties" },
      { key: "automations", label: "Automations", icon: "⚡", description: "Workflow automations" },
    ],
  },
];

// ─── Query hook ───────────────────────────────────────────────────────────────
export function useCustomRoles() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["custom-roles"],
    enabled: !!user?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    initialData: () => readCachedCustomRoles<CustomRole>(user?.id),
    initialDataUpdatedAt: 0,
    queryFn: () => fetchAndCacheCustomRoles(user?.id),
  });
}

const SYSTEM_ROLE_NAME_MAP: Record<string, string> = {
  owner: "owner",
  admin: "admin",
  team: "team",
  task_manager: "task manager",
};

const ADMIN_FALLBACK_PERMISSIONS: RolePermissions = {
  ...DEFAULT_PERMISSIONS,
  leads: createDefaultResource("full"),
  meetings: createDefaultResource("full"),
  rejectedLeads: createDefaultResource("full"),
  clients: createDefaultResource("full"),
  tasks: createDefaultResource("full"),
  invoices: createDefaultResource("edit"),
  communications: createDefaultResource("view"),
  reports: createDefaultResource("view"),
  team: createDefaultResource("edit"),
  customFields: createDefaultResource("edit"),
};

const TASK_MANAGER_FALLBACK_PERMISSIONS: RolePermissions = {
  ...DEFAULT_PERMISSIONS,
  tasks: createDefaultResource("edit"),
};

// ─── Main permissions hook ────────────────────────────────────────────────────
export function usePermissions() {
  const { profile, loading: authLoading } = useAuth();
  const { data: roles = [], isLoading: rolesLoading } = useCustomRoles();

  const isOwner = profile?.role === "owner";
  const isAdmin = profile?.role === "admin";

  // Find the user's assigned custom role first; if unset, fall back to their system role record
  const systemRoleName = SYSTEM_ROLE_NAME_MAP[profile?.role || "team"] || "team";
  const assignedCustomRole = (profile as any)?.custom_role_id
    ? roles.find((r) => r.id === (profile as any).custom_role_id)
    : undefined;
  const systemRoleRecord = roles.find(
    (r) => r.is_system && r.name.trim().toLowerCase() === systemRoleName
  );
  const userRole = assignedCustomRole || systemRoleRecord;
  const roleFallback = isAdmin
    ? ADMIN_FALLBACK_PERMISSIONS
    : profile?.role === "task_manager"
      ? TASK_MANAGER_FALLBACK_PERMISSIONS
      : DEFAULT_PERMISSIONS;
  const permissions: RolePermissions = isOwner
    ? OWNER_PERMISSIONS
    : userRole?.permissions || roleFallback;

  /**
   * Check if user can perform action on resource
   * @param resource - Resource key (leads, clients, tasks, etc.)
   * @param action - Action type (create, read, update, delete, view, edit, full)
   */
  const can = (resource: keyof RolePermissions, action: string): boolean => {
    if (isOwner) return true;

    const resourcePerms = permissions[resource];
    if (!resourcePerms) return false;

    // Check access level first
    const level = resourcePerms.access;
    const levelActions = accessLevelToActions(level);

    // Map action to level action
    const actionMap: Record<string, keyof typeof levelActions> = {
      create: "create",
      read: "read",
      view: "read",
      update: "update",
      edit: "update",
      manage: "update",
      delete: "delete",
      full: "delete", // full implies delete access
      invite: "create",
      export: "read",
    };

    const mappedAction = actionMap[action] || action;

    // Check granular override first, then level
    const granular = (resourcePerms as any)[mappedAction];
    if (typeof granular === "boolean") return granular;

    return levelActions[mappedAction as keyof typeof levelActions] ?? false;
  };

  /**
   * Get access level for a resource
   */
  const getAccessLevel = (resource: keyof RolePermissions): AccessLevel => {
    if (isOwner) return "full";
    const resourcePerms = permissions[resource];
    if (!resourcePerms) return "none";
    if (resourcePerms.access) return resourcePerms.access;
    return actionsToAccessLevel(resourcePerms);
  };

  /**
   * Check if user has at least the specified access level
   */
  const hasAccessLevel = (resource: keyof RolePermissions, minLevel: AccessLevel): boolean => {
    const levels: AccessLevel[] = ["none", "view", "edit", "full"];
    const currentLevel = getAccessLevel(resource);
    return levels.indexOf(currentLevel) >= levels.indexOf(minLevel);
  };

  return {
    permissions,
    can,
    isOwner,
    isAdmin,
    userRole,
    getAccessLevel,
    hasAccessLevel,
    loading: authLoading || (!!profile && !isOwner && rolesLoading),
  };
}
