import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { getAssignmentVisibilityMode } from "@/lib/assignment-visibility";
import { useDebounce } from "@/hooks/use-debounce";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { exportRejectedLeadsCsv } from "@/lib/csv-utils";
import {
  PRIORITY_TIER_MAP,
  PRIORITY_TIER_OPTIONS,
  REJECTION_CRITERIA_MAP,
  REJECTION_CRITERIA_OPTIONS,
  type PriorityTier,
  type RejectionCriterionKey,
} from "@/lib/lead-config";
import { cn } from "@/lib/utils";
import { UserX, Search, ExternalLink, Download, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const RejectedLeadsPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { can, isOwner } = usePermissions();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 350);
  const [reasonFilter, setReasonFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const visibilityMode = getAssignmentVisibilityMode(profile);
  const canDeleteRejected = isOwner || can("rejectedLeads", "delete");

  const { data: rejectedLeads = [], isLoading } = useQuery({
    queryKey: ["rejected-leads", reasonFilter, priorityFilter, debouncedSearch],
    queryFn: async () => {
      let query = supabase
        .from("leads")
        .select("*, profiles!leads_assigned_to_fkey(id, name), rejectedBy:profiles!leads_rejected_by_fkey(id, name)")
        .eq("is_deleted", false)
        .eq("status", "rejected")
        .order("rejected_at", { ascending: false, nullsFirst: false });

      if (visibilityMode === "own_only" && profile?.id) {
        query = query.eq("assigned_to", profile.id);
      } else if (visibilityMode === "own_or_unassigned" && profile?.id) {
        query = query.or(`assigned_to.eq.${profile.id},assigned_to.is.null`);
      }

      if (priorityFilter !== "all") {
        if (priorityFilter === "unset") query = query.is("priority_tier", null);
        else query = query.eq("priority_tier", priorityFilter);
      }

      if (reasonFilter !== "all") {
        query = query.contains("rejection_reasons", [reasonFilter]);
      }

      if (debouncedSearch) {
        query = query.or(
          `name.ilike.%${debouncedSearch}%,email.ilike.%${debouncedSearch}%,phone.ilike.%${debouncedSearch}%,company_name.ilike.%${debouncedSearch}%`
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
  });

  const bulkClearRejected = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("leads").update({ is_deleted: true }).in("id", ids);
      if (error) throw error;
      for (const id of ids) {
        logActivity({ entity: "lead", entityId: id, action: "rejected_archived_for_marketing" });
      }
      return ids.length;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ["rejected-leads"] });
      queryClient.invalidateQueries({ queryKey: ["leads-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["reports-leads"] });
      setSelected(new Set());
      toast({ title: `${count} rejected lead(s) cleared after marketing export` });
    },
    onError: (err: Error) => {
      toast({ title: "Clear failed", description: err.message, variant: "destructive" });
    },
  });

  const allSelected = rejectedLeads.length > 0 && rejectedLeads.every((l) => selected.has(l.id));
  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(rejectedLeads.map((l) => l.id)));
    }
  };
  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExport = () => {
    const targets = selected.size > 0 ? rejectedLeads.filter((l) => selected.has(l.id)) : rejectedLeads;
    if (targets.length === 0) {
      toast({ title: "No leads to export" });
      return;
    }
    exportRejectedLeadsCsv(targets);
    toast({ title: `Exported ${targets.length} rejected lead(s) for marketing` });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            <UserX className="h-6 w-6 text-orange-400" /> Rejected Leads
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {rejectedLeads.length} rejected lead{rejectedLeads.length !== 1 ? "s" : ""} — one-way exit for marketing export and fresh CSV re-import
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="gap-2 self-start"
          disabled={rejectedLeads.length === 0}
          onClick={handleExport}
        >
          <Download className="h-4 w-4" />
          {selected.size > 0 ? `Export Selected (${selected.size})` : "Export All CSV"}
        </Button>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-orange-500/30 bg-orange-500/5 px-4 py-2.5">
          <span className="text-sm font-medium text-foreground">
            {selected.size} lead{selected.size !== 1 ? "s" : ""} selected
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-2" onClick={handleExport}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            {canDeleteRejected && (
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-destructive/30 text-destructive hover:bg-destructive/10"
                disabled={bulkClearRejected.isPending}
                onClick={() => bulkClearRejected.mutate(Array.from(selected))}
              >
                <Trash2 className="h-4 w-4" /> Clear Selected
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search name, email, company..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-border bg-muted/30 pl-9 text-sm"
          />
        </div>
        <Select value={reasonFilter} onValueChange={setReasonFilter}>
          <SelectTrigger className="h-9 w-48 border-border bg-muted/30 text-sm">
            <SelectValue placeholder="All Rejection Reasons" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Rejection Reasons</SelectItem>
            {REJECTION_CRITERIA_OPTIONS.map((c) => (
              <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="h-9 w-40 border-border bg-muted/30 text-sm">
            <SelectValue placeholder="All Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priority</SelectItem>
            <SelectItem value="unset">Unset</SelectItem>
            {PRIORITY_TIER_OPTIONS.map((t) => (
              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-surface">
              <th className="w-10 px-3 py-3">
                <Checkbox checked={allSelected} onCheckedChange={toggleAll} aria-label="Select all rejected leads" />
              </th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Lead</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Contact</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Priority</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Rejection Reasons</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Notes</th>
              <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Rejected Info</th>
              <th className="px-4 py-3 text-right font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-border/50">
                  {Array.from({ length: 8 }).map((_, j) => (
                    <td key={j} className="px-4 py-3"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></td>
                  ))}
                </tr>
              ))
            ) : rejectedLeads.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                  No rejected leads found.
                </td>
              </tr>
            ) : (
              rejectedLeads.map((lead) => {
                const priorityConf =
                  lead.priority_tier && lead.priority_tier in PRIORITY_TIER_MAP
                    ? PRIORITY_TIER_MAP[lead.priority_tier as PriorityTier]
                    : null;
                const reasons = (lead.rejection_reasons || []) as RejectionCriterionKey[];
                const rejectedByName = (lead as any).rejectedBy?.name || "System";
                const isSelected = selected.has(lead.id);

                return (
                  <tr key={lead.id} className={cn("border-b border-border/50", isSelected ? "bg-orange-500/5" : "hover:bg-primary/[0.03]")}>
                    <td className="w-10 px-3 py-3">
                      <Checkbox checked={isSelected} onCheckedChange={() => toggleOne(lead.id)} aria-label={`Select ${lead.name}`} />
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="text-left font-medium text-foreground hover:text-primary"
                        onClick={() => navigate(`/leads/${lead.id}`)}
                      >
                        {lead.name}
                      </button>
                      {lead.company_name && (
                        <p className="text-xs text-muted-foreground">{lead.company_name}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <div>{lead.email}</div>
                      <div>{lead.phone}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold",
                          priorityConf?.color || "border-border bg-muted/40 text-muted-foreground"
                        )}
                      >
                        {lead.priority_tier || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {reasons.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          reasons.map((r) => (
                            <span
                              key={r}
                              className="rounded-full border border-orange-500/30 bg-orange-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-orange-400"
                            >
                              {REJECTION_CRITERIA_MAP[r]?.label || r}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-[220px] text-xs text-muted-foreground">
                      <span className="line-clamp-2">{lead.rejection_notes || "—"}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <div>{rejectedByName}</div>
                      <div>{lead.rejected_at ? new Date(lead.rejected_at).toLocaleDateString() : "—"}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1 px-2 text-xs"
                        onClick={() => navigate(`/leads/${lead.id}`)}
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default RejectedLeadsPage;
