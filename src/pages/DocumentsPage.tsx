import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  Folder,
  FolderOpen,
  HardDrive,
  LayoutList,
  Loader2,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { useDriveStatus } from "@/hooks/useDriveStatus";
import {
  ACCEPTED_DOCUMENT_TYPES,
  DOCUMENT_CATEGORY_OPTIONS,
  DOCUMENT_ENTITY_LABELS,
  computeDriveDestinationPreview,
  deleteCrmDocument,
  formatFileSize,
  getCategoryLabel,
  openOrDownloadCrmDocument,
  uploadCrmDocument,
  type CrmDocumentRow,
  type DocumentCategory,
  type DocumentEntityType,
} from "@/lib/drive-documents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface HubDocumentItem {
  id: string;
  entity_type: DocumentEntityType;
  entity_id: string | null;
  entity_name: string | null;
  lead_id: string | null;
  client_id: string | null;
  task_id: string | null;
  invoice_id: string | null;
  category: string;
  filter_tags: string[];
  file_name: string;
  file_size: number | null;
  mime_type: string;
  storage_provider: string;
  storage_path: string;
  drive_file_id: string | null;
  drive_folder_path: string | null;
  drive_web_view_link: string | null;
  created_at: string;
  isLegacyLeadAttachment?: boolean;
}

function getEntityRoute(doc: HubDocumentItem): string | null {
  if (doc.entity_type === "lead" && (doc.lead_id || doc.entity_id)) {
    return `/leads/${doc.lead_id || doc.entity_id}`;
  }
  if (doc.entity_type === "meeting") return "/meetings";
  if (doc.entity_type === "client" && (doc.client_id || doc.entity_id)) {
    return `/clients/${doc.client_id || doc.entity_id}`;
  }
  if (doc.entity_type === "task") return "/tasks";
  if (doc.entity_type === "invoice") return "/payments";
  return null;
}

function storageBadge(provider: string) {
  if (provider === "google_drive") {
    return { label: "Google Drive", className: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30" };
  }
  if (provider === "r2") {
    return { label: "Cloudflare R2", className: "bg-blue-500/15 text-blue-500 border-blue-500/30" };
  }
  return { label: "Supabase", className: "bg-muted text-muted-foreground border-border" };
}

const DocumentsPage = () => {
  const { profile } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: driveStatus } = useDriveStatus();
  const isOwner = profile?.role === "owner";

  const [searchQuery, setSearchQuery] = useState("");
  const [moduleFilter, setModuleFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [storageFilter, setStorageFilter] = useState<string>("all");
  const [folderFilter, setFolderFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"folders" | "list">("folders");
  const [openingId, setOpeningId] = useState<string | null>(null);

  // Upload dialog state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadModule, setUploadModule] = useState<DocumentEntityType>("lead");
  const [uploadRecordId, setUploadRecordId] = useState<string>("none");
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>("proposal");
  const [customFolderPath, setCustomFolderPath] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fetch unified CRM documents + legacy lead attachments
  const { data: documents = [], isLoading } = useQuery<HubDocumentItem[]>({
    queryKey: ["crm-documents-hub"],
    queryFn: async () => {
      const [docsRes, legacyRes] = await Promise.all([
        supabase.from("crm_documents").select("*").order("created_at", { ascending: false }),
        supabase
          .from("lead_attachments")
          .select("*, leads(id, name, status, priority_tier)")
          .order("created_at", { ascending: false }),
      ]);

      if (docsRes.error) throw docsRes.error;

      const items: HubDocumentItem[] = ((docsRes.data || []) as CrmDocumentRow[]).map((doc) => ({
        id: doc.id,
        entity_type: doc.entity_type as DocumentEntityType,
        entity_id: doc.entity_id,
        entity_name: doc.entity_name,
        lead_id: doc.lead_id,
        client_id: doc.client_id,
        task_id: doc.task_id,
        invoice_id: doc.invoice_id,
        category: doc.category,
        filter_tags: doc.filter_tags || [],
        file_name: doc.file_name,
        file_size: doc.file_size,
        mime_type: doc.mime_type,
        storage_provider: doc.storage_provider,
        storage_path: doc.storage_path,
        drive_file_id: doc.drive_file_id,
        drive_folder_path: doc.drive_folder_path,
        drive_web_view_link: doc.drive_web_view_link,
        created_at: doc.created_at,
      }));

      const seen = new Set(items.map((i) => i.storage_path));
      for (const att of (legacyRes.data || []) as any[]) {
        if (seen.has(att.file_path)) continue;
        items.push({
          id: att.id,
          entity_type: "lead",
          entity_id: att.lead_id,
          entity_name: att.leads?.name || "Lead",
          lead_id: att.lead_id,
          client_id: null,
          task_id: null,
          invoice_id: null,
          category: "general",
          filter_tags: [],
          file_name: att.file_name,
          file_size: att.file_size,
          mime_type: att.mime_type || "application/pdf",
          storage_provider: att.file_path.startsWith("r2:") ? "r2" : "supabase",
          storage_path: att.file_path,
          drive_file_id: null,
          drive_folder_path: null,
          drive_web_view_link: null,
          created_at: att.created_at,
          isLegacyLeadAttachment: true,
        });
      }

      return items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
  });

  // Load entity options when upload modal is open
  const { data: entityOptions = [] } = useQuery<
    Array<{ id: string; label: string; status?: string | null; priority?: string | null; clientId?: string | null }>
  >({
    queryKey: ["document-upload-targets", uploadModule],
    enabled: uploadOpen && uploadModule !== "general",
    queryFn: async () => {
      if (uploadModule === "lead" || uploadModule === "meeting") {
        const query = supabase
          .from("leads")
          .select("id, name, status, priority_tier")
          .eq("is_deleted", false)
          .order("created_at", { ascending: false })
          .limit(150);
        if (uploadModule === "meeting") query.eq("moved_to_meeting", true);
        const { data } = await query;
        return (data || []).map((l) => ({
          id: l.id,
          label: l.name,
          status: l.status,
          priority: l.priority_tier,
        }));
      }
      if (uploadModule === "client") {
        const { data } = await supabase
          .from("clients")
          .select("id, client_name, status")
          .order("client_name")
          .limit(150);
        return (data || []).map((c) => ({
          id: c.id,
          label: c.client_name,
          status: c.status,
        }));
      }
      if (uploadModule === "task") {
        const { data } = await supabase
          .from("tasks")
          .select("id, task_title, status, priority, client_id")
          .order("created_at", { ascending: false })
          .limit(150);
        return (data || []).map((t) => ({
          id: t.id,
          label: t.task_title,
          status: t.status,
          priority: t.priority,
          clientId: t.client_id,
        }));
      }
      if (uploadModule === "invoice") {
        const { data } = await supabase
          .from("invoices")
          .select("id, invoice_number, payment_status, status, client_id")
          .order("created_at", { ascending: false })
          .limit(150);
        return (data || []).map((inv) => ({
          id: inv.id,
          label: inv.invoice_number,
          status: inv.payment_status || inv.status,
          clientId: inv.client_id,
        }));
      }
      return [];
    },
  });

  const selectedRecord = useMemo(
    () => entityOptions.find((opt) => opt.id === uploadRecordId) || null,
    [entityOptions, uploadRecordId]
  );

  const uploadPreview = useMemo(
    () =>
      computeDriveDestinationPreview(driveStatus, {
        entityType: uploadModule,
        entityName: selectedRecord?.label || null,
        category: uploadCategory,
        status: selectedRecord?.status || null,
        priority: selectedRecord?.priority || null,
        customFolderPath,
        originalFileName: selectedFiles[0]?.name || "document.pdf",
      }),
    [driveStatus, uploadModule, selectedRecord, uploadCategory, customFolderPath, selectedFiles]
  );

  const uniqueFolders = useMemo(() => {
    const set = new Set<string>();
    documents.forEach((d) => {
      if (d.drive_folder_path) set.add(d.drive_folder_path);
    });
    return Array.from(set).sort();
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (moduleFilter !== "all" && doc.entity_type !== moduleFilter) return false;
      if (categoryFilter !== "all" && doc.category !== categoryFilter) return false;
      if (storageFilter !== "all" && doc.storage_provider !== storageFilter) return false;
      if (folderFilter !== "all" && (doc.drive_folder_path || "") !== folderFilter) return false;
      if (q) {
        const hay = [
          doc.file_name,
          doc.entity_name || "",
          doc.drive_folder_path || "",
          doc.category,
          ...(doc.filter_tags || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, moduleFilter, categoryFilter, storageFilter, folderFilter, searchQuery]);

  const groupedByFolder = useMemo(() => {
    const groups = new Map<string, HubDocumentItem[]>();
    for (const doc of filteredDocuments) {
      const folder = doc.drive_folder_path || `${DOCUMENT_ENTITY_LABELS[doc.entity_type] || "General"} (Unfoldered)`;
      const list = groups.get(folder) || [];
      list.push(doc);
      groups.set(folder, list);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredDocuments]);

  const stats = useMemo(() => {
    const driveSynced = documents.filter((d) => d.storage_provider === "google_drive").length;
    const foldersCount = uniqueFolders.length;
    const categoriesCount = new Set(documents.map((d) => d.category)).size;
    return {
      total: documents.length,
      driveSynced,
      foldersCount,
      categoriesCount,
    };
  }, [documents, uniqueFolders]);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (selectedFiles.length === 0) throw new Error("Please select at least one file");
      const targetId = uploadRecordId !== "none" ? uploadRecordId : null;
      let driveCount = 0;

      for (const file of selectedFiles) {
        const doc = await uploadCrmDocument({
          file,
          entityType: uploadModule,
          entityId: targetId,
          entityName: selectedRecord?.label || null,
          leadId: (uploadModule === "lead" || uploadModule === "meeting") ? targetId : null,
          clientId:
            uploadModule === "client"
              ? targetId
              : selectedRecord?.clientId || null,
          taskId: uploadModule === "task" ? targetId : null,
          invoiceId: uploadModule === "invoice" ? targetId : null,
          category: uploadCategory,
          status: selectedRecord?.status || null,
          priority: selectedRecord?.priority || null,
          customFolderPath: customFolderPath.trim() || null,
          uploadedBy: profile?.id || null,
          driveStatus,
        });
        if (doc.storage_provider === "google_drive") driveCount += 1;
      }

      logActivity({
        entity: uploadModule === "meeting" ? "lead" : uploadModule,
        entityId: targetId || "general",
        action: "document_uploaded",
        metadata: {
          name: selectedRecord?.label || "Documents Hub",
          category: uploadCategory,
          count: selectedFiles.length,
          storage: driveCount > 0 ? "google_drive" : "fallback",
        },
      });
      return { count: selectedFiles.length, driveCount, folderPath: uploadPreview.folderPath };
    },
    onSuccess: ({ count, driveCount, folderPath }) => {
      queryClient.invalidateQueries({ queryKey: ["crm-documents"] });
      queryClient.invalidateQueries({ queryKey: ["crm-documents-hub"] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments-counts"] });
      toast({
        title: `${count} document${count > 1 ? "s" : ""} uploaded`,
        description: driveCount > 0 ? `Saved to Google Drive → ${folderPath}` : "Saved to CRM storage.",
      });
      setSelectedFiles([]);
      setCustomFolderPath("");
      setUploadOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (doc: HubDocumentItem) => {
      await deleteCrmDocument(doc);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["crm-documents"] });
      queryClient.invalidateQueries({ queryKey: ["crm-documents-hub"] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments-counts"] });
      toast({ title: "Document deleted" });
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const handleOpen = async (doc: HubDocumentItem, options: { download?: boolean; openInDrive?: boolean }) => {
    setOpeningId(doc.id);
    try {
      await openOrDownloadCrmDocument(doc, options);
    } catch (err: any) {
      toast({ title: "Failed to open document", description: err.message, variant: "destructive" });
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Documents & Drive Hub
          </h1>
          <p className="text-sm text-muted-foreground">
            Track, filter, and manage every CRM PDF and document organized by folder structure
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && (
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <Link to="/integrations">
                <Settings className="h-3.5 w-3.5" />
                {driveStatus.connected ? "Drive Settings" : "Connect Google Drive"}
              </Link>
            </Button>
          )}
          <Button size="sm" className="gap-1.5" onClick={() => setUploadOpen(true)}>
            <Plus className="h-4 w-4" /> Upload Document
          </Button>
        </div>
      </div>

      {/* Drive Status Strip */}
      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            driveStatus.connected ? "bg-emerald-500/15 text-emerald-500" : "bg-muted text-muted-foreground"
          )}>
            <HardDrive className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">
              {driveStatus.connected
                ? `Google Drive Connected (${driveStatus.email || "Active"})`
                : "Google Drive Not Connected (Using CRM Fallback Storage)"}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              Root Folder: <span className="text-foreground font-medium">{driveStatus.rootFolderName}</span> · Mode:{" "}
              <span className="font-mono">{driveStatus.folderStrategy}</span>
            </p>
          </div>
        </div>
        {driveStatus.connected && driveStatus.rootFolderUrl && (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs shrink-0"
            onClick={() => window.open(driveStatus.rootFolderUrl!, "_blank", "noopener,noreferrer")}
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open Root in Drive
          </Button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Total Files</p>
          <p className="mt-1 font-display text-2xl font-bold text-foreground">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">In Google Drive</p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-500">{stats.driveSynced}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Tracked Folders</p>
          <p className="mt-1 font-display text-2xl font-bold text-primary">{stats.foldersCount}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Categories</p>
          <p className="mt-1 font-display text-2xl font-bold text-foreground">{stats.categoriesCount}</p>
        </div>
      </div>

      {/* Filters & View Switcher */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by file name, lead/client name, folder path, or tag..."
              className="h-9 border-border bg-muted/20 pl-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={moduleFilter} onValueChange={setModuleFilter}>
              <SelectTrigger className="h-9 w-[135px] border-border bg-muted/20 text-xs">
                <Filter className="mr-1 h-3 w-3 text-muted-foreground" />
                <SelectValue placeholder="Module" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Modules</SelectItem>
                {(Object.keys(DOCUMENT_ENTITY_LABELS) as DocumentEntityType[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {DOCUMENT_ENTITY_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="h-9 w-[155px] border-border bg-muted/20 text-xs">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {DOCUMENT_CATEGORY_OPTIONS.map((cat) => (
                  <SelectItem key={cat.value} value={cat.value}>
                    {cat.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={storageFilter} onValueChange={setStorageFilter}>
              <SelectTrigger className="h-9 w-[140px] border-border bg-muted/20 text-xs">
                <SelectValue placeholder="Storage" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Storage</SelectItem>
                <SelectItem value="google_drive">Google Drive</SelectItem>
                <SelectItem value="r2">Cloudflare R2</SelectItem>
                <SelectItem value="supabase">Supabase</SelectItem>
              </SelectContent>
            </Select>

            {uniqueFolders.length > 0 && (
              <Select value={folderFilter} onValueChange={setFolderFilter}>
                <SelectTrigger className="h-9 w-[190px] border-border bg-muted/20 text-xs">
                  <SelectValue placeholder="All Folders" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Folders</SelectItem>
                  {uniqueFolders.map((folder) => (
                    <SelectItem key={folder} value={folder}>
                      {folder}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <div className="flex items-center rounded-lg border border-border bg-muted/20 p-0.5">
              <Button
                type="button"
                variant={viewMode === "folders" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => setViewMode("folders")}
              >
                <FolderOpen className="h-3.5 w-3.5" /> Folders
              </Button>
              <Button
                type="button"
                variant={viewMode === "list" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => setViewMode("list")}
              >
                <LayoutList className="h-3.5 w-3.5" /> List
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Results */}
      {isLoading ? (
        <div className="flex h-40 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-4 py-12 text-center">
          <Folder className="mx-auto mb-3 h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium text-foreground">No documents found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Upload a document from here or inside any Lead, Client, Task, Meeting, or Invoice.
          </p>
        </div>
      ) : viewMode === "folders" ? (
        <div className="space-y-4">
          {groupedByFolder.map(([folderPath, items]) => (
            <div key={folderPath} className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate text-xs font-semibold text-foreground">{folderPath}</span>
                </div>
                <Badge variant="secondary" className="text-[10px]">
                  {items.length} file{items.length !== 1 ? "s" : ""}
                </Badge>
              </div>
              <div className="divide-y divide-border/50">
                {items.map((doc) => {
                  const sBadge = storageBadge(doc.storage_provider);
                  const entityRoute = getEntityRoute(doc);
                  return (
                    <div key={doc.id} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/20">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{doc.file_name}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                              {DOCUMENT_ENTITY_LABELS[doc.entity_type]}
                            </span>
                            {doc.entity_name && (
                              entityRoute ? (
                                <Link to={entityRoute} className="text-primary hover:underline font-medium">
                                  {doc.entity_name}
                                </Link>
                              ) : (
                                <span>{doc.entity_name}</span>
                              )
                            )}
                            <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[10px]">
                              {getCategoryLabel(doc.category)}
                            </span>
                            <span className={cn("rounded border px-1.5 py-0.5 text-[10px]", sBadge.className)}>
                              {sBadge.label}
                            </span>
                            {doc.file_size ? <span>{formatFileSize(doc.file_size)}</span> : null}
                            <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {doc.drive_web_view_link && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-emerald-500 hover:text-emerald-400"
                            title="Open in Google Drive"
                            onClick={() => handleOpen(doc, { openInDrive: true })}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Preview"
                          disabled={openingId === doc.id}
                          onClick={() => handleOpen(doc, { download: false })}
                        >
                          {openingId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Download"
                          disabled={openingId === doc.id}
                          onClick={() => handleOpen(doc, { download: true })}
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          title="Delete"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(doc)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface">
                <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">File</th>
                <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Module / Record</th>
                <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Category</th>
                <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Drive Folder</th>
                <th className="px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Storage</th>
                <th className="px-4 py-3 text-right font-mono text-[10px] font-medium uppercase tracking-widest text-primary">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredDocuments.map((doc) => {
                const sBadge = storageBadge(doc.storage_provider);
                const entityRoute = getEntityRoute(doc);
                return (
                  <tr key={doc.id} className="border-b border-border/50 hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{doc.file_name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatFileSize(doc.file_size)}
                        {doc.file_size ? " · " : ""}
                        {new Date(doc.created_at).toLocaleDateString()}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-muted-foreground">{DOCUMENT_ENTITY_LABELS[doc.entity_type]}</span>
                        {doc.entity_name && (
                          entityRoute ? (
                            <Link to={entityRoute} className="text-xs font-medium text-primary hover:underline">
                              {doc.entity_name}
                            </Link>
                          ) : (
                            <span className="text-xs text-foreground">{doc.entity_name}</span>
                          )
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="secondary" className="text-[10px]">
                        {getCategoryLabel(doc.category)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground max-w-[260px] truncate" title={doc.drive_folder_path || ""}>
                      {doc.drive_folder_path || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn("inline-block rounded border px-2 py-0.5 text-[10px] font-medium", sBadge.className)}>
                        {sBadge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {doc.drive_web_view_link && (
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-emerald-500" onClick={() => handleOpen(doc, { openInDrive: true })}>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleOpen(doc, { download: false })}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleOpen(doc, { download: true })}>
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteMutation.mutate(doc)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Upload Document to Drive</DialogTitle>
            <DialogDescription>
              Files automatically categorize and store inside the matching Google Drive folder.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Module</label>
                <Select
                  value={uploadModule}
                  onValueChange={(v) => {
                    setUploadModule(v as DocumentEntityType);
                    setUploadRecordId("none");
                  }}
                >
                  <SelectTrigger className="mt-1 h-9 border-border bg-muted/20 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(DOCUMENT_ENTITY_LABELS) as DocumentEntityType[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {DOCUMENT_ENTITY_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Category</label>
                <Select value={uploadCategory} onValueChange={(v) => setUploadCategory(v as DocumentCategory)}>
                  <SelectTrigger className="mt-1 h-9 border-border bg-muted/20 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOCUMENT_CATEGORY_OPTIONS.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {uploadModule !== "general" && (
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Link to {DOCUMENT_ENTITY_LABELS[uploadModule]} Record
                </label>
                <Select value={uploadRecordId} onValueChange={setUploadRecordId}>
                  <SelectTrigger className="mt-1 h-9 border-border bg-muted/20 text-sm">
                    <SelectValue placeholder="Select record (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">General / Unlinked</SelectItem>
                    {entityOptions.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Custom Drive Subfolder Path <span className="text-[10px] opacity-70">(optional override, e.g. Campaigns/2026/Q1)</span>
              </label>
              <Input
                value={customFolderPath}
                onChange={(e) => setCustomFolderPath(e.target.value)}
                placeholder="Leave blank for automatic folder routing"
                className="mt-1 h-9 border-border bg-muted/20 text-sm"
              />
            </div>

            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs space-y-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                Target Drive Folder Preview
              </p>
              <p className="font-medium text-foreground">{uploadPreview.folderPath}</p>
              {selectedFiles.length > 0 && (
                <p className="font-mono text-[11px] text-muted-foreground">First file: {uploadPreview.fileName}</p>
              )}
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer rounded-lg border border-dashed border-border bg-muted/20 p-5 text-center hover:border-primary/50"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_DOCUMENT_TYPES}
                multiple
                className="hidden"
                onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
              />
              <Upload className="mx-auto mb-2 h-6 w-6 text-primary" />
              <p className="text-xs font-medium text-foreground">
                {selectedFiles.length > 0
                  ? `${selectedFiles.length} file${selectedFiles.length > 1 ? "s" : ""} selected`
                  : "Click to choose PDF or document files"}
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                PDF, DOC/DOCX, XLS/XLSX, CSV, TXT, PNG/JPG
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                className="gap-1.5"
                disabled={selectedFiles.length === 0 || uploadMutation.isPending}
                onClick={() => uploadMutation.mutate()}
              >
                {uploadMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Upload to {driveStatus.connected ? "Google Drive" : "Storage"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DocumentsPage;
