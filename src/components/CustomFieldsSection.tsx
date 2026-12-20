import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Pencil, Check, X, Tags } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { getErrorMessage, isMissingRelationError } from "@/lib/supabase-errors";

interface CustomFieldsSectionProps {
  entityType: "lead" | "client";
  entityId: string;
}

interface FieldDefinition {
  id: string;
  label: string;
  field_key: string;
  field_type: string;
  options: any;
  is_required: boolean;
  is_visible: boolean;
  sort_order: number;
}

export function CustomFieldsSection({ entityType, entityId }: CustomFieldsSectionProps) {
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { can, isOwner, isAdmin } = usePermissions();
  const isOwnerOrAdmin = isOwner || isAdmin || can(entityType === "lead" ? "leads" : "clients", "update");

  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const { data: definitions = [], error: definitionsError } = useQuery({
    queryKey: ["custom-field-defs", entityType],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("custom_field_definitions")
        .select("*")
        .eq("entity_type", entityType)
        .eq("is_visible", true)
        .order("sort_order");
      if (error) {
        if (isMissingRelationError(error, "custom_field_definitions")) {
          return [];
        }
        throw error;
      }
      return (data || []) as FieldDefinition[];
    },
  });

  const { data: values = [] } = useQuery({
    queryKey: ["custom-field-values", entityType, entityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("custom_field_values")
        .select("*")
        .eq("entity_type", entityType)
        .eq("entity_id", entityId);
      if (error) {
        if (isMissingRelationError(error, "custom_field_values")) {
          return [];
        }
        throw error;
      }
      return data || [];
    },
    enabled: !!entityId,
  });

  const upsertValue = useMutation({
    mutationFn: async ({ defId, value }: { defId: string; value: string }) => {
      const existing = values.find((v) => v.field_definition_id === defId);
      if (existing) {
        const { error } = await supabase
          .from("custom_field_values")
          .update({ value: value as any, updated_at: new Date().toISOString() })
          .eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("custom_field_values").insert({
          entity_type: entityType,
          entity_id: entityId,
          field_definition_id: defId,
          value: value as any,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["custom-field-values", entityType, entityId] });
      toast({ title: "Field updated" });
    },
    onError: (error) => {
      const description = isMissingRelationError(error, "custom_field_values")
        ? "Custom fields backend abhi database me setup nahi hai. Pehle migration apply karni hogi."
        : getErrorMessage(error, "Unable to update custom field");
      toast({ title: "Update failed", description, variant: "destructive" });
    },
  });

  const customFieldsUnavailable = isMissingRelationError(definitionsError, "custom_field_definitions");

  if (customFieldsUnavailable) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <h2 className="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-destructive">
          <Tags className="h-3.5 w-3.5" /> Custom Fields
        </h2>
        <p className="text-sm text-destructive">
          Custom fields backend abhi database me setup nahi hai. Migration apply karne ke baad yahan fields dikhne lagenge.
        </p>
      </div>
    );
  }

  if (definitions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card/60 p-4">
        <h2 className="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
          <Tags className="h-3.5 w-3.5" /> Custom Fields
        </h2>
        <p className="text-sm text-muted-foreground">
          Abhi is {entityType} ke liye koi custom field configured nahi hai.
        </p>
      </div>
    );
  }

  const getFieldValue = (defId: string): string => {
    const v = values.find((val) => val.field_definition_id === defId);
    if (v?.value == null) return "";
    const raw = v.value;
    if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
      return (raw as any).value ?? (raw as any).label ?? JSON.stringify(raw);
    }
    return String(raw).replace(/^"|"$/g, "");
  };

  const startEdit = (defId: string) => {
    setEditingField(defId);
    setEditValue(getFieldValue(defId));
  };

  const saveEdit = (defId: string) => {
    upsertValue.mutate({ defId, value: editValue });
    setEditingField(null);
  };

  const cancelEdit = () => {
    setEditingField(null);
    setEditValue("");
  };

  return (
    <div className="rounded-xl border border-border bg-card p-3.5">
      <h2 className="mb-2.5 font-mono text-[10px] font-medium uppercase tracking-widest text-primary flex items-center gap-1.5">
        <Tags className="h-3.5 w-3.5" /> Custom Fields
      </h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {definitions.map((def) => {
          const currentValue = getFieldValue(def.id);
          const isEditing = editingField === def.id;
          const isSelect = def.field_type === "select" || def.field_type === "multi_select";
          const options: string[] = Array.isArray(def.options)
            ? def.options.map((opt: any) => (typeof opt === "object" && opt !== null ? (opt.value ?? opt.label ?? String(opt)) : String(opt)))
            : [];

          return (
            <div
              key={def.id}
              className="group flex flex-col justify-between rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 transition-colors hover:border-border hover:bg-muted/35"
            >
              <div className="flex items-center justify-between gap-1">
                <p className="truncate font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  {def.label}
                </p>
                {!isEditing && isOwnerOrAdmin && (
                  <button
                    onClick={() => startEdit(def.id)}
                    disabled={customFieldsUnavailable}
                    className="opacity-0 transition-opacity group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={`Edit ${def.label}`}
                  >
                    <Pencil className="h-3 w-3 text-muted-foreground hover:text-primary" />
                  </button>
                )}
              </div>
              {isEditing ? (
                <div className="mt-1 flex items-center gap-1">
                  {isSelect ? (
                    <Select value={editValue} onValueChange={(v) => setEditValue(v)}>
                      <SelectTrigger className="h-7 border-border bg-background text-xs">
                        <SelectValue placeholder="Select..." />
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((opt) => (
                          <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      type={def.field_type === "number" ? "number" : "text"}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="h-7 border-border bg-background text-xs"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEdit(def.id);
                        if (e.key === "Escape") cancelEdit();
                      }}
                    />
                  )}
                  <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-success" onClick={() => saveEdit(def.id)}>
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-destructive" onClick={cancelEdit}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <p className="mt-0.5 truncate text-xs font-medium text-foreground" title={currentValue || undefined}>
                  {currentValue || "—"}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
