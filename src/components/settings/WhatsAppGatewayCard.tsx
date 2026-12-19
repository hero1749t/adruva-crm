import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Loader2,
  LogOut,
  MessageSquare,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Wifi,
  WifiOff,
  AlertTriangle,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import {
  DEFAULT_WHATSAPP_STATUS,
  controlWhatsAppGateway,
  fetchWhatsAppStatus,
  sendWhatsAppTest,
  type WhatsAppStatusResponse,
} from "@/lib/whatsapp-notifications";

const OUTBOX_STATUS_BADGE: Record<string, string> = {
  sent: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  pending: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  processing: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  failed: "bg-destructive/15 text-destructive border-destructive/30",
  skipped: "bg-muted text-muted-foreground border-border",
};

export function WhatsAppGatewayCard() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isAdminOrOwner = profile?.role === "owner" || profile?.role === "admin";

  const [testPhone, setTestPhone] = useState(profile?.whatsapp_number || "");
  const [showOutbox, setShowOutbox] = useState(false);

  const { data = DEFAULT_WHATSAPP_STATUS, isFetching } = useQuery<WhatsAppStatusResponse>({
    queryKey: ["whatsapp-gateway-status"],
    enabled: isAdminOrOwner,
    queryFn: fetchWhatsAppStatus,
    initialData: DEFAULT_WHATSAPP_STATUS,
    refetchInterval: (query) => {
      const st = query.state.data?.state?.status;
      const pendingCtrl = query.state.data?.state?.logout_requested || query.state.data?.state?.reconnect_requested;
      if (st === "qr_ready" || st === "connecting" || pendingCtrl) return 3500;
      return 15000;
    },
  });

  const refreshStatus = () => {
    queryClient.invalidateQueries({ queryKey: ["whatsapp-gateway-status"] });
  };

  const testMut = useMutation({
    mutationFn: () => sendWhatsAppTest({ phone: testPhone.trim() || undefined }),
    onSuccess: (res) => {
      toast({
        title: "Test WhatsApp queued",
        description: `Queued delivery for ${res.phone}.`,
      });
      refreshStatus();
    },
    onError: (err: Error) => {
      toast({ title: "Test failed", description: err.message, variant: "destructive" });
    },
  });

  const controlMut = useMutation({
    mutationFn: (action: "reconnect" | "logout") => controlWhatsAppGateway(action),
    onSuccess: (_, action) => {
      toast({
        title: action === "logout" ? "Logout requested" : "Reconnect requested",
        description:
          action === "logout"
            ? "Gateway will unlink this session and generate a fresh QR code."
            : "Gateway is re-initializing while keeping saved session keys.",
      });
      refreshStatus();
    },
    onError: (err: Error) => {
      toast({ title: "Action failed", description: err.message, variant: "destructive" });
    },
  });

  if (!isAdminOrOwner) return null;

  const { gatewayOnline, state, recentOutbox } = data;
  const isConnected = state.status === "connected" && gatewayOnline;
  const isQrReady = state.status === "qr_ready" && Boolean(state.qr_data_url) && gatewayOnline;

  return (
    <div id="whatsapp-gateway-setup" className="rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-500/15 text-green-500">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-foreground">
                WhatsApp Team Notifications (`whatsapp-web.js`)
              </h3>
              <Badge
                variant="outline"
                className={cn(
                  "gap-1 text-[10px] font-mono",
                  gatewayOnline
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-500"
                )}
              >
                {gatewayOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                {gatewayOnline ? "Gateway Online" : "Gateway Offline"}
              </Badge>
              {isConnected && (
                <Badge className="gap-1 border border-emerald-500/30 bg-emerald-500/15 text-[10px] text-emerald-500">
                  <CheckCircle2 className="h-3 w-3" />
                  Connected {state.connected_phone || ""}
                </Badge>
              )}
              {isQrReady && (
                <Badge className="gap-1 border border-primary/30 bg-primary/15 text-[10px] text-primary">
                  <QrCode className="h-3 w-3" />
                  Scan QR Ready
                </Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Single persistent WhatsApp session for internal RBAC-scoped alerts (Lead assignments, Tasks, Overdue, &amp; Document uploads). Zero messages sent to clients.
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={refreshStatus}
          disabled={isFetching}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {/* Offline setup banner */}
      {!gatewayOnline && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-foreground space-y-1">
          <div className="flex items-center gap-2 font-semibold text-amber-500">
            <AlertTriangle className="h-4 w-4" />
            WhatsApp Gateway Worker Not Connected Yet
          </div>
          <p className="text-muted-foreground">
            Start the standalone <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">whatsapp-gateway/</code> container on your Docker/VPS host (or PC) with{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">SUPABASE_SERVICE_ROLE_KEY</code>. Once running, the live QR code will appear right here automatically.
          </p>
        </div>
      )}

      {/* QR Scanner Panel */}
      {isQrReady && state.qr_data_url && (
        <div className="flex flex-col sm:flex-row items-center gap-5 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="rounded-xl bg-white p-3 shadow-sm shrink-0">
            <img
              src={state.qr_data_url}
              alt="Scan WhatsApp QR Code"
              className="h-48 w-48 object-contain"
            />
          </div>
          <div className="space-y-2 text-xs">
            <p className="font-display text-sm font-bold text-foreground">
              Scan once to keep your CRM session persistent
            </p>
            <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
              <li>Open WhatsApp on your dedicated CRM mobile number.</li>
              <li>Go to <strong>Settings / Menu → Linked Devices → Link a Device</strong>.</li>
              <li>Scan this QR code. Session auth stays saved on disk until you manually log out below.</li>
            </ol>
          </div>
        </div>
      )}

      {/* Error banner */}
      {state.last_error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {state.last_error}
        </div>
      )}

      {/* Connected info & controls */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Send Test Notification
            </span>
            <span className="text-[11px] text-muted-foreground">
              Default: {profile?.whatsapp_number || "Not saved"}
            </span>
          </div>
          <div className="flex gap-2">
            <Input
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="+919876543210 or 10-digit mobile"
              className="h-8 border-border bg-background font-mono text-xs"
            />
            <Button
              size="sm"
              className="h-8 shrink-0 gap-1.5 text-xs"
              onClick={() => testMut.mutate()}
              disabled={testMut.isPending}
            >
              {testMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Send Test
            </Button>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Session: <strong className="text-foreground capitalize">{state.status.replace("_", " ")}</strong>
            </span>
            {state.last_heartbeat_at && (
              <span className="text-[11px] text-muted-foreground">
                Seen {formatDistanceToNow(new Date(state.last_heartbeat_at), { addSuffix: true })}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={!gatewayOnline || controlMut.isPending}
              onClick={() => controlMut.mutate("reconnect")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reconnect (Keep Auth)
            </Button>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  disabled={!gatewayOnline || controlMut.isPending || state.status === "disconnected"}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Logout Session
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Logout CRM WhatsApp Session?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will unlink the saved WhatsApp session and require scanning a fresh QR code before employee alerts resume.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={() => controlMut.mutate("logout")}
                  >
                    Logout WhatsApp
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>

      {/* Recent Outbox Deliveries */}
      <div className="border-t border-border/60 pt-3">
        <button
          type="button"
          onClick={() => setShowOutbox((v) => !v)}
          className="flex items-center justify-between w-full text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <span>Recent Outbox Deliveries ({recentOutbox.length})</span>
          <span>{showOutbox ? "Hide" : "View Logs"}</span>
        </button>

        {showOutbox && (
          <div className="mt-2 space-y-1.5 max-h-56 overflow-y-auto">
            {recentOutbox.length === 0 ? (
              <p className="text-xs italic text-muted-foreground py-2">No WhatsApp alerts queued yet.</p>
            ) : (
              recentOutbox.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-foreground">{item.phone}</span>
                      <span className="text-muted-foreground">· {item.event_type}</span>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">{item.title} — {item.message}</p>
                    {item.error_message && (
                      <p className="truncate text-[10px] text-destructive">{item.error_message}</p>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className={cn("shrink-0 text-[10px] uppercase", OUTBOX_STATUS_BADGE[item.status] || "")}
                  >
                    {item.status}
                  </Badge>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
