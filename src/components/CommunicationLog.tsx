import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import {
  Phone, Mail, MessageSquare, Calendar, StickyNote,
  Send, Loader2, ArrowDownLeft, ArrowUpRight, History, Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";

const typeConfig = {
  call: { icon: Phone, label: "Call", color: "bg-success/20 text-success" },
  email: { icon: Mail, label: "Email", color: "bg-primary/20 text-primary" },
  whatsapp: { icon: MessageSquare, label: "WhatsApp", color: "bg-accent/20 text-accent" },
  meeting: { icon: Calendar, label: "Meeting", color: "bg-warning/20 text-warning" },
  note: { icon: StickyNote, label: "Note", color: "bg-muted text-muted-foreground" },
} as const;

type CommType = keyof typeof typeConfig;

interface CommunicationLogProps {
  entityType: "lead" | "client";
  entityId: string;
  /** Optional lead ID to also carry forward pre-conversion lead communications on a client. */
  linkedLeadId?: string | null;
}

export const CommunicationLog = ({ entityType, entityId, linkedLeadId }: CommunicationLogProps) => {
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { can, isOwner, isAdmin } = usePermissions();
  const isOwnerOrAdmin = isOwner || isAdmin || can("communications", "delete");

  const [type, setType] = useState<CommType>("call");
  const [direction, setDirection] = useState<"inbound" | "outbound">("outbound");
  const [subject, setSubject] = useState("");
  const [content, setContent] = useState("");
  const [duration, setDuration] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const queryKey = ["communication-logs", entityType, entityId, linkedLeadId || null];

  const { data: logs = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      let query = supabase
        .from("communication_logs")
        .select("*, profiles!communication_logs_created_by_fkey(name)")
        .order("created_at", { ascending: false });

      if (entityType === "client" && linkedLeadId) {
        query = query.or(
          `and(entity_type.eq.client,entity_id.eq.${entityId}),and(entity_type.eq.lead,entity_id.eq.${linkedLeadId})`
        );
      } else {
        query = query.eq("entity_type", entityType).eq("entity_id", entityId);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
  });

  const addLog = useMutation({
    mutationFn: async () => {
      const trimmed = content.trim();
      if (!trimmed) return;
      const payload: Record<string, unknown> = {
        entity_type: entityType,
        entity_id: entityId,
        type,
        direction,
        subject: subject.trim() || null,
        content: trimmed,
        created_by: profile?.id,
      };

      if (type === "call" || type === "meeting") {
        const parsed = duration ? parseInt(duration, 10) : NaN;
        payload.duration_minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      }

      const { error } = await supabase.from("communication_logs").insert(payload as any);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      setContent("");
      setSubject("");
      setDuration("");
      toast({ title: "Communication logged" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to log", description: err.message, variant: "destructive" });
    },
  });

  const deleteLog = useMutation({
    mutationFn: async (logId: string) => {
      const { error } = await supabase.from("communication_logs").delete().eq("id", logId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: "Log deleted" });
    },
  });

  return (
    <div className="rounded-xl border border-border bg-card p-3.5">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
          Communication Log
        </h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 rounded-lg px-2.5 text-[11px] whitespace-nowrap"
          onClick={() => setHistoryOpen(true)}
        >
          <History className="h-3.5 w-3.5 text-primary" />
          Log History{logs.length > 0 ? ` (${logs.length})` : ""}
        </Button>
      </div>

      {/* Compact Add Form — matching clean underline tab mockup */}
      <div className="space-y-2.5">
        {/* Underline type tabs */}
        <div className="flex flex-wrap gap-4 border-b border-border/80">
          {(Object.entries(typeConfig) as [CommType, typeof typeConfig[CommType]][]).map(([key, conf]) => {
            const isActive = type === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setType(key)}
                className={`relative pb-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? "text-foreground after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[#2563EB]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {conf.label}
              </button>
            );
          })}
        </div>

        {/* Direction + Duration + Subject side by side */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className={type === "call" || type === "meeting" ? "sm:col-span-3" : "sm:col-span-4"}>
            <p className="mb-1 text-[10px] font-medium text-muted-foreground">Direction</p>
            <Select value={direction} onValueChange={(v) => setDirection(v as "inbound" | "outbound")}>
              <SelectTrigger className="h-8 border-border bg-muted/25 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="outbound">
                  <span className="flex items-center gap-1.5"><ArrowUpRight className="h-3 w-3" /> Outbound</span>
                </SelectItem>
                <SelectItem value="inbound">
                  <span className="flex items-center gap-1.5"><ArrowDownLeft className="h-3 w-3" /> Inbound</span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          {(type === "call" || type === "meeting") && (
            <div className="sm:col-span-2">
              <p className="mb-1 text-[10px] font-medium text-muted-foreground">Duration</p>
              <Input
                type="number"
                min={0}
                step={1}
                placeholder="min"
                value={duration}
                onKeyDown={(e) => {
                  if (e.key === "-" || e.key === "e" || e.key === "E" || e.key === "+") {
                    e.preventDefault();
                  }
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") {
                    setDuration("");
                    return;
                  }
                  const num = parseInt(raw, 10);
                  setDuration(Number.isNaN(num) ? "" : String(Math.max(0, num)));
                }}
                className="h-8 border-border bg-muted/25 text-xs [color-scheme:dark] [.light_&]:[color-scheme:light]"
              />
            </div>
          )}
          <div className={type === "call" || type === "meeting" ? "sm:col-span-7" : "sm:col-span-8"}>
            <p className="mb-1 text-[10px] font-medium text-muted-foreground">Subject</p>
            <Input
              placeholder={`e.g. Discovery ${typeConfig[type].label.toLowerCase()} with GM`}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="h-8 border-border bg-muted/25 text-xs"
            />
          </div>
        </div>

        {/* Content */}
        <Textarea
          placeholder={`Enter ${typeConfig[type].label.toLowerCase()} summary, key objections, and next steps...`}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="min-h-[60px] border-border bg-muted/25 text-xs"
          maxLength={2000}
        />
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] text-muted-foreground">{content.length}/2000</span>
          <Button
            size="sm"
            onClick={() => addLog.mutate()}
            disabled={!content.trim() || addLog.isPending}
            className="h-8 gap-1.5 bg-[#2563EB] text-xs text-white hover:bg-[#1D4ED8]"
          >
            {addLog.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Log {typeConfig[type].label}
          </Button>
        </div>
      </div>

      {/* Log History Slide-Over Drawer */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2 font-display text-base">
              <History className="h-4 w-4 text-primary" />
              Communication Log History ({logs.length})
            </SheetTitle>
            <SheetDescription className="text-xs">
              Complete timeline of logged calls, emails, WhatsApp messages, meetings, and notes.
            </SheetDescription>
          </SheetHeader>

          {isLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : logs.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No communications logged yet.
            </p>
          ) : (
            <div className="space-y-0">
              {logs.map((log: any, idx: number) => {
                const conf = typeConfig[log.type as CommType] || typeConfig.note;
                const Icon = conf.icon;
                const authorName = log.profiles?.name || "System";
                const isLast = idx === logs.length - 1;
                return (
                  <div key={log.id} className="group relative flex gap-3 pb-4">
                    {!isLast && (
                      <div className="absolute left-[15px] top-8 h-[calc(100%-16px)] w-px bg-border" />
                    )}
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border ${conf.color}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex flex-wrap items-baseline gap-1.5">
                        <span className="text-sm font-medium text-foreground">{authorName}</span>
                        <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider ${conf.color}`}>
                          {conf.label}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                          {log.direction === "inbound" ? "↙ IN" : "↗ OUT"}
                        </span>
                        {entityType === "client" && log.entity_type === "lead" && (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] text-primary">
                            From Lead
                          </span>
                        )}
                        {log.duration_minutes && (
                          <span className="font-mono text-[9px] text-muted-foreground">{log.duration_minutes}m</span>
                        )}
                        <span className="ml-auto text-[11px] text-muted-foreground">
                          {log.created_at
                            ? new Date(log.created_at).toLocaleString("en-IN", {
                                day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                              })
                            : ""}
                        </span>
                        {isOwnerOrAdmin && (
                          <button
                            type="button"
                            onClick={() => deleteLog.mutate(log.id)}
                            className="opacity-0 transition-opacity group-hover:opacity-100"
                            title="Delete log"
                          >
                            <Trash2 className="h-3 w-3 text-muted-foreground hover:text-destructive" />
                          </button>
                        )}
                      </div>
                      {log.subject && (
                        <p className="mt-0.5 text-xs font-medium text-foreground/75">{log.subject}</p>
                      )}
                      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/85">{log.content}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
};
