import { EntityDocuments } from "@/components/documents/EntityDocuments";
import type { DocumentEntityType } from "@/lib/drive-documents";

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
  entityType?: DocumentEntityType;
  status?: string | null;
  priority?: string | null;
  tags?: string[];
  title?: string;
}

export function LeadPdfAttachments({
  leadId,
  leadName,
  canEdit = true,
  compact = false,
  entityType = "lead",
  status,
  priority,
  tags,
  title = "PDF & Documents",
}: LeadPdfAttachmentsProps) {
  return (
    <EntityDocuments
      entityType={entityType}
      entityId={leadId}
      entityName={leadName}
      leadId={leadId}
      status={status}
      priority={priority}
      tags={tags}
      canEdit={canEdit}
      compact={compact}
      title={title}
    />
  );
}
