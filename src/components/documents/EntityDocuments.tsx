import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  Search,
  Undo2,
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
  computeDriveDestinationPreview,
  deleteCrmDocument,
  formatFileSize,
  getCategoryLabel,
  resolveDocumentViewUrl,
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

interface UnifiedDocumentItem {
  id: string;
  file_name: string;
  file_size: number | null;
  mime_type: string;
  category: string;
  storage_provider: string;
  storage_path: string;
  drive_file_id: string | null;
  drive_folder_path: string | null;
  drive_web_view_link: string | null;
  created_at: string;
  isLegacyLeadAttachment?: boolean;
}

export interface EntityDocumentsProps {
  entityType: DocumentEntityType;
  entityId: string;
  entityName?: string | null;
  leadId?: string | null;
  clientId?: string | null;
  taskId?: string | null;
  invoiceId?: string | null;
  status?: string | null;
  priority?: string | null;
  tags?: string[];
  canEdit?: boolean;
  compact?: boolean;
  title?: string;
}

function defaultCategoryForEntity(entityType: DocumentEntityType): DocumentCategory {
  if (entityType === "meeting") return "meeting_notes";
  if (entityType === "invoice") return "invoice";
  if (entityType === "client") return "contract";
  if (entityType === "task") return "asset";
  if (entityType === "lead") return "proposal";
  return "general";
}

function providerBadgeLabel(provider: string) {
  if (provider === "google_drive") return { label: "Google Drive", className: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30" };
  if (provider === "r2") return { label: "Cloudflare R2", className: "bg-blue-500/15 text-blue-500 border-blue-500/30" };
  return { label: "Supabase", className: "bg-muted text-muted-foreground border-border" };
}

export function EntityDocuments({
  entityType,
  entityId,
  entityName,
  leadId,
  clientId,
  taskId,
  invoiceId,
  status,
  priority,
  tags,
  canEdit = true,
  compact = false,
  title = "Documents & Drive Files",
}: EntityDocumentsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { toast } = useToast();
  const { data: driveStatus } = useDriveStatus();

  const [selectedCategory, setSelectedCategory] = useState<DocumentCategory>(() =>
    defaultCategoryForEntity(entityType)
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [dragOver, setDragOver] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    fileName: string;
    url: string;
    mimeType: string;
    isObjectUrl: boolean;
  } | null>(null);
  const [undoState, setUndoState] = useState<{
    docs: CrmDocumentRow[];
    secondsLeft: number;
  } | null>(null);

  useEffect(() => {
    if (!undoState) return;
    if (undoState.secondsLeft <= 0) {
      setUndoState(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setUndoState((prev) => (prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [undoState]);

  const closePreview = () => {
    if (previewDoc?.isObjectUrl) {
      URL.revokeObjectURL(previewDoc.url);
    }
    setPreviewDoc(null);
  };

  const effectiveLeadId = leadId || (entityType === "lead" || entityType === "meeting" ? entityId : null);
  const effectiveClientId = clientId || (entityType === "client" ? entityId : null);
  const effectiveTaskId = taskId || (entityType === "task" ? entityId : null);
  const effectiveInvoiceId = invoiceId || (entityType === "invoice" ? entityId : null);

  const destinationPreview = useMemo(
    () =>
      computeDriveDestinationPreview(driveStatus, {
        entityType,
        entityName,
        category: selectedCategory,
        status,
        priority,
      }),
    [driveStatus, entityType, entityName, selectedCategory, status, priority]
  );

  const { data: documents = [], isLoading } = useQuery<UnifiedDocumentItem[]>({
    queryKey: ["crm-documents", entityType, entityId, effectiveLeadId],
    enabled: !!entityId,
    queryFn: async () => {
      const orClauses: string[] = [`and(entity_type.eq.${entityType},entity_id.eq.${entityId})`];
      if (effectiveLeadId) orClauses.push(`lead_id.eq.${effectiveLeadId}`);
      if (effectiveClientId) orClauses.push(`client_id.eq.${effectiveClientId}`);
      if (effectiveTaskId) orClauses.push(`task_id.eq.${effectiveTaskId}`);
      if (effectiveInvoiceId) orClauses.push(`invoice_id.eq.${effectiveInvoiceId}`);

      const docsPromise = supabase
        .from("crm_documents")
        .select("*")
        .or(orClauses.join(","))
        .order("created_at", { ascending: false });

      const legacyPromise = effectiveLeadId
        ? supabase
            .from("lead_attachments")
            .select("*")
            .eq("lead_id", effectiveLeadId)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null });

      const [docsRes, legacyRes] = await Promise.all([docsPromise, legacyPromise]);
      if (docsRes.error) throw docsRes.error;

      const unified: UnifiedDocumentItem[] = ((docsRes.data || []) as CrmDocumentRow[]).map((doc) => ({
        id: doc.id,
        file_name: doc.file_name,
        file_size: doc.file_size,
        mime_type: doc.mime_type,
        category: doc.category,
        storage_provider: doc.storage_provider,
        storage_path: doc.storage_path,
        drive_file_id: doc.drive_file_id,
        drive_folder_path: doc.drive_folder_path,
        drive_web_view_link: doc.drive_web_view_link,
        created_at: doc.created_at,
      }));

      const seenPaths = new Set(unified.map((d) => d.storage_path));
      for (const att of legacyRes.data || []) {
        if (!seenPaths.has(att.file_path)) {
          unified.push({
            id: att.id,
            file_name: att.file_name,
            file_size: att.file_size,
            mime_type: att.mime_type || "application/pdf",
            category: "general",
            storage_provider: att.file_path.startsWith("r2:") ? "r2" : "supabase",
            storage_path: att.file_path,
            drive_file_id: null,
            drive_folder_path: null,
            drive_web_view_link: null,
            created_at: att.created_at,
            isLegacyLeadAttachment: true,
          });
        }
      }

      return unified.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
  });

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (filterCategory !== "all" && doc.category !== filterCategory) return false;
      if (q && !doc.file_name.toLowerCase().includes(q) && !(doc.drive_folder_path || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [documents, filterCategory, searchQuery]);

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (files.length === 0) throw new Error("No files selected");
      const uploadedDocs: CrmDocumentRow[] = [];
      let driveCount = 0;

      for (const file of files) {
        const doc = await uploadCrmDocument({
          file,
          entityType,
          entityId,
          entityName,
          leadId: effectiveLeadId,
          clientId: effectiveClientId,
          taskId: effectiveTaskId,
          invoiceId: effectiveInvoiceId,
          category: selectedCategory,
          status,
          priority,
          tags,
          uploadedBy: profile?.id || null,
          driveStatus,
        });
        uploadedDocs.push(doc);
        if (doc.storage_provider === "google_drive") driveCount += 1;
      }

      logActivity({
        entity: entityType === "meeting" ? "lead" : entityType,
        entityId,
        action: "document_uploaded",
        metadata: {
          name: entityName,
          category: selectedCategory,
          files: uploadedDocs.map((d) => d.file_name),
          storage: driveCount > 0 ? "google_drive" : "fallback",
        },
      });

      return { uploadedDocs, driveCount, folderPath: destinationPreview.folderPath };
    },
    onSuccess: ({ uploadedDocs, driveCount, folderPath }) => {
      queryClient.invalidateQueries({ queryKey: ["crm-documents"] });
      queryClient.invalidateQueries({ queryKey: ["crm-documents-hub"] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments"] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments-counts"] });
      setUndoState({ docs: uploadedDocs, secondsLeft: 5 });
      toast({
        title: `${uploadedDocs.length} document${uploadedDocs.length > 1 ? "s" : ""} uploaded`,
        description:
          driveCount > 0
            ? `Saved in Google Drive → ${folderPath}. Undo available for 5s.`
            : "Attached to CRM storage. Undo available for 5s.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Document upload failed", description: err.message, variant: "destructive" });
    },
  });

  const undoMutation = useMutation({
    mutationFn: async (docsToUndo: CrmDocumentRow[]) => {
      for (const doc of docsToUndo) {
        await deleteCrmDocument(doc);
      }
      logActivity({
        entity: entityType === "meeting" ? "lead" : entityType,
        entityId,
        action: "document_upload_undone",
        metadata: { name: entityName, files: docsToUndo.map((d) => d.file_name) },
      });
    },
    onSuccess: () => {
      setUndoState(null);
      queryClient.invalidateQueries({ queryKey: ["crm-documents"] });
      queryClient.invalidateQueries({ queryKey: ["crm-documents-hub"] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments"] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments-counts"] });
      toast({ title: "Upload undone" });
    },
    onError: (err: Error) => {
      toast({ title: "Could not undo upload", description: err.message, variant: "destructive" });
    },
  });

  const handleView = async (doc: UnifiedDocumentItem) => {
    setOpeningId(doc.id);
    try {
      const resolved = await resolveDocumentViewUrl(doc);
      setPreviewDoc({
        fileName: doc.file_name,
        url: resolved.url,
        mimeType: resolved.mimeType,
        isObjectUrl: resolved.isObjectUrl,
      });
    } catch (err: any) {
      toast({ title: "Could not open document", description: err.message, variant: "destructive" });
    } finally {
      setOpeningId(null);
    }
  };

  const handleSelectedFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    uploadMutation.mutate(files);
  };

  return (
    <div className={cn(!compact && "rounded-xl border border-border bg-card p-5 space-y-3", compact && "space-y-3")}>
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-primary" />
          <h3 className={cn(
            "font-mono text-[10px] font-medium uppercase tracking-widest text-primary",
            compact && "text-muted-foreground"
          )}>
            {title} ({documents.length})
          </h3>
        </div>
        <div className="flex items-center gap-2">
          {driveStatus.connected && (
            <Badge className="h-5 gap-1 bg-emerald-500/15 text-emerald-500 border border-emerald-500/25 text-[10px] hover:bg-emerald-500/15">
              <HardDrive className="h-3 w-3" /> Google Drive
            </Badge>
          )}
        </div>
      </div>

      {/* 5-second Undo bar immediately after upload */}
      {undoState && undoState.secondsLeft > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <span className="truncate text-amber-700 dark:text-amber-300">
            Uploaded {undoState.docs.length} file{undoState.docs.length > 1 ? "s" : ""}. Undo available for{" "}
            <span className="font-mono font-semibold">{undoState.secondsLeft}s</span>.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1 border-amber-500/50 bg-background px-2.5 text-[11px] text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
            disabled={undoMutation.isPending}
            onClick={() => undoMutation.mutate(undoState.docs)}
          >
            {undoMutation.isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Undo2 className="h-3 w-3" />
            )}
            Undo ({undoState.secondsLeft}s)
          </Button>
        </div>
      )}

      {/* Upload Controls + Category + Destination Preview */}
      {canEdit && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleSelectedFiles(e.dataTransfer.files);
          }}
          className={cn(
            "rounded-lg border border-dashed p-3 transition-colors space-y-2.5",
            dragOver ? "border-primary bg-primary/5" : "border-border/80 bg-muted/20"
          )}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Select
                value={selectedCategory}
                onValueChange={(v) => setSelectedCategory(v as DocumentCategory)}
              >
                <SelectTrigger className="h-8 w-[170px] border-border bg-background text-xs">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  {DOCUMENT_CATEGORY_OPTIONS.map((cat) => (
                    <SelectItem key={cat.value} value={cat.value}>
                      {cat.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="truncate text-[11px] text-muted-foreground" title={destinationPreview.folderPath}>
                <FolderOpen className="mr-1 inline h-3 w-3 text-primary" />
                {destinationPreview.folderPath}
              </span>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_DOCUMENT_TYPES}
                multiple
                className="hidden"
                onChange={(e) => {
                  handleSelectedFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1.5 px-3 text-xs w-full sm:w-auto"
                disabled={uploadMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                Upload Document
              </Button>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Supports PDF, Word, Excel, CSV, TXT, PNG/JPG · Drag & drop or click Upload
          </p>
        </div>
      )}

      {/* Search / Category filter when documents exist */}
      {documents.length > 1 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter documents..."
              className="h-8 border-border bg-muted/20 pl-8 text-xs"
            />
          </div>
          <Select value={filterCategory} onValueChange={setFilterCategory}>
            <SelectTrigger className="h-8 w-full sm:w-[155px] border-border bg-muted/20 text-xs">
              <SelectValue placeholder="All Categories" />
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
        </div>
      )}

      {/* Documents List */}
      <div className="space-y-2">
        {isLoading ? (
          <div className="h-12 animate-pulse rounded-lg bg-muted/40" />
        ) : filteredDocuments.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {documents.length === 0 ? "No documents attached yet." : "No documents match the current filter."}
          </p>
        ) : (
          filteredDocuments.map((doc) => {
            const storageBadge = providerBadgeLabel(doc.storage_provider);
            return (
              <div
                key={doc.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileText className="h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">{doc.file_name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                        {getCategoryLabel(doc.category)}
                      </span>
                      <span className={cn("rounded border px-1.5 py-0.5", storageBadge.className)}>
                        {storageBadge.label}
                      </span>
                      {doc.file_size ? <span>{formatFileSize(doc.file_size)}</span> : null}
                      <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                    </div>
                    {doc.drive_folder_path && (
                      <p className="mt-0.5 truncate text-[10px] text-muted-foreground/80">
                        {doc.drive_folder_path}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 px-2.5 text-[11px] text-foreground hover:border-primary/50 hover:text-primary"
                    title="View Document (Read-only)"
                    disabled={openingId === doc.id}
                    onClick={() => handleView(doc)}
                  >
                    {openingId === doc.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    View
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* In-App View-Only Document Preview Modal (no download button) */}
      <Dialog open={!!previewDoc} onOpenChange={(open) => { if (!open) closePreview(); }}>
        <DialogContent className="max-w-4xl w-[95vw] h-[85vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="border-b border-border px-4 py-3 pr-10">
            <DialogTitle className="flex items-center gap-2 truncate text-sm font-medium">
              <FileText className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">{previewDoc?.fileName}</span>
              <span className="ml-2 shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                View Only
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 bg-muted/30 flex items-center justify-center overflow-auto">
            {previewDoc && previewDoc.mimeType.startsWith("image/") ? (
              <img
                src={previewDoc.url}
                alt={previewDoc.fileName}
                draggable={false}
                onContextMenu={(e) => e.preventDefault()}
                className="max-h-full max-w-full object-contain select-none p-3"
              />
            ) : previewDoc ? (
              <iframe
                src={
                  previewDoc.mimeType === "application/pdf" || /\.pdf$/i.test(previewDoc.fileName)
                    ? `${previewDoc.url}#toolbar=0&navpanes=0`
                    : previewDoc.url
                }
                title={previewDoc.fileName}
                className="h-full w-full border-0 bg-white"
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
