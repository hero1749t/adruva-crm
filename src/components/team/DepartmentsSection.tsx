import { useState } from "react";
import { Building2, FolderTree, Pencil, Plus, Trash2, Loader2, Hash } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  MAX_DEPARTMENTS,
  MAX_SUB_DEPARTMENTS,
  buildEmployeeIdPreview,
  departmentIndexToCode,
  getFinancialYearStart,
  subDepartmentIndexToCode,
  type CrmDepartment,
  type CrmSubDepartment,
} from "@/lib/employee-id";

interface TeamMemberSummary {
  id: string;
  department_id?: string | null;
  sub_department_id?: string | null;
}

interface DepartmentsSectionProps {
  departments: CrmDepartment[];
  subDepartments: CrmSubDepartment[];
  team: TeamMemberSummary[];
  canManageDepartments: boolean;
}

function getNextDepartmentCode(departments: CrmDepartment[]): string | null {
  const used = new Set(departments.map((d) => d.sort_index));
  for (let i = 0; i < MAX_DEPARTMENTS; i++) {
    if (!used.has(i)) return departmentIndexToCode(i);
  }
  return null;
}

function getNextSubDepartmentCode(subs: CrmSubDepartment[]): string | null {
  const used = new Set(subs.map((s) => s.sort_index));
  for (let i = 1; i <= MAX_SUB_DEPARTMENTS; i++) {
    if (!used.has(i)) return subDepartmentIndexToCode(i);
  }
  return null;
}

export function DepartmentsSection({
  departments,
  subDepartments,
  team,
  canManageDepartments,
}: DepartmentsSectionProps) {
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [deptDialogOpen, setDeptDialogOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<CrmDepartment | null>(null);
  const [deptName, setDeptName] = useState("");
  const [deptDesc, setDeptDesc] = useState("");

  const [subParentDept, setSubParentDept] = useState<CrmDepartment | null>(null);
  const [editingSub, setEditingSub] = useState<CrmSubDepartment | null>(null);
  const [subName, setSubName] = useState("");
  const [subDesc, setSubDesc] = useState("");

  const nextDeptCode = getNextDepartmentCode(departments);
  const currentFy = getFinancialYearStart();

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["crm-departments"] });
    queryClient.invalidateQueries({ queryKey: ["crm-sub-departments"] });
    queryClient.invalidateQueries({ queryKey: ["team"] });
  };

  const saveDepartment = useMutation({
    mutationFn: async () => {
      const trimmed = deptName.trim();
      if (!trimmed) throw new Error("Department name is required");
      if (editingDept) {
        const { error } = await supabase
          .from("crm_departments")
          .update({ name: trimmed, description: deptDesc.trim() || null })
          .eq("id", editingDept.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("crm_departments").insert({
          name: trimmed,
          description: deptDesc.trim() || null,
          created_by: profile?.id ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      invalidateAll();
      toast({ title: editingDept ? "Department updated" : "Department created" });
      setDeptDialogOpen(false);
      setEditingDept(null);
      setDeptName("");
      setDeptDesc("");
    },
    onError: (err: Error) => {
      toast({ title: "Department error", description: err.message, variant: "destructive" });
    },
  });

  const deleteDepartment = useMutation({
    mutationFn: async (deptId: string) => {
      const { error } = await supabase.from("crm_departments").delete().eq("id", deptId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Department deleted" });
    },
    onError: (err: Error) => {
      toast({
        title: "Cannot delete department",
        description: err.message.includes("violates foreign key")
          ? "Remove its sub-departments and unassign members first."
          : err.message,
        variant: "destructive",
      });
    },
  });

  const saveSubDepartment = useMutation({
    mutationFn: async () => {
      const trimmed = subName.trim();
      if (!trimmed) throw new Error("Sub-department name is required");
      if (editingSub) {
        const { error } = await supabase
          .from("crm_sub_departments")
          .update({ name: trimmed, description: subDesc.trim() || null })
          .eq("id", editingSub.id);
        if (error) throw error;
      } else if (subParentDept) {
        const { error } = await supabase.from("crm_sub_departments").insert({
          department_id: subParentDept.id,
          name: trimmed,
          description: subDesc.trim() || null,
          created_by: profile?.id ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      invalidateAll();
      toast({ title: editingSub ? "Sub-department updated" : "Sub-department created" });
      setSubParentDept(null);
      setEditingSub(null);
      setSubName("");
      setSubDesc("");
    },
    onError: (err: Error) => {
      toast({ title: "Sub-department error", description: err.message, variant: "destructive" });
    },
  });

  const deleteSubDepartment = useMutation({
    mutationFn: async (subId: string) => {
      const { error } = await supabase.from("crm_sub_departments").delete().eq("id", subId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Sub-department deleted" });
    },
    onError: (err: Error) => {
      toast({
        title: "Cannot delete sub-department",
        description: err.message.includes("violates foreign key")
          ? "Members are currently linked to this sub-department."
          : err.message,
        variant: "destructive",
      });
    },
  });

  const openCreateDept = () => {
    setEditingDept(null);
    setDeptName("");
    setDeptDesc("");
    setDeptDialogOpen(true);
  };

  const openEditDept = (dept: CrmDepartment) => {
    setEditingDept(dept);
    setDeptName(dept.name);
    setDeptDesc(dept.description || "");
    setDeptDialogOpen(true);
  };

  const openCreateSub = (dept: CrmDepartment) => {
    setEditingSub(null);
    setSubParentDept(dept);
    setSubName("");
    setSubDesc("");
  };

  const openEditSub = (dept: CrmDepartment, sub: CrmSubDepartment) => {
    setSubParentDept(dept);
    setEditingSub(sub);
    setSubName(sub.name);
    setSubDesc(sub.description || "");
  };

  const activeParentSubs = subParentDept
    ? subDepartments.filter((s) => s.department_id === subParentDept.id)
    : [];
  const nextSubCode = getNextSubDepartmentCode(activeParentSubs);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-foreground flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            Departments &amp; Sub-Departments
            <Badge variant="outline" className="font-mono text-[10px]">
              {departments.length}/{MAX_DEPARTMENTS} (A–J)
            </Badge>
          </h2>
          <p className="text-sm text-muted-foreground">
            Admin-managed organization codes auto-assigned in creation order for continuous Employee IDs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
            <Hash className="h-3.5 w-3.5 text-primary" />
            <span>Format:</span>
            <span className="font-semibold text-foreground">{currentFy}A010001</span>
          </div>
          {canManageDepartments && (
            <Button
              size="sm"
              className="gap-2"
              onClick={openCreateDept}
              disabled={departments.length >= MAX_DEPARTMENTS}
            >
              <Plus className="h-4 w-4" />
              New Department
            </Button>
          )}
        </div>
      </div>

      {departments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 p-6 text-center">
          <Building2 className="mx-auto h-8 w-8 text-muted-foreground/60" />
          <p className="mt-2 text-sm font-medium text-foreground">No departments created yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {canManageDepartments
              ? `Create your first department to get auto-code "A" and start generating FY ${currentFy} Employee IDs.`
              : "Ask an Owner or Admin to configure departments."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {departments.map((dept) => {
            const subs = subDepartments.filter((s) => s.department_id === dept.id);
            const deptMembersCount = team.filter((m) => m.department_id === dept.id).length;
            const hasChildren = subs.length > 0 || deptMembersCount > 0;

            return (
              <div
                key={dept.id}
                className="group flex flex-col rounded-xl border border-border bg-card p-4 transition-all hover:border-primary/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 font-mono text-base font-bold text-primary">
                      {dept.code}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-foreground">{dept.name}</h3>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {subs.length}/{MAX_SUB_DEPARTMENTS} sub-depts · {deptMembersCount} member
                        {deptMembersCount === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>

                  {canManageDepartments && (
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => openEditDept(dept)}
                        title="Rename department"
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            disabled={hasChildren}
                            title={hasChildren ? "Remove sub-departments and unassign members first" : "Delete department"}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete Department "{dept.name}" ({dept.code})?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This department code ({dept.code}) will be freed for future departments.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              onClick={() => deleteDepartment.mutate(dept.id)}
                            >
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  )}
                </div>

                {dept.description && (
                  <p className="mt-2 text-xs text-muted-foreground line-clamp-2">{dept.description}</p>
                )}

                <div className="mt-3 flex-1 space-y-1.5 border-t border-border/60 pt-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      <FolderTree className="h-3 w-3" />
                      Sub-Departments
                    </span>
                    {canManageDepartments && (
                      <button
                        type="button"
                        onClick={() => openCreateSub(dept)}
                        disabled={subs.length >= MAX_SUB_DEPARTMENTS}
                        className="text-[11px] font-medium text-primary hover:underline disabled:opacity-40 disabled:no-underline"
                      >
                        + Add Sub-Dept
                      </button>
                    )}
                  </div>

                  {subs.length === 0 ? (
                    <p className="text-[11px] italic text-muted-foreground">No sub-departments yet (01–10)</p>
                  ) : (
                    <div className="space-y-1">
                      {subs.map((sub) => {
                        const subMembers = team.filter((m) => m.sub_department_id === sub.id).length;
                        const preview = buildEmployeeIdPreview(dept.code, sub.code);
                        return (
                          <div
                            key={sub.id}
                            className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                                {sub.code}
                              </span>
                              <span className="truncate font-medium text-foreground">{sub.name}</span>
                              {preview && (
                                <span className="hidden xl:inline font-mono text-[10px] text-muted-foreground">
                                  ({preview})
                                </span>
                              )}
                            </div>

                            {canManageDepartments && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6"
                                  onClick={() => openEditSub(dept, sub)}
                                  title="Rename sub-department"
                                >
                                  <Pencil className="h-2.5 w-2.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-destructive hover:text-destructive"
                                  disabled={subMembers > 0}
                                  onClick={() => deleteSubDepartment.mutate(sub.id)}
                                  title={subMembers > 0 ? "Members assigned to this sub-department" : "Delete sub-department"}
                                >
                                  <Trash2 className="h-2.5 w-2.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Department Dialog */}
      <Dialog
        open={deptDialogOpen}
        onOpenChange={(open) => {
          setDeptDialogOpen(open);
          if (!open) {
            setEditingDept(null);
            setDeptName("");
            setDeptDesc("");
          }
        }}
      >
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold text-foreground">
              {editingDept ? `Edit Department (${editingDept.code})` : "Create Department"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
              <span className="text-muted-foreground">Assigned Department Code</span>
              <span className="font-mono text-sm font-bold text-primary">
                {editingDept ? editingDept.code : nextDeptCode || "Full (10/10)"}
              </span>
            </div>
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Department Name <span className="text-destructive">*</span>
              </label>
              <Input
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="e.g. Sales, Marketing, Engineering"
                className="border-border bg-muted/30"
              />
            </div>
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Description
              </label>
              <Input
                value={deptDesc}
                onChange={(e) => setDeptDesc(e.target.value)}
                placeholder="Optional scope or team notes"
                className="border-border bg-muted/30"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeptDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => saveDepartment.mutate()}
              disabled={saveDepartment.isPending || (!editingDept && !nextDeptCode)}
              className="gap-2"
            >
              {saveDepartment.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingDept ? "Save Changes" : "Create Department"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Sub-Department Dialog */}
      <Dialog
        open={Boolean(subParentDept)}
        onOpenChange={(open) => {
          if (!open) {
            setSubParentDept(null);
            setEditingSub(null);
            setSubName("");
            setSubDesc("");
          }
        }}
      >
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold text-foreground">
              {editingSub
                ? `Edit Sub-Department (${subParentDept?.code}${editingSub.code})`
                : `Add Sub-Department to ${subParentDept?.name} (${subParentDept?.code})`}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
              <span className="text-muted-foreground">ID Prefix Preview</span>
              <span className="font-mono text-sm font-bold text-primary">
                {subParentDept
                  ? buildEmployeeIdPreview(
                      subParentDept.code,
                      editingSub ? editingSub.code : nextSubCode || undefined
                    ) || "Full (10/10)"
                  : "—"}
              </span>
            </div>
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Sub-Department Name <span className="text-destructive">*</span>
              </label>
              <Input
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="e.g. Outbound Calling, Paid Ads, Frontend"
                className="border-border bg-muted/30"
              />
            </div>
            <div className="space-y-1.5">
              <label className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Description
              </label>
              <Input
                value={subDesc}
                onChange={(e) => setSubDesc(e.target.value)}
                placeholder="Optional sub-team notes"
                className="border-border bg-muted/30"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubParentDept(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => saveSubDepartment.mutate()}
              disabled={saveSubDepartment.isPending || (!editingSub && !nextSubCode)}
              className="gap-2"
            >
              {saveSubDepartment.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingSub ? "Save Changes" : "Create Sub-Department"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
