import { supabase } from "@/integrations/supabase/client";
import { writeCachedCustomRoles } from "@/lib/auth-cache";

export type AccessLevel = "none" | "view" | "edit" | "full";

export const ACCESS_LEVELS: { value: AccessLevel; label: string; description: string }[] = [
  { value: "none", label: "None", description: "No access" },
  { value: "view", label: "View", description: "Can view only" },
  { value: "edit", label: "Edit", description: "Can view and edit" },
  { value: "full", label: "Full", description: "Full access including delete" },
];

export interface ResourcePermissions {
  access: AccessLevel;
  create?: boolean;
  read?: boolean;
  update?: boolean;
  delete?: boolean;
}

export interface RolePermissions {
  leads: ResourcePermissions;
  meetings: ResourcePermissions;
  rejectedLeads: ResourcePermissions;
  clients: ResourcePermissions;
  tasks: ResourcePermissions;
  invoices: ResourcePermissions;
  payments: ResourcePermissions;
  properties: ResourcePermissions;
  campaigns: ResourcePermissions;
  communications: ResourcePermissions;
  reports: ResourcePermissions;
  team: ResourcePermissions;
  settings: ResourcePermissions;
  roles: ResourcePermissions;
  integrations: ResourcePermissions;
  customFields: ResourcePermissions;
  automations: ResourcePermissions;
}

export interface CustomRole {
  id: string;
  name: string;
  description: string | null;
  is_system: boolean;
  permissions: RolePermissions;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export function accessLevelToActions(level: AccessLevel): { create: boolean; read: boolean; update: boolean; delete: boolean } {
  switch (level) {
    case "none":
      return { create: false, read: false, update: false, delete: false };
    case "view":
      return { create: false, read: true, update: false, delete: false };
    case "edit":
      return { create: true, read: true, update: true, delete: false };
    case "full":
      return { create: true, read: true, update: true, delete: true };
    default:
      return { create: false, read: false, update: false, delete: false };
  }
}

export function actionsToAccessLevel(perms: { create?: boolean; read?: boolean; update?: boolean; delete?: boolean }): AccessLevel {
  const { create, read, update, delete: del } = perms;
  if (create && read && update && del) return "full";
  if (create && read && update) return "edit";
  if (read && !create && !update && !del) return "view";
  return "none";
}

export const createDefaultResource = (access: AccessLevel = "none"): ResourcePermissions => ({
  access,
  ...accessLevelToActions(access),
});

export const DEFAULT_PERMISSIONS: RolePermissions = {
  leads: createDefaultResource("view"),
  meetings: createDefaultResource("view"),
  rejectedLeads: createDefaultResource("view"),
  clients: createDefaultResource("view"),
  tasks: createDefaultResource("view"),
  invoices: createDefaultResource("none"),
  payments: createDefaultResource("none"),
  properties: createDefaultResource("none"),
  campaigns: createDefaultResource("none"),
  communications: createDefaultResource("view"),
  reports: createDefaultResource("none"),
  team: createDefaultResource("none"),
  settings: createDefaultResource("none"),
  roles: createDefaultResource("none"),
  integrations: createDefaultResource("none"),
  customFields: createDefaultResource("none"),
  automations: createDefaultResource("none"),
};

export const OWNER_PERMISSIONS: RolePermissions = {
  leads: createDefaultResource("full"),
  meetings: createDefaultResource("full"),
  rejectedLeads: createDefaultResource("full"),
  clients: createDefaultResource("full"),
  tasks: createDefaultResource("full"),
  invoices: createDefaultResource("full"),
  payments: createDefaultResource("full"),
  properties: createDefaultResource("full"),
  campaigns: createDefaultResource("full"),
  communications: createDefaultResource("full"),
  reports: createDefaultResource("full"),
  team: createDefaultResource("full"),
  settings: createDefaultResource("full"),
  roles: createDefaultResource("full"),
  integrations: createDefaultResource("full"),
  customFields: createDefaultResource("full"),
  automations: createDefaultResource("full"),
};

/** Fetch, normalize, and cache custom roles so AuthContext and usePermissions share one queryFn. */
export async function fetchAndCacheCustomRoles(userId?: string | null): Promise<CustomRole[]> {
  const { data, error } = await supabase
    .from("custom_roles")
    .select("*")
    .order("is_system", { ascending: false })
    .order("name");
  if (error) throw error;

  const mapped = (data || []).map((role) => {
    const perms = role.permissions as any;
    if (perms?.leads?.access) {
      const normalized = {
        ...DEFAULT_PERMISSIONS,
        ...perms,
        meetings: perms.meetings || perms.leads,
        rejectedLeads: perms.rejectedLeads || perms.leads,
      };
      return { ...role, permissions: normalized as RolePermissions } as CustomRole;
    }

    const migrated: Partial<RolePermissions> = {};
    Object.entries(perms || {}).forEach(([key, actions]: [string, any]) => {
      if (typeof actions === "object" && actions !== null) {
        const level = actionsToAccessLevel(actions);
        (migrated as any)[key] = { access: level, ...actions };
      }
    });
    Object.keys(DEFAULT_PERMISSIONS).forEach((key) => {
      if (!(migrated as any)[key]) {
        (migrated as any)[key] = DEFAULT_PERMISSIONS[key as keyof RolePermissions];
      }
    });
    return { ...role, permissions: migrated as RolePermissions } as CustomRole;
  });

  if (userId) {
    writeCachedCustomRoles(userId, mapped);
  }
  return mapped;
}
