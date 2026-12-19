import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Loader2, Trash2, MoreHorizontal, UserX, UserCheck, Shield, Pencil, Copy, Users, ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Navigate } from "react-router-dom";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { z } from "zod";
import { logActivity } from "@/hooks/useActivityLog";
import { useCustomRoles, type CustomRole, type RolePermissions, DEFAULT_PERMISSIONS, ROLE_PRESETS, RESOURCE_GROUPS, ACCESS_LEVELS, accessLevelToActions, type AccessLevel } from "@/hooks/usePermissions";
import { usePermissions } from "@/hooks/usePermissions";
import {
  Tooltip, TooltipContent, TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Ban, Eye, PenLine, Crown, ChevronDown, ChevronUp, Sparkles, IdCard, MessageSquare } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { DepartmentsSection } from "@/components/team/DepartmentsSection";
import { buildEmployeeIdPreview, type CrmDepartment, type CrmSubDepartment } from "@/lib/employee-id";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp-notifications";

const roleBadge: Record<string, string> = {
  owner: "bg-destructive/20 text-destructive",
  admin: "bg-primary/20 text-primary",
  task_manager: "bg-warning/20 text-warning",
  team: "bg-success/20 text-success",
};

const statusBadge: Record<string, string> = {
  active: "bg-success/20 text-success",
  inactive: "bg-muted text-muted-foreground",
};

const createUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().trim().email("Invalid email"),
  password: z.string().min(8, "Min 8 characters").max(72),
  role: z.enum(["admin", "team", "task_manager"]),
});

// ─── Access Level Picker ──────────────────────────────────────────────────────

const ACCESS_LEVEL_ICONS: Record<AccessLevel, React.ReactNode> = {
  none: <Ban className="h-3 w-3" />,
  view: <Eye className="h-3 w-3" />,
  edit: <PenLine className="h-3 w-3" />,
  full: <Crown className="h-3 w-3" />,
};

const ACCESS_LEVEL_COLORS: Record<AccessLevel, string> = {
  none: "bg-muted text-muted-foreground border-border",
  view: "bg-blue-500/10 text-blue-600 border-blue-500/25",
  edit: "bg-amber-500/10 text-amber-600 border-amber-500/25",
  full: "bg-emerald-500/10 text-emerald-600 border-emerald-500/25",
};

function AccessLevelPicker({ value, onChange, disabled }: { value: AccessLevel; onChange: (level: AccessLevel) => void; disabled?: boolean }) {
  return (
    <div className="flex gap-1">
      {ACCESS_LEVELS.map((level) => (
        <Tooltip key={level.value}>
          <TooltipTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(level.value)}
              className={cn(
                "flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all",
                value === level.value
                  ? ACCESS_LEVEL_COLORS[level.value]
                  : "bg-transparent text-muted-foreground/50 border-transparent hover:bg-muted/50",
                disabled && "cursor-not-allowed opacity-50"
              )}
            >
              {ACCESS_LEVEL_ICONS[level.value]}
              {level.label}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">{level.description}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

// ─── Permission Matrix ────────────────────────────────────────────────────────

function PermissionMatrix({ permissions, onChange, disabled }: { permissions: RolePermissions; onChange: (perms: RolePermissions) => void; disabled?: boolean }) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    RESOURCE_GROUPS.reduce((acc, g) => ({ ...acc, [g.group]: true }), {})
  );

  const setResourceAccess = (resource: string, level: AccessLevel) => {
    const updated = { ...permissions };
    const actions = accessLevelToActions(level);
    (updated as any)[resource] = { access: level, ...actions };
    onChange(updated);
  };

  const setGroupAccess = (group: typeof RESOURCE_GROUPS[0], level: AccessLevel) => {
    const updated = { ...permissions };
    const actions = accessLevelToActions(level);
    group.resources.forEach(res => {
      (updated as any)[res.key] = { access: level, ...actions };
    });
    onChange(updated);
  };

  const getGroupLevel = (group: typeof RESOURCE_GROUPS[0]): AccessLevel | "mixed" => {
    const levels = group.resources.map(res => (permissions as any)[res.key]?.access || "none");
    const unique = [...new Set(levels)];
    return unique.length === 1 ? unique[0] as AccessLevel : "mixed";
  };

  return (
    <div className="space-y-2">
      {RESOURCE_GROUPS.map((group) => {
        const isExpanded = expandedGroups[group.group];
        const groupLevel = getGroupLevel(group);
        return (
          <div key={group.group} className="rounded-lg border border-border overflow-hidden">
            <div
              className="flex items-center justify-between px-3 py-2.5 bg-muted/30 cursor-pointer select-none"
              onClick={() => setExpandedGroups(p => ({ ...p, [group.group]: !isExpanded }))}
            >
              <div className="flex items-center gap-2">
                {isExpanded ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
                <span className="text-sm">{group.icon}</span>
                <span className={cn("font-mono text-[10px] font-semibold uppercase tracking-widest", group.color)}>
                  {group.group}
                </span>
                {groupLevel !== "none" && groupLevel !== "mixed" && (
                  <Badge className={cn("h-4 px-1.5 text-[9px] border", ACCESS_LEVEL_COLORS[groupLevel])}>
                    {groupLevel.charAt(0).toUpperCase() + groupLevel.slice(1)}
                  </Badge>
                )}
                {groupLevel === "mixed" && <Badge variant="outline" className="h-4 px-1.5 text-[9px]">Mixed</Badge>}
              </div>
              {!disabled && (
                <div className="flex gap-1" onClick={e => e.stopPropagation()}>
                  {(["none", "view", "edit", "full"] as AccessLevel[]).map(level => (
                    <button
                      key={level}
                      type="button"
                      className={cn(
                        "rounded px-2 py-0.5 text-[10px] font-medium transition-colors",
                        groupLevel === level ? ACCESS_LEVEL_COLORS[level] : "text-muted-foreground/60 hover:bg-muted/60"
                      )}
                      onClick={() => setGroupAccess(group, level)}
                    >
                      {level.charAt(0).toUpperCase() + level.slice(1)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {isExpanded && (
              <div className="divide-y divide-border/40">
                {group.resources.map((res) => {
                  const currentLevel: AccessLevel = (permissions as any)[res.key]?.access || "none";
                  return (
                    <div key={res.key} className="flex items-center justify-between px-4 py-3 hover:bg-muted/10">
                      <div className="flex items-center gap-3 min-w-[140px]">
                        <span className="text-base leading-none">{res.icon}</span>
                        <div>
                          <span className="text-sm font-medium text-foreground">{res.label}</span>
                          <p className="text-[10px] text-muted-foreground">{res.description}</p>
                        </div>
                      </div>
                      <AccessLevelPicker value={currentLevel} onChange={(level) => setResourceAccess(res.key, level)} disabled={disabled} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Delete Member Dialog with Reassignment ───────────────────────────────────

function DeleteMemberDialog({
  member,
  team,
  onConfirm,
  isPending,
}: {
  member: { id: string; name: string };
  team: { id: string; name: string; role: string; status: string }[];
  onConfirm: (reassignTo: string | null) => void;
  isPending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reassignTo, setReassignTo] = useState<string>("none");
  const [showCounts, setShowCounts] = useState<{ leads: number; clients: number; tasks: number } | null>(null);
  const [loadingCounts, setLoadingCounts] = useState(false);

  const activeMembers = team.filter(m => m.id !== member.id && m.status === "active");

  const loadCounts = async () => {
    setLoadingCounts(true);
    try {
      const [leads, clients, tasks] = await Promise.all([
        supabase.from("leads").select("id", { count: "exact", head: true }).eq("assigned_to", member.id).not("status", "in", '("lead_won","lead_lost")'),
        supabase.from("clients").select("id", { count: "exact", head: true }).eq("assigned_manager", member.id).eq("status", "active"),
        supabase.from("tasks").select("id", { count: "exact", head: true }).eq("assigned_to", member.id).in("status", ["pending", "in_progress"]),
      ]);
      setShowCounts({
        leads: leads.count || 0,
        clients: clients.count || 0,
        tasks: tasks.count || 0,
      });
    } catch {
      setShowCounts({ leads: 0, clients: 0, tasks: 0 });
    } finally {
      setLoadingCounts(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => {
      setOpen(o);
      if (o) {
        setReassignTo("none");
        setShowCounts(null);
        loadCounts();
      }
    }}>
      <DialogTrigger asChild>
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onSelect={(e) => e.preventDefault()}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Delete User
        </DropdownMenuItem>
      </DialogTrigger>
      <DialogContent className="border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-destructive">Delete {member.name}?</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            This will permanently remove this user. This action cannot be undone.
          </p>

          {loadingCounts ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking active assignments...
            </div>
          ) : showCounts && (showCounts.leads > 0 || showCounts.clients > 0 || showCounts.tasks > 0) ? (
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-warning">
                <ArrowRightLeft className="h-4 w-4" />
                Active Assignments Found
              </div>
              <div className="flex gap-4 text-xs text-muted-foreground">
                {showCounts.leads > 0 && <span>{showCounts.leads} active lead{showCounts.leads > 1 ? "s" : ""}</span>}
                {showCounts.clients > 0 && <span>{showCounts.clients} active client{showCounts.clients > 1 ? "s" : ""}</span>}
                {showCounts.tasks > 0 && <span>{showCounts.tasks} active task{showCounts.tasks > 1 ? "s" : ""}</span>}
              </div>
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Reassign to
                </label>
                <Select value={reassignTo} onValueChange={setReassignTo}>
                  <SelectTrigger className="border-border bg-muted/30">
                    <SelectValue placeholder="Select team member" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Don't reassign (nullify)</SelectItem>
                    {activeMembers.map(m => (
                      <SelectItem key={m.id} value={m.id}>{m.name} ({m.role})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground">
                  Active leads, clients and tasks will be transferred to this member
                </p>
              </div>
            </div>
          ) : showCounts ? (
            <p className="text-sm text-muted-foreground">No active assignments found for this member.</p>
          ) : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant="destructive"
            onClick={() => {
              onConfirm(reassignTo === "none" ? null : reassignTo);
              setOpen(false);
            }}
            disabled={isPending}
          >
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

const TeamPage = () => {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { can } = usePermissions();
  const { data: customRoles = [] } = useCustomRoles();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    role: "team",
    customRoleId: "",
    departmentId: "",
    subDepartmentId: "",
    whatsappNumber: "",
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [roleEditId, setRoleEditId] = useState<string | null>(null);
  const [roleEditValue, setRoleEditValue] = useState<string>("");
  const [deptAssignMember, setDeptAssignMember] = useState<{
    id: string;
    name: string;
    employee_id?: string | null;
    department_id?: string | null;
    sub_department_id?: string | null;
  } | null>(null);
  const [assignDeptId, setAssignDeptId] = useState<string>("");
  const [assignSubDeptId, setAssignSubDeptId] = useState<string>("");
  const [waEditMember, setWaEditMember] = useState<{
    id: string;
    name: string;
    whatsapp_number?: string | null;
    whatsapp_opt_in?: boolean;
  } | null>(null);
  const [waNumberInput, setWaNumberInput] = useState("");
  const [waOptInInput, setWaOptInInput] = useState(true);

  const canInvite = can("team", "invite");
  const canManage = can("team", "manage");
  const canViewRoles = can("roles", "view");
  const canEditRoles = profile?.role === "owner" || can("roles", "update");
  const canManageDepartments = profile?.role === "owner" || profile?.role === "admin";

  if (profile && !canInvite && !canManage && !canViewRoles && profile.role !== "owner") {
    return <Navigate to="/dashboard" replace />;
  }

  const { data: team = [], isLoading } = useQuery({
    queryKey: ["team"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("*").order("created_at", { ascending: true });
      return data || [];
    },
  });

  const { data: departments = [] } = useQuery({
    queryKey: ["crm-departments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_departments")
        .select("*")
        .order("sort_index", { ascending: true });
      if (error) throw error;
      return (data || []) as CrmDepartment[];
    },
  });

  const { data: subDepartments = [] } = useQuery({
    queryKey: ["crm-sub-departments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_sub_departments")
        .select("*")
        .order("sort_index", { ascending: true });
      if (error) throw error;
      return (data || []) as CrmSubDepartment[];
    },
  });

  const createMember = useMutation({
    mutationFn: async () => {
      const parsed = createUserSchema.safeParse(formData);
      const nextErrors: Record<string, string> = {};
      if (!parsed.success) {
        parsed.error.errors.forEach((e) => { nextErrors[e.path[0] as string] = e.message; });
      }
      if (formData.departmentId && !formData.subDepartmentId) {
        nextErrors.subDepartmentId = "Sub-department is required";
      }
      if (formData.whatsappNumber.trim() && !normalizeWhatsAppPhone(formData.whatsappNumber)) {
        nextErrors.whatsappNumber = "Enter valid 10-digit or +E.164 WhatsApp number";
      }
      if (Object.keys(nextErrors).length > 0 || !parsed.success) {
        setFormErrors(nextErrors);
        throw new Error("Validation failed");
      }
      setFormErrors({});
      const { data: userId, error } = await supabase.rpc("create_team_member" as any, {
        p_name: parsed.data.name,
        p_email: parsed.data.email,
        p_password: parsed.data.password,
        p_role: parsed.data.role,
        p_department_id: formData.departmentId || null,
        p_sub_department_id: formData.subDepartmentId || null,
        p_custom_role_id: formData.customRoleId || null,
      });

      if (error || !userId) {
        throw new Error(error?.message || "Failed to create user");
      }

      if (formData.whatsappNumber.trim()) {
        const normalizedWa = normalizeWhatsAppPhone(formData.whatsappNumber);
        if (normalizedWa) {
          await supabase
            .from("profiles")
            .update({ whatsapp_number: normalizedWa, whatsapp_opt_in: true })
            .eq("id", userId as string);
        }
      }
      return { userId, name: parsed.data.name, role: parsed.data.role, email: parsed.data.email };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Team member created" });
      setFormData({
        name: "",
        email: "",
        password: "",
        role: "team",
        customRoleId: "",
        departmentId: "",
        subDepartmentId: "",
        whatsappNumber: "",
      });
      setDialogOpen(false);
      logActivity({ entity: "team", entityId: data.userId as string, action: "member_created", metadata: { member_name: data.name, role: data.role, email: data.email } });
    },
    onError: (err: Error) => {
      if (err.message !== "Validation failed") toast({ title: "Failed to create user", description: err.message, variant: "destructive" });
    },
  });

  const assignDepartmentMut = useMutation({
    mutationFn: async () => {
      if (!deptAssignMember) throw new Error("No member selected");
      if (!assignDeptId || !assignSubDeptId) throw new Error("Select both department and sub-department");
      const { data: generatedId, error } = await supabase.rpc("assign_employee_department" as any, {
        p_user_id: deptAssignMember.id,
        p_department_id: assignDeptId,
        p_sub_department_id: assignSubDeptId,
      });
      if (error) throw error;
      return {
        memberId: deptAssignMember.id,
        memberName: deptAssignMember.name,
        employeeId: generatedId as string | null,
      };
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({
        title: "Department updated",
        description: res.employeeId ? `Employee ID: ${res.employeeId}` : undefined,
      });
      setDeptAssignMember(null);
      setAssignDeptId("");
      setAssignSubDeptId("");
    },
    onError: (err: Error) => {
      toast({ title: "Failed to assign department", description: err.message, variant: "destructive" });
    },
  });

  const saveMemberWhatsApp = useMutation({
    mutationFn: async () => {
      if (!waEditMember) throw new Error("No member selected");
      const raw = waNumberInput.trim();
      const normalized = raw ? normalizeWhatsAppPhone(raw) : null;
      if (raw && !normalized) {
        throw new Error("Invalid number. Use 10-digit mobile or +91XXXXXXXXXX");
      }
      const { error } = await supabase
        .from("profiles")
        .update({ whatsapp_number: normalized, whatsapp_opt_in: waOptInInput })
        .eq("id", waEditMember.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "WhatsApp alert settings updated" });
      setWaEditMember(null);
    },
    onError: (err: Error) => {
      toast({ title: "Failed to update WhatsApp", description: err.message, variant: "destructive" });
    },
  });

  const deleteMember = useMutation({
    mutationFn: async ({ userId, memberName, reassignTo }: { userId: string; memberName: string; reassignTo: string | null }) => {
      const { error } = await supabase.rpc("delete_team_member" as any, {
        p_user_id: userId,
        p_reassign_to: reassignTo,
      });
      if (error) throw new Error(error.message || "Failed to delete user");
      return { memberName, userId, reassignedTo: reassignTo };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Team member deleted" });
      logActivity({ entity: "team", entityId: data.userId, action: "member_deleted", metadata: { member_name: data.memberName } });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to delete user", description: err.message, variant: "destructive" });
    },
  });

  const updateRole = useMutation({
    mutationFn: async ({ userId, newRole, memberName, oldRole }: { userId: string; newRole: string; memberName: string; oldRole: string }) => {
      const { data, error } = await supabase
        .from("profiles")
        .update({ role: newRole as any })
        .eq("id", userId)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Permission denied updating member role");
      return { userId, newRole, memberName, oldRole };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Role updated" });
      setRoleEditId(null);
      logActivity({ entity: "team", entityId: data.userId, action: "role_changed", metadata: { member_name: data.memberName, old_role: data.oldRole, new_role: data.newRole } });
    },
    onError: (err: Error) => toast({ title: "Failed to update role", description: err.message, variant: "destructive" }),
  });

  const toggleStatus = useMutation({
    mutationFn: async ({ userId, currentStatus, memberName }: { userId: string; currentStatus: string; memberName: string }) => {
      const newStatus = currentStatus === "active" ? "inactive" : "active";
      const { data, error } = await supabase
        .from("profiles")
        .update({ status: newStatus as any })
        .eq("id", userId)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Permission denied updating member status");
      return { userId, newStatus, memberName, oldStatus: currentStatus };
    },
    onSuccess: async (data) => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: data.newStatus === "active" ? "Member reactivated" : "Member deactivated" });
      logActivity({ entity: "team", entityId: data.userId, action: data.newStatus === "active" ? "member_reactivated" : "member_deactivated", metadata: { member_name: data.memberName } });
    },
    onError: (err: Error) => toast({ title: "Failed to update status", description: err.message, variant: "destructive" }),
  });

  const updateCustomRole = useMutation({
    mutationFn: async ({ userId, customRoleId }: { userId: string; customRoleId: string | null }) => {
      const { data, error } = await supabase
        .from("profiles")
        .update({ custom_role_id: customRoleId })
        .eq("id", userId)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Permission denied updating permission role");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Permission role updated" });
    },
    onError: (err: Error) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const updateAssignmentView = useMutation({
    mutationFn: async ({ userId, canViewUnassigned }: { userId: string; canViewUnassigned: boolean }) => {
      const { data, error } = await supabase
        .from("profiles")
        .update({ can_view_unassigned: canViewUnassigned })
        .eq("id", userId)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Permission denied updating assignment visibility");
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({
        title: variables.canViewUnassigned ? "Assigned + unassigned enabled" : "Assigned-only view enabled",
      });
    },
    onError: (err: Error) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
      ...(field === "departmentId" ? { subDepartmentId: "" } : {}),
    }));
    setFormErrors((prev) => {
      const n = { ...prev };
      delete n[field];
      if (field === "departmentId") delete n.subDepartmentId;
      return n;
    });
  };

  const selectedCreateDept = departments.find((d) => d.id === formData.departmentId);
  const filteredCreateSubDepts = subDepartments.filter((s) => s.department_id === formData.departmentId);
  const selectedCreateSub = filteredCreateSubDepts.find((s) => s.id === formData.subDepartmentId);
  const createIdPreview = buildEmployeeIdPreview(selectedCreateDept?.code, selectedCreateSub?.code);

  const selectedAssignDept = departments.find((d) => d.id === assignDeptId);
  const filteredAssignSubDepts = subDepartments.filter((s) => s.department_id === assignDeptId);
  const selectedAssignSub = filteredAssignSubDepts.find((s) => s.id === assignSubDeptId);
  const assignIdPreview = buildEmployeeIdPreview(selectedAssignDept?.code, selectedAssignSub?.code);

  const openAssignDepartment = (member: any) => {
    setDeptAssignMember(member);
    setAssignDeptId(member.department_id || "");
    setAssignSubDeptId(member.sub_department_id || "");
  };

  const getCustomRoleName = (customRoleId: string | null) => {
    if (!customRoleId) return null;
    const role = customRoles.find(r => r.id === customRoleId);
    return role?.name || null;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-foreground">Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">{team.length} members</p>
        </div>
      </div>

      <Tabs defaultValue={canManage || canInvite || profile?.role === "owner" ? "members" : "roles"} className="w-full">
        <TabsList>
          {(canManage || canInvite || profile?.role === "owner") && <TabsTrigger value="members">Members</TabsTrigger>}
          {(profile?.role === "owner" || can("roles", "view")) && <TabsTrigger value="roles">Roles & Permissions</TabsTrigger>}
        </TabsList>

        <TabsContent value="members" className="space-y-4 mt-4">
          {(canInvite || profile?.role === "owner") && (
            <div className="flex justify-end">
              <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" className="gap-2"><Plus className="h-4 w-4" /> Create User</Button>
                </DialogTrigger>
              <DialogContent className="border-border bg-card sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="font-display text-xl font-bold text-foreground">Create Team Member</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 pt-2">
                  <div className="space-y-1.5">
                    <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Name <span className="text-destructive">*</span></label>
                    <Input value={formData.name} onChange={(e) => updateField("name", e.target.value)} placeholder="Full name" className="border-border bg-muted/30" />
                    {formErrors.name && <p className="text-xs text-destructive">{formErrors.name}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Email <span className="text-destructive">*</span></label>
                    <Input type="email" value={formData.email} onChange={(e) => updateField("email", e.target.value)} placeholder="user@company.com" className="border-border bg-muted/30" />
                    {formErrors.email && <p className="text-xs text-destructive">{formErrors.email}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">WhatsApp Number</label>
                    <Input value={formData.whatsappNumber} onChange={(e) => updateField("whatsappNumber", e.target.value)} placeholder="+919876543210 (for team alerts)" className="border-border bg-muted/30 font-mono text-xs" />
                    {formErrors.whatsappNumber && <p className="text-xs text-destructive">{formErrors.whatsappNumber}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Password <span className="text-destructive">*</span></label>
                    <Input type="password" value={formData.password} onChange={(e) => updateField("password", e.target.value)} placeholder="Min 8 characters" className="border-border bg-muted/30" />
                    {formErrors.password && <p className="text-xs text-destructive">{formErrors.password}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">System Role <span className="text-destructive">*</span></label>
                    <Select value={formData.role} onValueChange={(v) => updateField("role", v)}>
                      <SelectTrigger className="border-border bg-muted/30"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="task_manager">Task Manager</SelectItem>
                        <SelectItem value="team">Team</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {departments.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Department (A–J)</label>
                        <Select value={formData.departmentId} onValueChange={(v) => updateField("departmentId", v)}>
                          <SelectTrigger className="border-border bg-muted/30"><SelectValue placeholder="Select dept" /></SelectTrigger>
                          <SelectContent>
                            {departments.map((d) => (
                              <SelectItem key={d.id} value={d.id}>{d.code} · {d.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                          Sub-Department (01–10) {formData.departmentId && <span className="text-destructive">*</span>}
                        </label>
                        <Select
                          value={formData.subDepartmentId}
                          onValueChange={(v) => updateField("subDepartmentId", v)}
                          disabled={!formData.departmentId || filteredCreateSubDepts.length === 0}
                        >
                          <SelectTrigger className="border-border bg-muted/30">
                            <SelectValue placeholder={!formData.departmentId ? "Select dept first" : "Select sub-dept"} />
                          </SelectTrigger>
                          <SelectContent>
                            {filteredCreateSubDepts.map((s) => (
                              <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {formErrors.subDepartmentId && <p className="text-xs text-destructive">{formErrors.subDepartmentId}</p>}
                      </div>
                    </div>
                  )}
                  {createIdPreview && (
                    <div className="flex items-center justify-between rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">Generated Employee ID Preview</span>
                      <span className="font-mono font-semibold text-primary">{createIdPreview}</span>
                    </div>
                  )}
                  {customRoles.filter((r) => r.name !== "Owner").length > 0 && (
                    <div className="space-y-1.5">
                      <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Permission Role</label>
                      <Select value={formData.customRoleId} onValueChange={(v) => updateField("customRoleId", v)}>
                        <SelectTrigger className="border-border bg-muted/30"><SelectValue placeholder="Select permission role" /></SelectTrigger>
                        <SelectContent>
                          {customRoles.filter((r) => r.name !== "Owner").map((r) => (
                            <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[10px] text-muted-foreground">Assigns granular permissions via a custom role</p>
                    </div>
                  )}
                  <Button className="w-full gap-2" onClick={() => createMember.mutate()} disabled={createMember.isPending}>
                    {createMember.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    Create User
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface">
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Employee ID</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Name</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">WhatsApp</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Department</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">System Role</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Permission Role</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Data View</th>
                  <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Status</th>
                  <th className="px-4 py-3 text-right font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i} className="border-b border-border/50">
                      {Array.from({ length: 9 }).map((_, j) => (
                        <td key={j} className="px-4 py-3"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></td>
                      ))}
                    </tr>
                  ))
                ) : (
                  team.map((member) => {
                    const isOwner = member.role === "owner";
                    const isSelf = member.id === profile?.id;
                    const customRoleName = getCustomRoleName(member.custom_role_id);
                    const memberDept = departments.find((d) => d.id === member.department_id);
                    const memberSubDept = subDepartments.find((s) => s.id === member.sub_department_id);

                    return (
                      <tr key={member.id} className="border-b border-border/50 transition-colors hover:bg-primary/[0.03]">
                        <td className="px-4 py-3 whitespace-nowrap">
                          {member.employee_id ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
                              {member.employee_id}
                            </span>
                          ) : canManageDepartments ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 px-2 text-[11px]"
                              onClick={() => openAssignDepartment(member)}
                            >
                              <IdCard className="h-3 w-3" /> Assign ID
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground">{member.name}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {member.whatsapp_number ? (
                            <button
                              type="button"
                              disabled={!canManageDepartments}
                              onClick={() => {
                                setWaEditMember(member);
                                setWaNumberInput(member.whatsapp_number || "");
                                setWaOptInInput(member.whatsapp_opt_in ?? true);
                              }}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]",
                                member.whatsapp_opt_in !== false
                                  ? "border-green-500/25 bg-green-500/10 text-green-600 dark:text-green-400"
                                  : "border-border bg-muted/40 text-muted-foreground line-through"
                              )}
                              title="Click to edit WhatsApp alerts"
                            >
                              <MessageSquare className="h-3 w-3" />
                              {member.whatsapp_number}
                            </button>
                          ) : canManageDepartments ? (
                            <button
                              type="button"
                              onClick={() => {
                                setWaEditMember(member);
                                setWaNumberInput("");
                                setWaOptInInput(true);
                              }}
                              className="text-xs text-muted-foreground hover:text-primary hover:underline"
                            >
                              + Add WhatsApp
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {memberDept ? (
                            <div className="flex items-center gap-1.5 text-xs">
                              <span className="font-medium text-foreground">
                                {memberDept.code}·{memberDept.name}
                              </span>
                              {memberSubDept && (
                                <span className="text-muted-foreground">
                                  / {memberSubDept.code}·{memberSubDept.name}
                                </span>
                              )}
                              {canManageDepartments && (
                                <button
                                  type="button"
                                  onClick={() => openAssignDepartment(member)}
                                  className="ml-1 text-muted-foreground hover:text-foreground"
                                  title="Change department (Employee ID stays immutable)"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          ) : canManageDepartments ? (
                            <button
                              type="button"
                              onClick={() => openAssignDepartment(member)}
                              className="text-xs text-primary hover:underline"
                            >
                              Assign Dept
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Unassigned</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {roleEditId === member.id ? (
                            <Select
                              value={roleEditValue}
                              onValueChange={(v) => {
                                setRoleEditValue(v);
                                updateRole.mutate({ userId: member.id, newRole: v, memberName: member.name, oldRole: member.role });
                              }}
                            >
                              <SelectTrigger className="h-8 w-28 border-border bg-muted/30 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="admin">Admin</SelectItem>
                                <SelectItem value="task_manager">Task Manager</SelectItem>
                                <SelectItem value="team">Team</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className={`inline-block rounded-full px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider ${roleBadge[member.role] || ""}`}>
                              {member.role}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isOwner ? (
                            <span className="text-xs text-muted-foreground">—</span>
                          ) : !isSelf && (canManage || profile?.role === "owner") ? (
                            <Select
                              value={member.custom_role_id || "none"}
                              onValueChange={(v) => updateCustomRole.mutate({ userId: member.id, customRoleId: v === "none" ? null : v })}
                            >
                              <SelectTrigger className="h-8 w-36 border-border bg-muted/30 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">No custom role</SelectItem>
                                {customRoles.filter(r => r.name !== "Owner").map(r => (
                                  <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className="text-xs text-muted-foreground">{customRoleName || "—"}</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isOwner || member.role === "admin" ? (
                            <span className="text-xs text-muted-foreground">All data</span>
                          ) : canManage || profile?.role === "owner" ? (
                            <Select
                              value={member.can_view_unassigned ? "own_or_unassigned" : "own_only"}
                              onValueChange={(value) =>
                                updateAssignmentView.mutate({
                                  userId: member.id,
                                  canViewUnassigned: value === "own_or_unassigned",
                                })
                              }
                            >
                              <SelectTrigger className="h-8 w-44 border-border bg-muted/30 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="own_only">Assigned only</SelectItem>
                                <SelectItem value="own_or_unassigned">Assigned + Unassigned</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {member.can_view_unassigned ? "Assigned + Unassigned" : "Assigned only"}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-full px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider ${statusBadge[member.status] || ""}`}>
                            {member.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {(canManage || profile?.role === "owner") && !isOwner && !isSelf && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-8 w-8"><MoreHorizontal className="h-4 w-4" /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => { setRoleEditId(member.id); setRoleEditValue(member.role); }}>
                                  Change System Role
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => toggleStatus.mutate({ userId: member.id, currentStatus: member.status, memberName: member.name })}>
                                  {member.status === "active" ? <><UserX className="mr-2 h-4 w-4" /> Deactivate</> : <><UserCheck className="mr-2 h-4 w-4" /> Reactivate</>}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DeleteMemberDialog
                                  member={{ id: member.id, name: member.name }}
                                  team={team as any}
                                  onConfirm={(reassignTo) => deleteMember.mutate({ userId: member.id, memberName: member.name, reassignTo })}
                                  isPending={deleteMember.isPending}
                                />
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>

        {(profile?.role === "owner" || canViewRoles) && (
          <TabsContent value="roles" className="mt-4 space-y-8">
            <DepartmentsSection
              departments={departments}
              subDepartments={subDepartments}
              team={team}
              canManageDepartments={canManageDepartments}
            />
            <RolesSection customRoles={customRoles} canEditRoles={canEditRoles} />
          </TabsContent>
        )}
      </Tabs>

      {/* Assign / Change Member Department & Sub-Department Dialog */}
      <Dialog
        open={Boolean(deptAssignMember)}
        onOpenChange={(open) => {
          if (!open) {
            setDeptAssignMember(null);
            setAssignDeptId("");
            setAssignSubDeptId("");
          }
        }}
      >
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold text-foreground">
              {deptAssignMember?.employee_id
                ? `Change Department · ${deptAssignMember.name}`
                : `Assign Department & Generate ID · ${deptAssignMember?.name}`}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            {deptAssignMember?.employee_id ? (
              <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                Existing Employee ID{" "}
                <span className="font-mono font-semibold text-primary">{deptAssignMember.employee_id}</span>{" "}
                is immutable and will stay unchanged after transfer.
              </div>
            ) : assignIdPreview ? (
              <div className="flex items-center justify-between rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                <span className="text-muted-foreground">New Employee ID Preview</span>
                <span className="font-mono font-semibold text-primary">{assignIdPreview}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Department (A–J) <span className="text-destructive">*</span>
              </label>
              <Select
                value={assignDeptId}
                onValueChange={(v) => {
                  setAssignDeptId(v);
                  setAssignSubDeptId("");
                }}
              >
                <SelectTrigger className="border-border bg-muted/30">
                  <SelectValue placeholder={departments.length ? "Select department" : "Create a department first"} />
                </SelectTrigger>
                <SelectContent>
                  {departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.code} · {d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Sub-Department (01–10) <span className="text-destructive">*</span>
              </label>
              <Select
                value={assignSubDeptId}
                onValueChange={setAssignSubDeptId}
                disabled={!assignDeptId || filteredAssignSubDepts.length === 0}
              >
                <SelectTrigger className="border-border bg-muted/30">
                  <SelectValue
                    placeholder={
                      !assignDeptId
                        ? "Select department first"
                        : filteredAssignSubDepts.length === 0
                          ? "Add a sub-department under Roles & Permissions"
                          : "Select sub-department"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {filteredAssignSubDepts.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.code} · {s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeptAssignMember(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => assignDepartmentMut.mutate()}
              disabled={assignDepartmentMut.isPending || !assignDeptId || !assignSubDeptId}
              className="gap-2"
            >
              {assignDepartmentMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {deptAssignMember?.employee_id ? "Update Department" : "Assign & Generate ID"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Employee WhatsApp Dialog */}
      <Dialog open={Boolean(waEditMember)} onOpenChange={(open) => !open && setWaEditMember(null)}>
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold text-foreground">
              WhatsApp Alerts · {waEditMember?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                WhatsApp Number
              </label>
              <Input
                value={waNumberInput}
                onChange={(e) => setWaNumberInput(e.target.value)}
                placeholder="+919876543210 or 10-digit mobile"
                className="border-border bg-muted/30 font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Leave empty to disable WhatsApp notifications for this user.
              </p>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-foreground">Receive WhatsApp Alerts</p>
                <p className="text-[11px] text-muted-foreground">Lead assignments, due tasks, overdue &amp; documents</p>
              </div>
              <Switch checked={waOptInInput} onCheckedChange={setWaOptInInput} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWaEditMember(null)}>
              Cancel
            </Button>
            <Button onClick={() => saveMemberWhatsApp.mutate()} disabled={saveMemberWhatsApp.isPending} className="gap-2">
              {saveMemberWhatsApp.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/* ─── Roles & Permissions Section (Notion-style) ─── */

function RolesSection({ customRoles, canEditRoles }: { customRoles: CustomRole[]; canEditRoles: boolean }) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const roles = customRoles;

  const [createOpen, setCreateOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<CustomRole | null>(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formPermissions, setFormPermissions] = useState<RolePermissions>(DEFAULT_PERMISSIONS);
  const [showPresets, setShowPresets] = useState(false);

  const resetForm = () => { setFormName(""); setFormDescription(""); setFormPermissions(DEFAULT_PERMISSIONS); setShowPresets(false); };

  const createRole = useMutation({
    mutationFn: async () => {
      if (!formName.trim()) throw new Error("Role name is required");
      const { error } = await supabase.from("custom_roles").insert({
        name: formName.trim(),
        description: formDescription.trim() || null,
        permissions: formPermissions as any,
        created_by: profile?.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["custom-roles"] });
      queryClient.invalidateQueries({ queryKey: ["profiles-role-count"] });
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Role created" });
      setCreateOpen(false);
      resetForm();
    },
    onError: (err: Error) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const updateRoleMut = useMutation({
    mutationFn: async (role: CustomRole) => {
      const { error } = await supabase.from("custom_roles").update({ name: formName.trim(), description: formDescription.trim() || null, permissions: formPermissions as any }).eq("id", role.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["custom-roles"] });
      queryClient.invalidateQueries({ queryKey: ["profiles-role-count"] });
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Role updated" });
      setEditingRole(null);
      resetForm();
    },
    onError: (err: Error) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const deleteRole = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("custom_roles").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["custom-roles"] });
      queryClient.invalidateQueries({ queryKey: ["profiles-role-count"] });
      queryClient.invalidateQueries({ queryKey: ["team"] });
      toast({ title: "Role deleted" });
    },
    onError: (err: Error) => toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const duplicateRole = (role: CustomRole) => {
    setFormName(`${role.name} (Copy)`);
    setFormDescription(role.description || "");
    setFormPermissions(role.permissions);
    setCreateOpen(true);
  };

  const startEdit = (role: CustomRole) => {
    setFormName(role.name);
    setFormDescription(role.description || "");
    setFormPermissions(role.permissions);
    setEditingRole(role);
  };

  const { data: profilesByRole = {} } = useQuery({
    queryKey: ["profiles-role-count"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("custom_role_id");
      const counts: Record<string, number> = {};
      (data || []).forEach((p: any) => {
        if (p.custom_role_id) counts[p.custom_role_id] = (counts[p.custom_role_id] || 0) + 1;
      });
      return counts;
    },
  });

  const getAccessBadges = (perms: RolePermissions) => {
    const badges: { key: string; icon: string; label: string; level: AccessLevel }[] = [];
    RESOURCE_GROUPS.flatMap(g => g.resources).forEach(res => {
      const level = (perms as any)[res.key]?.access || "none";
      if (level !== "none") badges.push({ key: res.key, icon: res.icon, label: res.label, level });
    });
    return badges;
  };

  const roleFormContent = (onSubmit: () => void, isPending: boolean, submitLabel: string, isSystem?: boolean) => (
    <div className="space-y-5 pt-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Role Name <span className="text-destructive">*</span></label>
          <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. Account Manager" className="border-border bg-muted/30" disabled={isSystem} />
        </div>
        <div className="space-y-1.5">
          <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">Description</label>
          <Input value={formDescription} onChange={(e) => setFormDescription(e.target.value)} placeholder="Brief description" className="border-border bg-muted/30" />
        </div>
      </div>
      {!isSystem && (
        <div>
          <button type="button" onClick={() => setShowPresets(!showPresets)} className="flex items-center gap-1.5 text-xs text-primary hover:underline">
            <Sparkles className="h-3.5 w-3.5" />
            {showPresets ? "Hide presets" : "Start from a preset"}
          </button>
          {showPresets && (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Object.entries(ROLE_PRESETS).map(([key, preset]) => (
                <button key={key} type="button" onClick={() => { setFormName(preset.label); setFormDescription(preset.description); setFormPermissions(preset.permissions); setShowPresets(false); }}
                  className="group/preset rounded-lg border border-border p-3 text-left hover:border-primary/50 hover:bg-primary/5 transition-all">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: preset.color }} />
                    <p className="text-xs font-semibold text-foreground">{preset.label}</p>
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground leading-tight">{preset.description}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="rounded-lg border border-border p-3">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">Access Control Matrix</h4>
          {!isSystem && (
            <div className="flex gap-2">
              <button type="button" className="text-[10px] font-medium text-emerald-600 hover:underline" onClick={() => {
                const full: any = {};
                RESOURCE_GROUPS.flatMap(g => g.resources).forEach(r => { full[r.key] = { access: "full", create: true, read: true, update: true, delete: true }; });
                setFormPermissions(full as RolePermissions);
              }}>Grant All</button>
              <span className="text-muted-foreground">·</span>
              <button type="button" className="text-[10px] font-medium text-red-500 hover:underline" onClick={() => setFormPermissions(DEFAULT_PERMISSIONS)}>Revoke All</button>
            </div>
          )}
        </div>
        <PermissionMatrix permissions={formPermissions} onChange={setFormPermissions} disabled={isSystem} />
      </div>
      <Button className="w-full gap-2" onClick={onSubmit} disabled={isPending}>
        {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        {submitLabel}
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-foreground flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Roles & Permissions
          </h2>
          <p className="text-sm text-muted-foreground">Create custom roles with Notion-style access levels: None → View → Edit → Full</p>
        </div>
        {canEditRoles && (
          <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) resetForm(); }}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-2"><Plus className="h-4 w-4" /> New Role</Button>
            </DialogTrigger>
            <DialogContent className="border-border bg-card sm:max-w-2xl max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="font-display text-xl font-bold text-foreground">Create Custom Role</DialogTitle>
              </DialogHeader>
              {roleFormContent(() => createRole.mutate(), createRole.isPending, "Create Role")}
            </DialogContent>
          </Dialog>
        )}
      </div>

      {/* Access Level Legend */}
      <div className="flex flex-wrap gap-3 text-xs">
        {ACCESS_LEVELS.map(level => (
          <div key={level.value} className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium", ACCESS_LEVEL_COLORS[level.value])}>
            {ACCESS_LEVEL_ICONS[level.value]}
            <span>{level.label}</span>
            <span className="text-[10px] opacity-70">— {level.description}</span>
          </div>
        ))}
      </div>

      {/* Edit dialog */}
      {editingRole && (
        <Dialog open={!!editingRole} onOpenChange={(open) => { if (!open) { setEditingRole(null); resetForm(); } }}>
          <DialogContent className="border-border bg-card sm:max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="font-display text-xl font-bold text-foreground">
                Edit: {editingRole.name} {editingRole.is_system && <Badge variant="secondary" className="ml-2 text-xs">System</Badge>}
              </DialogTitle>
            </DialogHeader>
            {roleFormContent(() => updateRoleMut.mutate(editingRole), updateRoleMut.isPending, "Save Changes", editingRole.is_system)}
          </DialogContent>
        </Dialog>
      )}

      {/* Roles grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {roles.map((role) => {
          const memberCount = profilesByRole[role.id] || 0;
          const badges = getAccessBadges(role.permissions);
          return (
            <div key={role.id} className="group rounded-xl border border-border bg-card p-4 transition-all hover:border-primary/40 hover:shadow-md">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                    <Shield className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-foreground">{role.name}</h3>
                      {role.is_system && <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">System</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-1">{role.description || "No description"}</p>
                  </div>
                </div>
                {canEditRoles && (
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(role)}><Pencil className="h-3 w-3" /></Button></TooltipTrigger><TooltipContent>Edit</TooltipContent></Tooltip>
                    <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => duplicateRole(role)}><Copy className="h-3 w-3" /></Button></TooltipTrigger><TooltipContent>Duplicate</TooltipContent></Tooltip>
                    {!role.is_system && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"><Trash2 className="h-3 w-3" /></Button></AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete "{role.name}"?</AlertDialogTitle>
                            <AlertDialogDescription>{memberCount > 0 ? `${memberCount} member(s) will lose custom permissions.` : "This cannot be undone."}</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleteRole.mutate(role.id)}>Delete</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                )}
              </div>
              <div className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="h-3 w-3" />
                {memberCount} member{memberCount !== 1 ? "s" : ""}
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {badges.slice(0, 6).map(b => (
                  <span key={b.key} className={cn("flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", ACCESS_LEVEL_COLORS[b.level])}>
                    {b.icon} {b.label} <span className="opacity-70">{b.level}</span>
                  </span>
                ))}
                {badges.length > 6 && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">+{badges.length - 6} more</span>}
                {badges.length === 0 && <span className="text-[10px] text-muted-foreground italic">No permissions set</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default TeamPage;
