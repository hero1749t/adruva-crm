import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FolderPlus,
  FolderTree,
  HardDrive,
  Loader2,
  PlugZap,
  RefreshCw,
  Save,
  Unplug,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useDriveStatus } from "@/hooks/useDriveStatus";
import {
  DEFAULT_MODULE_FOLDERS,
  FOLDER_STRATEGY_OPTIONS,
  computeDriveDestinationPreview,
  getAccessToken,
  type DocumentEntityType,
  type FolderStrategy,
} from "@/lib/drive-documents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];
  return trimmed;
}

export function GoogleDriveIntegrationCard() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const isOwner = profile?.role === "owner";
  const { data: driveStatus, refetch: refetchDriveStatus } = useDriveStatus();

  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [rootFolderName, setRootFolderName] = useState("Adruva CRM Documents");
  const [rootFolderIdInput, setRootFolderIdInput] = useState("");
  const [folderStrategy, setFolderStrategy] = useState<FolderStrategy>("module_entity");
  const [autoRename, setAutoRename] = useState(true);
  const [moduleFolders, setModuleFolders] = useState<Record<DocumentEntityType, string>>({
    ...DEFAULT_MODULE_FOLDERS,
  });
  const [showGuide, setShowGuide] = useState(false);

  const redirectUri =
    typeof window !== "undefined" ? `${window.location.origin}/api/drive/oauth/callback` : "/api/drive/oauth/callback";

  // Owner loads stored integration row so Client ID / Secret & folder settings stay synced
  const { data: driveIntegrationRow } = useQuery({
    queryKey: ["google-drive-integration-row"],
    enabled: isOwner,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("integrations")
        .select("*")
        .eq("provider", "google_drive")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (driveIntegrationRow) {
      try {
        const parsedSecrets = JSON.parse(driveIntegrationRow.api_key_encrypted || "{}");
        if (parsedSecrets?.clientId) setClientId(parsedSecrets.clientId);
        if (parsedSecrets?.clientSecret) setClientSecret(parsedSecrets.clientSecret);
      } catch {
        // Ignore malformed legacy secrets
      }
      const cfg = (driveIntegrationRow.config || {}) as Record<string, any>;
      if (cfg.rootFolderName) setRootFolderName(cfg.rootFolderName);
      setRootFolderIdInput(cfg.rootFolderId || "");
      if (cfg.folderStrategy) setFolderStrategy(cfg.folderStrategy);
      if (typeof cfg.autoRename === "boolean") setAutoRename(cfg.autoRename);
      if (cfg.moduleFolders) {
        setModuleFolders({ ...DEFAULT_MODULE_FOLDERS, ...cfg.moduleFolders });
      }
    } else if (driveStatus.workerAvailable) {
      setRootFolderName(driveStatus.rootFolderName);
      setRootFolderIdInput(driveStatus.rootFolderId || "");
      setFolderStrategy(driveStatus.folderStrategy);
      setAutoRename(driveStatus.autoRename);
      setModuleFolders(driveStatus.moduleFolders);
    }
  }, [driveIntegrationRow, driveStatus.workerAvailable]);

  useEffect(() => {
    const statusParam = searchParams.get("drive");
    if (!statusParam) return;
    const reason = searchParams.get("reason");
    if (statusParam === "connected") {
      toast({
        title: "Google Drive connected",
        description: "CRM documents and PDFs will now upload directly into your organized Drive folders.",
      });
      void refetchDriveStatus();
      void queryClient.invalidateQueries({ queryKey: ["google-drive-integration-row"] });
      void queryClient.invalidateQueries({ queryKey: ["integrations"] });
    } else if (statusParam === "error") {
      toast({
        title: "Google Drive connection failed",
        description: reason || "Could not complete Google OAuth.",
        variant: "destructive",
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete("drive");
    next.delete("reason");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, toast, refetchDriveStatus, queryClient]);

  const livePreview = useMemo(
    () =>
      computeDriveDestinationPreview(
        { rootFolderName, folderStrategy, autoRename, moduleFolders },
        {
          entityType: "lead",
          entityName: "Ismail Al Hammadi",
          category: "proposal",
          status: "lead_won",
          originalFileName: "Website_Proposal.pdf",
        }
      ),
    [rootFolderName, folderStrategy, autoRename, moduleFolders]
  );

  const upsertSettingsRecord = async (includeCreds: boolean) => {
    let existingSecrets: Record<string, any> = {};
    try {
      existingSecrets = JSON.parse(driveIntegrationRow?.api_key_encrypted || "{}");
    } catch {
      existingSecrets = {};
    }

    const nextSecrets = includeCreds
      ? {
          ...existingSecrets,
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
        }
      : existingSecrets;

    const existingConfig = ((driveIntegrationRow?.config || {}) as Record<string, any>) || {};
    const nextConfig = {
      ...existingConfig,
      rootFolderName: rootFolderName.trim() || "Adruva CRM Documents",
      rootFolderId: extractDriveFolderId(rootFolderIdInput) || null,
      folderStrategy,
      autoRename,
      moduleFolders,
    };

    if (driveIntegrationRow?.id) {
      const { error } = await supabase
        .from("integrations")
        .update({
          api_key_encrypted: JSON.stringify(nextSecrets),
          config: nextConfig,
          updated_at: new Date().toISOString(),
        })
        .eq("id", driveIntegrationRow.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("integrations").insert({
        name: "Google Drive Storage",
        provider: "google_drive",
        api_key_encrypted: JSON.stringify(nextSecrets),
        is_active: false,
        config: { ...nextConfig, connected: false },
        created_by: profile?.id || null,
      });
      if (error) throw error;
    }
  };

  const saveConfigMutation = useMutation({
    mutationFn: async () => {
      await upsertSettingsRecord(true);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["google-drive-integration-row"] });
      queryClient.invalidateQueries({ queryKey: ["drive-status"] });
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
      toast({ title: "Google Drive settings saved" });
    },
    onError: (err: Error) => {
      toast({ title: "Could not save settings", description: err.message, variant: "destructive" });
    },
  });

  const connectOAuthMutation = useMutation({
    mutationFn: async () => {
      if (!clientId.trim() || !clientSecret.trim()) {
        throw new Error("Enter Google OAuth Client ID and Client Secret first.");
      }
      await upsertSettingsRecord(true);
      const token = await getAccessToken();
      if (!token) throw new Error("Session expired. Please sign in again.");

      const resp = await fetch("/api/drive/oauth/url", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
        }),
      });
      const contentType = resp.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("OAuth route is only available on the live Cloudflare Workers deployment.");
      }
      const data = await resp.json();
      if (!resp.ok || !data?.authUrl) {
        throw new Error(data?.error || "Failed to start Google Drive OAuth");
      }
      window.location.href = data.authUrl;
    },
    onError: (err: Error) => {
      toast({ title: "Connect Google Drive failed", description: err.message, variant: "destructive" });
    },
  });

  const testOrCreateFoldersMutation = useMutation({
    mutationFn: async (createModuleFolders: boolean) => {
      await upsertSettingsRecord(false);
      const token = await getAccessToken();
      if (!token) throw new Error("Session expired");
      const endpoint = createModuleFolders ? "/api/drive/folders/create" : "/api/drive/test";
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          rootFolderName: rootFolderName.trim() || "Adruva CRM Documents",
          rootFolderId: extractDriveFolderId(rootFolderIdInput) || null,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || "Drive verification failed");
      }
      return data;
    },
    onSuccess: (data, createModuleFolders) => {
      if (data?.rootFolderId) setRootFolderIdInput(data.rootFolderId);
      queryClient.invalidateQueries({ queryKey: ["google-drive-integration-row"] });
      queryClient.invalidateQueries({ queryKey: ["drive-status"] });
      toast({
        title: createModuleFolders ? "Drive folders synced (no duplicates)" : "Google Drive connection verified",
        description: createModuleFolders
          ? `Created ${data?.createdCount ?? 0} new · Reused ${data?.reusedCount ?? 0} existing module folders.`
          : `Connected as ${data?.email || "Google Account"}.`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Drive check failed", description: err.message, variant: "destructive" });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: async () => {
      const token = await getAccessToken();
      if (!token) throw new Error("Session expired");
      const resp = await fetch("/api/drive/disconnect", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || "Disconnect failed");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["google-drive-integration-row"] });
      queryClient.invalidateQueries({ queryKey: ["drive-status"] });
      toast({ title: "Google Drive disconnected" });
    },
    onError: (err: Error) => {
      toast({ title: "Disconnect failed", description: err.message, variant: "destructive" });
    },
  });

  const copyRedirectUri = () => {
    void navigator.clipboard.writeText(redirectUri);
    toast({ title: "Redirect URI copied" });
  };

  if (!isOwner) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <HardDrive className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">Google Drive Storage</h3>
              <p className="text-xs text-muted-foreground">Managed by CRM owner</p>
            </div>
          </div>
          <Badge variant={driveStatus.connected ? "default" : "secondary"}>
            {driveStatus.connected ? "Connected" : "Fallback Storage (R2)"}
          </Badge>
        </div>
        {driveStatus.connected && (
          <p className="text-xs text-muted-foreground">
            Uploads automatically route into <span className="font-medium text-foreground">{driveStatus.rootFolderName}</span>.
          </p>
        )}
      </div>
    );
  }

  return (
    <div id="google-drive-setup" className="rounded-xl border border-border bg-card p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <HardDrive className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-lg font-semibold text-foreground">Google Drive Storage & Auto-Folders</h3>
              {driveStatus.connected ? (
                <Badge className="gap-1 bg-success/15 text-success border border-success/30 hover:bg-success/15">
                  <CheckCircle2 className="h-3 w-3" /> Connected{driveStatus.email ? ` · ${driveStatus.email}` : ""}
                </Badge>
              ) : (
                <Badge variant="secondary">Not Connected</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Automatically organize uploaded PDFs, contracts, invoices, and briefs into structured Google Drive folders.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {driveStatus.connected && driveStatus.rootFolderUrl && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => window.open(driveStatus.rootFolderUrl!, "_blank", "noopener,noreferrer")}
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open Drive Folder
            </Button>
          )}
          {driveStatus.connected ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                disabled={testOrCreateFoldersMutation.isPending}
                onClick={() => testOrCreateFoldersMutation.mutate(false)}
              >
                {testOrCreateFoldersMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Test Connection
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1.5 text-xs text-destructive hover:text-destructive"
                disabled={disconnectMutation.isPending}
                onClick={() => disconnectMutation.mutate()}
              >
                <Unplug className="h-3.5 w-3.5" /> Disconnect
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              className="gap-1.5 text-xs"
              disabled={connectOAuthMutation.isPending}
              onClick={() => connectOAuthMutation.mutate()}
            >
              {connectOAuthMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlugZap className="h-3.5 w-3.5" />
              )}
              Connect Google Account
            </Button>
          )}
        </div>
      </div>

      {/* Step 1: OAuth Credentials */}
      <div className="rounded-lg border border-border/80 bg-muted/20 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">
            1. Google OAuth Credentials
          </p>
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            {showGuide ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Setup Guide
          </button>
        </div>

        {showGuide && (
          <div className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground space-y-1.5">
            <p className="font-medium text-foreground">Google Cloud Console Setup:</p>
            <ol className="list-decimal list-inside space-y-1">
              <li>Open Google Cloud Console → APIs & Services → Enable <strong>Google Drive API</strong>.</li>
              <li>Go to Credentials → Create Credentials → <strong>OAuth client ID</strong> (Application type: <strong>Web application</strong>).</li>
              <li>Add the Redirect URI shown below under <strong>Authorized redirect URIs</strong>.</li>
              <li>Paste your Client ID & Client Secret below, then click <strong>Connect Google Account</strong>.</li>
            </ol>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Google Client ID</label>
            <Input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              className="mt-1 h-9 border-border bg-background font-mono text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Google Client Secret</label>
            <Input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder="GOCSPX-..."
              className="mt-1 h-9 border-border bg-background font-mono text-xs"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] text-muted-foreground shrink-0">Redirect URI:</span>
            <code className="truncate rounded bg-muted px-2 py-1 font-mono text-[11px] text-foreground">
              {redirectUri}
            </code>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={copyRedirectUri}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          {driveStatus.connected && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-xs gap-1.5"
              disabled={connectOAuthMutation.isPending}
              onClick={() => connectOAuthMutation.mutate()}
            >
              <PlugZap className="h-3.5 w-3.5" /> Reconnect Account
            </Button>
          )}
        </div>
      </div>

      {/* Step 2: Folder Structure & Naming Rules */}
      <div className="rounded-lg border border-border/80 bg-muted/20 p-4 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-primary flex items-center gap-1.5">
            <FolderTree className="h-3.5 w-3.5" /> 2. Folder Categorization & Naming Rules
          </p>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Auto-rename files</span>
            <Switch checked={autoRename} onCheckedChange={setAutoRename} />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Root Drive Folder Name</label>
            <Input
              value={rootFolderName}
              onChange={(e) => setRootFolderName(e.target.value)}
              placeholder="Adruva CRM Documents"
              className="mt-1 h-9 border-border bg-background text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              Existing Root Folder ID / URL <span className="text-[10px] opacity-70">(optional)</span>
            </label>
            <Input
              value={rootFolderIdInput}
              onChange={(e) => setRootFolderIdInput(e.target.value)}
              placeholder="Auto-create or paste Drive folder URL/ID"
              className="mt-1 h-9 border-border bg-background font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-medium text-muted-foreground">Folder Hierarchy Mode</label>
            <Select value={folderStrategy} onValueChange={(v) => setFolderStrategy(v as FolderStrategy)}>
              <SelectTrigger className="mt-1 h-9 border-border bg-background text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FOLDER_STRATEGY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Module Folder Names */}
        <div>
          <label className="text-xs font-medium text-muted-foreground">Module Subfolder Names</label>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {(Object.keys(DEFAULT_MODULE_FOLDERS) as DocumentEntityType[]).map((key) => (
              <div key={key}>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground mb-1">{key}</span>
                <Input
                  value={moduleFolders[key] || DEFAULT_MODULE_FOLDERS[key]}
                  onChange={(e) => setModuleFolders((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="h-8 border-border bg-background text-xs"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Live Destination Preview */}
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-1 text-xs">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
            Live Folder & Naming Preview
          </p>
          <p className="text-foreground font-medium">Folder: {livePreview.folderPath}</p>
          <p className="text-muted-foreground font-mono text-[11px]">File: {livePreview.fileName}</p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {driveStatus.connected && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              disabled={testOrCreateFoldersMutation.isPending}
              onClick={() => testOrCreateFoldersMutation.mutate(true)}
            >
              {testOrCreateFoldersMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderPlus className="h-3.5 w-3.5" />
              )}
              Sync / Verify Module Folders in Drive
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="gap-1.5 text-xs"
            disabled={saveConfigMutation.isPending}
            onClick={() => saveConfigMutation.mutate()}
          >
            {saveConfigMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save Drive Settings
          </Button>
        </div>
      </div>
    </div>
  );
}
