import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { Button } from "@/components/ui/button";
import { FileText, Upload, ExternalLink, Download, Trash2, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LeadAttachment {
  id: string;
  lead_id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  mime_type: string;
  uploaded_by: string | null;
  created_at: string;
}

interface LeadPdfAttachmentsProps {
  leadId: string;
  leadName?: string;
  canEdit?: boolean;
  compact?: boolean;
}

function formatFileSize(bytes: number | null | undefined) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LeadPdfAttachments({
  leadId,
  leadName,
  canEdit = true,
  compact = false,
}: LeadPdfAttachmentsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { toast } = useToast();
  const [openingId, setOpeningId] = useState<string | null>(null);

  const { data: attachments = [], isLoading } = useQuery({
    queryKey: ["lead-attachments", leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lead_attachments")
        .select("*")
        .eq("lead_id", leadId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as LeadAttachment[];
    },
    enabled: !!leadId,
  });

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (files.length === 0) {
        throw new Error("No PDF file selected");
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const uploaded: string[] = [];

      for (const file of files) {
        if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
          throw new Error(`"${file.name}" is not a PDF file`);
        }

        let storedPath = "";
        let uploadedToR2 = false;
        if (accessToken) {
          const formData = new FormData();
          formData.append("leadId", leadId);
          formData.append("file", file);
          try {
            const resp = await fetch("/api/files/upload", {
              method: "POST",
              headers: { Authorization: `Bearer ${accessToken}` },
              body: formData,
            });
            if (resp.ok) {
              const payload = await resp.json();
              if (payload?.path) {
                storedPath = payload.path;
                uploadedToR2 = true;
              }
            }
          } catch {
            // Fall through to Supabase Storage fallback when Worker route is unavailable
          }
        }

        if (!uploadedToR2) {
          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          storedPath = `${leadId}/${Date.now()}-${safeName}`;
          const { error: uploadError } = await supabase.storage
            .from("lead-pdfs")
            .upload(storedPath, file, { contentType: "application/pdf", upsert: false });
          if (uploadError) throw uploadError;
        }

        const { error: dbError } = await supabase.from("lead_attachments").insert({
          lead_id: leadId,
          file_name: file.name,
          file_path: storedPath,
          file_size: file.size,
          mime_type: "application/pdf",
          uploaded_by: profile?.id || null,
        });
        if (dbError) {
          if (storedPath.startsWith("r2:") && accessToken) {
            await fetch(`/api/files?path=${encodeURIComponent(storedPath)}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${accessToken}` },
            }).catch(() => undefined);
          } else {
            await supabase.storage.from("lead-pdfs").remove([storedPath]);
          }
          throw dbError;
        }
        uploaded.push(file.name);
      }
      logActivity({
        entity: "lead",
        entityId: leadId,
        action: "pdf_uploaded",
        metadata: { name: leadName, files: uploaded },
      });
      return uploaded.length;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ["lead-attachments", leadId] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments-counts"] });
      toast({ title: `${count} PDF${count > 1 ? "s" : ""} attached` });
    },
    onError: (err: Error) => {
      toast({ title: "PDF upload failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (att: LeadAttachment) => {
      if (att.file_path.startsWith("r2:")) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (accessToken) {
          await fetch(`/api/files?path=${encodeURIComponent(att.file_path)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
          });
        }
      } else {
        await supabase.storage.from("lead-pdfs").remove([att.file_path]);
      }
      const { error } = await supabase.from("lead_attachments").delete().eq("id", att.id);
      if (error) throw error;
      logActivity({
        entity: "lead",
        entityId: leadId,
        action: "pdf_deleted",
        metadata: { name: leadName, file: att.file_name },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lead-attachments", leadId] });
      queryClient.invalidateQueries({ queryKey: ["lead-attachments-counts"] });
      toast({ title: "PDF removed" });
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const handleOpenOrDownload = async (att: LeadAttachment, download: boolean) => {
    setOpeningId(att.id);
    try {
      if (att.file_path.startsWith("r2:")) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (!accessToken) throw new Error("Please sign in again to access PDFs.");
        const resp = await fetch(
          `/api/files/view?path=${encodeURIComponent(att.file_path)}&download=${download ? "1" : "0"}&name=${encodeURIComponent(att.file_name)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!resp.ok) throw new Error("Failed to fetch PDF from R2");
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        if (download) {
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = att.file_name;
          link.click();
        } else {
          window.open(blobUrl, "_blank", "noopener,noreferrer");
        }
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        return;
      }

      const { data, error } = await supabase.storage
        .from("lead-pdfs")
        .createSignedUrl(att.file_path, 3600, download ? { download: att.file_name } : undefined);
      if (error || !data?.signedUrl) throw error || new Error("Could not generate PDF link");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast({ title: "Could not open PDF", description: err.message, variant: "destructive" });
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <div className={cn(!compact && "rounded-xl border border-border bg-card p-5")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-primary" />
          <h3 className={cn(
            "font-mono text-[10px] font-medium uppercase tracking-widest text-primary",
            compact && "text-muted-foreground"
          )}>
            PDF Documents ({attachments.length})
          </h3>
        </div>
        {canEdit && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  const selectedFiles = Array.from(e.target.files);
                  e.target.value = "";
                  uploadMutation.mutate(selectedFiles);
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              disabled={uploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              Upload PDF
            </Button>
          </>
        )}
      </div>

      <div className="mt-3 space-y-2">
        {isLoading ? (
          <div className="h-10 animate-pulse rounded-lg bg-muted/40" />
        ) : attachments.length === 0 ? (
          <p className="text-xs text-muted-foreground">No PDF files attached yet.</p>
        ) : (
          attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">{att.file_name}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {formatFileSize(att.file_size)}
                    {att.file_size ? " · " : ""}
                    {new Date(att.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-primary"
                  title="Open PDF"
                  disabled={openingId === att.id}
                  onClick={() => handleOpenOrDownload(att, false)}
                >
                  {openingId === att.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  title="Download PDF"
                  disabled={openingId === att.id}
                  onClick={() => handleOpenOrDownload(att, true)}
                >
                  <Download className="h-3.5 w-3.5" />
                </Button>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    title="Delete PDF"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(att)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
