import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type CrmDocumentRow = Database["public"]["Tables"]["crm_documents"]["Row"];

export type DocumentEntityType = "lead" | "meeting" | "client" | "task" | "invoice" | "general";

export type DocumentCategory =
  | "proposal"
  | "contract"
  | "invoice"
  | "audit"
  | "meeting_notes"
  | "outreach_evidence"
  | "response_evidence"
  | "asset"
  | "general";

export type FolderStrategy =
  | "module_entity"
  | "module_entity_category"
  | "category_entity"
  | "status_entity";

export interface DriveStatusInfo {
  connected: boolean;
  isActive: boolean;
  email: string | null;
  hasClientCredentials: boolean;
  clientIdConfigured: boolean;
  rootFolderId: string | null;
  rootFolderName: string;
  rootFolderUrl: string | null;
  folderStrategy: FolderStrategy;
  autoRename: boolean;
  moduleFolders: Record<DocumentEntityType, string>;
  connectedAt: string | null;
  workerAvailable: boolean;
}

export const DEFAULT_MODULE_FOLDERS: Record<DocumentEntityType, string> = {
  lead: "Leads",
  meeting: "Meetings",
  client: "Clients",
  task: "Tasks",
  invoice: "Invoices",
  general: "General",
};

export const DOCUMENT_ENTITY_LABELS: Record<DocumentEntityType, string> = {
  lead: "Leads",
  meeting: "Meetings",
  client: "Clients",
  task: "Tasks",
  invoice: "Invoices",
  general: "General",
};

export const DOCUMENT_CATEGORY_OPTIONS: Array<{ value: DocumentCategory; label: string; folder: string }> = [
  { value: "proposal", label: "Proposal", folder: "Proposals" },
  { value: "contract", label: "Contract / Agreement", folder: "Contracts" },
  { value: "invoice", label: "Invoice / Receipt", folder: "Invoices" },
  { value: "audit", label: "Audit / Report", folder: "Audits & Reports" },
  { value: "meeting_notes", label: "Meeting Notes", folder: "Meeting Notes" },
  { value: "outreach_evidence", label: "Outreach Evidence", folder: "Outreach Evidence" },
  { value: "response_evidence", label: "Response Evidence", folder: "Response Evidence" },
  { value: "asset", label: "Brief / Asset", folder: "Assets & Briefs" },
  { value: "general", label: "General", folder: "General" },
];

export const FOLDER_STRATEGY_OPTIONS: Array<{ value: FolderStrategy; label: string; example: string }> = [
  {
    value: "module_entity",
    label: "Root / Module / Entity Name (Recommended)",
    example: "Adruva CRM Documents / Leads / Ismail Al Hammadi",
  },
  {
    value: "module_entity_category",
    label: "Root / Module / Entity Name / Category",
    example: "Adruva CRM Documents / Leads / Ismail Al Hammadi / Proposals",
  },
  {
    value: "category_entity",
    label: "Root / Category / Entity Name",
    example: "Adruva CRM Documents / Proposals / Ismail Al Hammadi",
  },
  {
    value: "status_entity",
    label: "Root / Module / Status / Entity Name",
    example: "Adruva CRM Documents / Leads / New Lead / Ismail Al Hammadi",
  },
];

export const ACCEPTED_DOCUMENT_TYPES =
  "application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,image/png,image/jpeg,image/webp";

export const DEFAULT_DRIVE_STATUS: DriveStatusInfo = {
  connected: false,
  isActive: false,
  email: null,
  hasClientCredentials: false,
  clientIdConfigured: false,
  rootFolderId: null,
  rootFolderName: "Adruva CRM Documents",
  rootFolderUrl: null,
  folderStrategy: "module_entity",
  autoRename: true,
  moduleFolders: { ...DEFAULT_MODULE_FOLDERS },
  connectedAt: null,
  workerAvailable: false,
};

export function getCategoryLabel(category: string): string {
  return DOCUMENT_CATEGORY_OPTIONS.find((c) => c.value === category)?.label || category || "General";
}

export function getCategoryFolderName(category: string): string {
  return DOCUMENT_CATEGORY_OPTIONS.find((c) => c.value === category)?.folder || "General";
}

export function sanitizeDriveSegment(value: string | null | undefined, fallback = "General"): string {
  const cleaned = String(value || "")
    .replace(/[\\/\r\n\0<>:"|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return cleaned || fallback;
}

function formatStatusLabel(status?: string | null): string {
  const raw = String(status || "").trim();
  if (!raw) return "Uncategorized";
  return raw
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

/** Preview the exact Drive folder path and auto-renamed filename before uploading. */
export function computeDriveDestinationPreview(
  driveStatus: Pick<DriveStatusInfo, "rootFolderName" | "folderStrategy" | "autoRename" | "moduleFolders">,
  params: {
    entityType: DocumentEntityType;
    entityName?: string | null;
    category?: DocumentCategory | string;
    status?: string | null;
    priority?: string | null;
    customFolderPath?: string | null;
    originalFileName?: string;
  }
): { folderPath: string; fileName: string; segments: string[] } {
  const rootName = sanitizeDriveSegment(driveStatus.rootFolderName, "Adruva CRM Documents");
  const category = String(params.category || "general");
  const entitySegment = params.entityName ? sanitizeDriveSegment(params.entityName, "") : "";
  const moduleFolder = sanitizeDriveSegment(
    driveStatus.moduleFolders?.[params.entityType] || DEFAULT_MODULE_FOLDERS[params.entityType] || "General"
  );
  const categoryFolder = sanitizeDriveSegment(getCategoryFolderName(category));
  const statusFolder = params.status ? formatStatusLabel(params.status) : "";
  const priorityFolder = params.priority ? sanitizeDriveSegment(params.priority.toUpperCase(), "") : "";

  let segments: string[] = [];
  if (params.customFolderPath && params.customFolderPath.trim()) {
    segments = params.customFolderPath
      .split("/")
      .map((s) => sanitizeDriveSegment(s, ""))
      .filter(Boolean);
  }
  if (segments.length === 0) {
    if (driveStatus.folderStrategy === "module_entity_category") {
      segments = [moduleFolder, entitySegment || "Unlinked", categoryFolder];
    } else if (driveStatus.folderStrategy === "category_entity") {
      segments = [categoryFolder, entitySegment || moduleFolder];
    } else if (driveStatus.folderStrategy === "status_entity") {
      segments = [moduleFolder, statusFolder || priorityFolder || "Active", entitySegment || "Unlinked"];
    } else {
      segments = entitySegment ? [moduleFolder, entitySegment] : [moduleFolder];
    }
  }
  const cleanSegments = segments.filter(Boolean);

  const orig = String(params.originalFileName || "document.pdf").replace(/[\\/\r\n\0<>:"|?*]+/g, "_").trim() || "document.pdf";
  let fileName = orig;
  if (driveStatus.autoRename) {
    const dotIdx = orig.lastIndexOf(".");
    const baseName = dotIdx > 0 ? orig.slice(0, dotIdx) : orig;
    const ext = dotIdx > 0 ? orig.slice(dotIdx) : "";
    const datePart = new Date().toISOString().slice(0, 10);
    const entityPart = params.entityName ? sanitizeDriveSegment(params.entityName, "").replace(/\s+/g, "_") : "";
    const catPart = sanitizeDriveSegment(category, "general").replace(/\s+/g, "_");
    const prefix = [entityPart, catPart, datePart].filter(Boolean).join("_");
    if (prefix && !baseName.startsWith(prefix)) {
      fileName = `${prefix}_${baseName.slice(0, 80)}${ext}`;
    }
  }

  return {
    segments: cleanSegments,
    folderPath: [rootName, ...cleanSegments].join(" / "),
    fileName,
  };
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

/** Query Worker Drive connection & folder rules safely without returning OAuth secrets. */
export async function fetchDriveStatus(): Promise<DriveStatusInfo> {
  const token = await getAccessToken();
  if (!token) return DEFAULT_DRIVE_STATUS;
  try {
    const resp = await fetch("/api/drive/status", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const contentType = resp.headers.get("content-type") || "";
    if (!resp.ok || !contentType.includes("application/json")) {
      return DEFAULT_DRIVE_STATUS;
    }
    const payload = await resp.json();
    return {
      ...DEFAULT_DRIVE_STATUS,
      ...payload,
      moduleFolders: {
        ...DEFAULT_MODULE_FOLDERS,
        ...(payload?.moduleFolders || {}),
      },
      workerAvailable: true,
    };
  } catch {
    return DEFAULT_DRIVE_STATUS;
  }
}

export interface UploadCrmDocumentInput {
  file: File;
  entityType: DocumentEntityType;
  entityId?: string | null;
  entityName?: string | null;
  leadId?: string | null;
  clientId?: string | null;
  taskId?: string | null;
  invoiceId?: string | null;
  category: DocumentCategory;
  status?: string | null;
  priority?: string | null;
  tags?: string[];
  customFolderPath?: string | null;
  uploadedBy?: string | null;
  driveStatus?: DriveStatusInfo;
}

/** Upload file to Google Drive (via Worker), falling back to R2 or Supabase Storage when Drive is disconnected/offline. */
export async function uploadCrmDocument(input: UploadCrmDocumentInput): Promise<CrmDocumentRow> {
  const token = await getAccessToken();
  const statusSnapshot = input.driveStatus || DEFAULT_DRIVE_STATUS;
  const preview = computeDriveDestinationPreview(statusSnapshot, {
    entityType: input.entityType,
    entityName: input.entityName,
    category: input.category,
    status: input.status,
    priority: input.priority,
    customFolderPath: input.customFolderPath,
    originalFileName: input.file.name,
  });

  let uploadedMeta: {
    storageProvider: "google_drive" | "r2" | "supabase";
    storagePath: string;
    fileName: string;
    originalFileName: string;
    mimeType: string;
    fileSize: number | null;
    driveFileId: string | null;
    driveFolderId: string | null;
    driveFolderPath: string | null;
    driveWebViewLink: string | null;
    driveDownloadLink: string | null;
  } | null = null;

  if (token) {
    const formData = new FormData();
    formData.append("file", input.file);
    formData.append("entityType", input.entityType);
    if (input.entityId) formData.append("entityId", input.entityId);
    if (input.entityName) formData.append("entityName", input.entityName);
    formData.append("category", input.category);
    if (input.status) formData.append("status", input.status);
    if (input.priority) formData.append("priority", input.priority);
    if (input.customFolderPath) formData.append("customFolderPath", input.customFolderPath);

    let resp: Response | null = null;
    try {
      resp = await fetch("/api/drive/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
    } catch {
      resp = null;
    }

    if (resp) {
      const contentType = resp.headers.get("content-type") || "";
      if (resp.ok && contentType.includes("application/json")) {
        uploadedMeta = await resp.json();
      } else if (contentType.includes("application/json")) {
        const errPayload = await resp.json().catch(() => ({}));
        if (errPayload?.error && resp.status !== 404 && resp.status !== 503) {
          throw new Error(errPayload.error);
        }
      }
    }
  }

  // Fallback to Supabase Storage (local Vite dev or when Worker R2/Drive is unavailable)
  if (!uploadedMeta) {
    const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "document.pdf";
    const bucket = "crm-documents";
    const folderKey = [input.entityType, input.entityId || "general"].join("/");
    const objectPath = `${folderKey}/${Date.now()}-${safeName}`;
    const { error: storageError } = await supabase.storage
      .from(bucket)
      .upload(objectPath, input.file, {
        contentType: input.file.type || "application/octet-stream",
        upsert: false,
      });

    if (storageError) {
      // Secondary fallback to legacy lead-pdfs bucket for PDFs
      if (input.file.type === "application/pdf" || input.file.name.toLowerCase().endsWith(".pdf")) {
        const leadPath = `${input.leadId || input.entityId || "general"}/${Date.now()}-${safeName}`;
        const { error: legacyErr } = await supabase.storage
          .from("lead-pdfs")
          .upload(leadPath, input.file, { contentType: "application/pdf", upsert: false });
        if (legacyErr) throw legacyErr;
        uploadedMeta = {
          storageProvider: "supabase",
          storagePath: `lead-pdfs:${leadPath}`,
          fileName: preview.fileName,
          originalFileName: input.file.name,
          mimeType: "application/pdf",
          fileSize: input.file.size,
          driveFileId: null,
          driveFolderId: null,
          driveFolderPath: preview.folderPath,
          driveWebViewLink: null,
          driveDownloadLink: null,
        };
      } else {
        throw storageError;
      }
    } else {
      uploadedMeta = {
        storageProvider: "supabase",
        storagePath: `${bucket}:${objectPath}`,
        fileName: preview.fileName,
        originalFileName: input.file.name,
        mimeType: input.file.type || "application/octet-stream",
        fileSize: input.file.size,
        driveFileId: null,
        driveFolderId: null,
        driveFolderPath: preview.folderPath,
        driveWebViewLink: null,
        driveDownloadLink: null,
      };
    }
  }

  const filterTags = Array.from(
    new Set(
      [
        input.category,
        input.status ? `status:${input.status}` : "",
        input.priority ? `priority:${input.priority}` : "",
        ...(input.tags || []),
      ]
        .map((t) => String(t || "").trim())
        .filter(Boolean)
    )
  );

  const { data: inserted, error: dbError } = await supabase
    .from("crm_documents")
    .insert({
      entity_type: input.entityType,
      entity_id: input.entityId || null,
      entity_name: input.entityName || null,
      lead_id: input.leadId || (input.entityType === "lead" || input.entityType === "meeting" ? input.entityId || null : null),
      client_id: input.clientId || (input.entityType === "client" ? input.entityId || null : null),
      task_id: input.taskId || (input.entityType === "task" ? input.entityId || null : null),
      invoice_id: input.invoiceId || (input.entityType === "invoice" ? input.entityId || null : null),
      category: input.category,
      filter_tags: filterTags,
      file_name: uploadedMeta.fileName,
      original_file_name: uploadedMeta.originalFileName,
      mime_type: uploadedMeta.mimeType,
      file_size: uploadedMeta.fileSize,
      storage_provider: uploadedMeta.storageProvider,
      storage_path: uploadedMeta.storagePath,
      drive_file_id: uploadedMeta.driveFileId,
      drive_folder_id: uploadedMeta.driveFolderId,
      drive_folder_path: uploadedMeta.driveFolderPath,
      drive_web_view_link: uploadedMeta.driveWebViewLink,
      drive_download_link: uploadedMeta.driveDownloadLink,
      uploaded_by: input.uploadedBy || null,
    })
    .select("*")
    .single();

  if (dbError) {
    // Clean up orphaned uploaded object if metadata insert fails
    await removeStoredBinary({
      storage_provider: uploadedMeta.storageProvider,
      storage_path: uploadedMeta.storagePath,
      drive_file_id: uploadedMeta.driveFileId,
    }).catch(() => undefined);
    throw dbError;
  }

  return inserted;
}

async function removeStoredBinary(doc: {
  storage_provider: string;
  storage_path: string;
  drive_file_id?: string | null;
}) {
  const token = await getAccessToken();
  if (doc.storage_provider === "google_drive" || doc.storage_path.startsWith("gdrive:")) {
    const fileId = doc.drive_file_id || doc.storage_path.replace(/^gdrive:/, "");
    if (token && fileId) {
      await fetch(`/api/drive/file?fileId=${encodeURIComponent(fileId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    }
    return;
  }

  if (doc.storage_provider === "r2" || doc.storage_path.startsWith("r2:")) {
    if (token) {
      await fetch(`/api/files?path=${encodeURIComponent(doc.storage_path)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    }
    return;
  }

  const colonIdx = doc.storage_path.indexOf(":");
  if (colonIdx > 0) {
    const bucket = doc.storage_path.slice(0, colonIdx);
    const objectPath = doc.storage_path.slice(colonIdx + 1);
    await supabase.storage.from(bucket).remove([objectPath]);
  } else {
    await supabase.storage.from("lead-pdfs").remove([doc.storage_path]);
  }
}

export async function deleteCrmDocument(doc: {
  id: string;
  storage_provider: string;
  storage_path: string;
  drive_file_id?: string | null;
  isLegacyLeadAttachment?: boolean;
}) {
  await removeStoredBinary(doc).catch(() => undefined);
  if (doc.isLegacyLeadAttachment) {
    const { error } = await supabase.from("lead_attachments").delete().eq("id", doc.id);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("crm_documents").delete().eq("id", doc.id);
  if (error) throw error;
}

export async function resolveDocumentViewUrl(doc: {
  file_name: string;
  mime_type?: string | null;
  storage_provider: string;
  storage_path: string;
  drive_file_id?: string | null;
  drive_web_view_link?: string | null;
}): Promise<{ url: string; mimeType: string; isObjectUrl: boolean }> {
  const inferredMime =
    doc.mime_type ||
    (/\.pdf$/i.test(doc.file_name)
      ? "application/pdf"
      : /\.(png|jpe?g|webp|gif)$/i.test(doc.file_name)
        ? `image/${doc.file_name.split(".").pop()?.toLowerCase().replace("jpg", "jpeg")}`
        : "application/octet-stream");

  if (doc.storage_provider === "google_drive" || doc.storage_path.startsWith("gdrive:")) {
    const token = await getAccessToken();
    if (!token) throw new Error("Please sign in again to view Drive files.");
    const fileId = doc.drive_file_id || doc.storage_path.replace(/^gdrive:/, "");
    const resp = await fetch(
      `/api/drive/file?fileId=${encodeURIComponent(fileId)}&download=0&name=${encodeURIComponent(doc.file_name)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err?.error || "Failed to load file from Google Drive");
    }
    const rawBlob = await resp.blob();
    const typedBlob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: inferredMime });
    return {
      url: URL.createObjectURL(typedBlob),
      mimeType: typedBlob.type || inferredMime,
      isObjectUrl: true,
    };
  }

  if (doc.storage_provider === "r2" || doc.storage_path.startsWith("r2:")) {
    const token = await getAccessToken();
    if (!token) throw new Error("Please sign in again to view files.");
    const resp = await fetch(
      `/api/files/view?path=${encodeURIComponent(doc.storage_path)}&download=0&name=${encodeURIComponent(doc.file_name)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!resp.ok) throw new Error("Failed to fetch file from R2");
    const rawBlob = await resp.blob();
    const typedBlob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: inferredMime });
    return {
      url: URL.createObjectURL(typedBlob),
      mimeType: typedBlob.type || inferredMime,
      isObjectUrl: true,
    };
  }

  const colonIdx = doc.storage_path.indexOf(":");
  const bucket = colonIdx > 0 ? doc.storage_path.slice(0, colonIdx) : "lead-pdfs";
  const objectPath = colonIdx > 0 ? doc.storage_path.slice(colonIdx + 1) : doc.storage_path;
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, 3600);
  if (error || !data?.signedUrl) throw error || new Error("Could not generate file link");
  return {
    url: data.signedUrl,
    mimeType: inferredMime,
    isObjectUrl: false,
  };
}

export async function openOrDownloadCrmDocument(
  doc: {
    file_name: string;
    storage_provider: string;
    storage_path: string;
    drive_file_id?: string | null;
    drive_web_view_link?: string | null;
  },
  options: { download?: boolean; openInDrive?: boolean } = {}
) {
  const { download = false, openInDrive = false } = options;

  if (openInDrive && doc.drive_web_view_link) {
    window.open(doc.drive_web_view_link, "_blank", "noopener,noreferrer");
    return;
  }

  if (doc.storage_provider === "google_drive" || doc.storage_path.startsWith("gdrive:")) {
    const token = await getAccessToken();
    if (!token) throw new Error("Please sign in again to access Drive files.");
    const fileId = doc.drive_file_id || doc.storage_path.replace(/^gdrive:/, "");
    const resp = await fetch(
      `/api/drive/file?fileId=${encodeURIComponent(fileId)}&download=${download ? "1" : "0"}&name=${encodeURIComponent(doc.file_name)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err?.error || "Failed to load file from Google Drive");
    }
    const blob = await resp.blob();
    const blobUrl = URL.createObjectURL(blob);
    if (download) {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = doc.file_name;
      link.click();
    } else {
      window.open(blobUrl, "_blank", "noopener,noreferrer");
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return;
  }

  if (doc.storage_provider === "r2" || doc.storage_path.startsWith("r2:")) {
    const token = await getAccessToken();
    if (!token) throw new Error("Please sign in again to access files.");
    const resp = await fetch(
      `/api/files/view?path=${encodeURIComponent(doc.storage_path)}&download=${download ? "1" : "0"}&name=${encodeURIComponent(doc.file_name)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!resp.ok) throw new Error("Failed to fetch file from R2");
    const blob = await resp.blob();
    const blobUrl = URL.createObjectURL(blob);
    if (download) {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = doc.file_name;
      link.click();
    } else {
      window.open(blobUrl, "_blank", "noopener,noreferrer");
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return;
  }

  const colonIdx = doc.storage_path.indexOf(":");
  const bucket = colonIdx > 0 ? doc.storage_path.slice(0, colonIdx) : "lead-pdfs";
  const objectPath = colonIdx > 0 ? doc.storage_path.slice(colonIdx + 1) : doc.storage_path;
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, 3600, download ? { download: doc.file_name } : undefined);
  if (error || !data?.signedUrl) throw error || new Error("Could not generate file link");
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}
