import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  Check,
  Copy,
  ExternalLink,
  History,
  Link2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  CallSquircleIcon,
  CompanyLogoAvatar,
  DirectorySquircleIcon,
  FacebookSquircleIcon,
  GmailSquircleIcon,
  InstagramSquircleIcon,
  LinkedInSquircleIcon,
  WebsiteSquircleIcon,
  WhatsAppSquircleIcon,
} from "@/components/leads/BrandSquircleIcons";
import {
  buildGmailComposeHref,
  buildTelHref,
  buildWhatsAppHref,
  formatExternalHref,
  isValidEmailAddress,
  parseDirectoryLinks,
  validateAndNormalizePhone,
  type DirectoryLink,
} from "@/lib/contact-validation";
import { cn } from "@/lib/utils";

interface LeadContactCardProps {
  lead: {
    id: string;
    name: string;
    phone: string;
    email: string;
    company_name?: string | null;
    company_logo_url?: string | null;
    website_url?: string | null;
    source_url?: string | null;
    linkedin_url?: string | null;
    instagram_url?: string | null;
    facebook_url?: string | null;
    directory_links?: unknown;
    phone_verified?: boolean;
    phone_verified_by?: string | null;
    phone_verified_at?: string | null;
    phone_change_count?: number;
    email_verified?: boolean;
    email_verified_by?: string | null;
    email_verified_at?: string | null;
    email_change_count?: number;
  };
  canEdit: boolean;
  onSaveLeadFields: (updates: Record<string, unknown>) => Promise<unknown>;
  isSaving?: boolean;
  teamMembers?: Array<{ id: string; name: string }>;
}

interface ContactHistoryRow {
  id: string;
  field_name: "phone" | "email";
  old_value: string | null;
  new_value: string | null;
  revision_number: number;
  changed_by: string | null;
  changed_at: string;
  change_reason: string | null;
  profiles?: { name: string } | null;
}

export function LeadContactCard({
  lead,
  canEdit,
  onSaveLeadFields,
  isSaving = false,
  teamMembers = [],
}: LeadContactCardProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [addingDir, setAddingDir] = useState(false);
  const [dirLabel, setDirLabel] = useState("");
  const [dirUrl, setDirUrl] = useState("");

  const { data: contactHistory = [] } = useQuery({
    queryKey: ["lead-contact-history", lead.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lead_contact_history")
        .select("*, profiles!lead_contact_history_changed_by_fkey(name)")
        .eq("lead_id", lead.id)
        .order("changed_at", { ascending: false });
      if (error) return [];
      return (data || []) as unknown as ContactHistoryRow[];
    },
    enabled: !!lead.id,
  });

  const directoryLinks = parseDirectoryLinks(lead.directory_links);
  const phoneCheck = validateAndNormalizePhone(lead.phone);
  const emailValid = isValidEmailAddress(lead.email);
  const telHref = buildTelHref(lead.phone);
  const waHref = buildWhatsAppHref(lead.phone);

  const resolveMemberName = (userId: string | null | undefined) => {
    if (!userId) return "Team member";
    return teamMembers.find((m) => m.id === userId)?.name || "Team member";
  };

  const handleCopy = async (field: string, val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(field);
      toast({ title: `${field === "phone" ? "Phone" : "Email"} copied` });
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1500);
    } catch {
      toast({ title: "Copy failed", variant: "destructive" });
    }
  };

  const startEdit = (field: string, current: string) => {
    setEditingField(field);
    setEditValue(current || "");
    setChangeReason("");
    setValidationError(null);
  };

  const cancelEdit = () => {
    setEditingField(null);
    setEditValue("");
    setChangeReason("");
    setValidationError(null);
  };

  const commitEdit = async () => {
    if (!editingField) return;
    const trimmed = editValue.trim();

    if (editingField === "phone") {
      const check = validateAndNormalizePhone(trimmed);
      if (!check.valid) {
        setValidationError(check.error || "Invalid phone number.");
        return;
      }
      await onSaveLeadFields({
        phone: check.formatted,
        contact_change_reason: changeReason.trim() || null,
      });
      queryClient.invalidateQueries({ queryKey: ["lead-contact-history", lead.id] });
      queryClient.invalidateQueries({ queryKey: ["lead-activities", lead.id] });
      cancelEdit();
      return;
    }

    if (editingField === "email") {
      if (!isValidEmailAddress(trimmed)) {
        setValidationError("Enter a valid email address (e.g. founder@company.com).");
        return;
      }
      await onSaveLeadFields({
        email: trimmed.toLowerCase(),
        contact_change_reason: changeReason.trim() || null,
      });
      queryClient.invalidateQueries({ queryKey: ["lead-contact-history", lead.id] });
      queryClient.invalidateQueries({ queryKey: ["lead-activities", lead.id] });
      cancelEdit();
      return;
    }

    const urlFields = new Set([
      "website_url",
      "source_url",
      "linkedin_url",
      "instagram_url",
      "facebook_url",
      "company_logo_url",
    ]);
    const finalValue = urlFields.has(editingField) && trimmed ? formatExternalHref(trimmed) : trimmed || null;
    await onSaveLeadFields({ [editingField]: finalValue });
    cancelEdit();
  };

  const toggleVerification = async (field: "phone" | "email") => {
    if (!canEdit) return;
    if (field === "phone") {
      if (!lead.phone_verified && !phoneCheck.valid) {
        toast({
          title: "Fix phone format before verifying",
          description: phoneCheck.error || "Enter a valid 10-digit or E.164 phone number first.",
          variant: "destructive",
        });
        return;
      }
      await onSaveLeadFields({ phone_verified: !lead.phone_verified });
    } else {
      if (!lead.email_verified && !emailValid) {
        toast({
          title: "Fix email format before verifying",
          description: "Enter a valid email address before verifying.",
          variant: "destructive",
        });
        return;
      }
      await onSaveLeadFields({ email_verified: !lead.email_verified });
    }
    queryClient.invalidateQueries({ queryKey: ["lead-activities", lead.id] });
  };

  const handleAddDirectory = async () => {
    const cleanUrl = formatExternalHref(dirUrl);
    if (!cleanUrl) {
      toast({ title: "Enter a directory URL", variant: "destructive" });
      return;
    }
    try {
      new URL(cleanUrl);
    } catch {
      toast({
        title: "Invalid URL",
        description: "Please enter a valid link (e.g. https://g.page/... or clutch.co/...).",
        variant: "destructive",
      });
      return;
    }
    const nextLinks: DirectoryLink[] = [
      ...directoryLinks,
      { label: dirLabel.trim() || "Directory", url: cleanUrl },
    ];
    try {
      await onSaveLeadFields({ directory_links: nextLinks });
      setDirLabel("");
      setDirUrl("");
      setAddingDir(false);
      toast({ title: "Directory link added", description: `${dirLabel.trim() || "Directory"} saved.` });
    } catch (err: any) {
      toast({
        title: "Could not save link",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleRemoveDirectory = async (idx: number) => {
    const nextLinks = directoryLinks.filter((_, i) => i !== idx);
    await onSaveLeadFields({ directory_links: nextLinks });
  };

  const renderContactAuditPopover = (field: "phone" | "email", changeCount: number) => {
    const items = contactHistory.filter((h) => h.field_name === field);
    if (changeCount <= 0 && items.length === 0) return null;

    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-500 hover:bg-amber-500/20"
            title="View contact change history"
          >
            <History className="h-2.5 w-2.5" />
            Changed #{changeCount || items.length}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-3" align="start">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
              {field === "phone" ? "Phone Audit Trail" : "Email Audit Trail"}
            </p>
            <span className="text-[11px] text-muted-foreground">
              {items.length} revision{items.length === 1 ? "" : "s"}
            </span>
          </div>
          {items.length === 0 ? (
            <p className="text-xs text-muted-foreground">No revision details recorded yet.</p>
          ) : (
            <div className="max-h-56 space-y-2.5 overflow-y-auto pr-1">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-muted/25 p-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold text-amber-500">
                      #{item.revision_number} · {item.profiles?.name || resolveMemberName(item.changed_by)}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(item.changed_at).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="mt-1 break-all text-[11px] text-muted-foreground">
                    <span className="line-through">{item.old_value || "—"}</span>
                    <span className="mx-1 text-foreground">→</span>
                    <span className="font-medium text-foreground">{item.new_value || "—"}</span>
                  </p>
                  {item.change_reason && (
                    <p className="mt-1 text-[11px] italic text-primary/90">
                      “{item.change_reason}”
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
    );
  };

  const renderSocialTile = ({
    field,
    label,
    url,
    icon,
  }: {
    field: "linkedin_url" | "instagram_url" | "facebook_url";
    label: string;
    url?: string | null;
    icon: React.ReactNode;
  }) => {
    const cleanHref = url ? formatExternalHref(url) : null;
    return (
      <div className="flex flex-col items-center gap-1">
        <div className="relative group">
          {cleanHref ? (
            <a
              href={cleanHref}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open ${label}: ${cleanHref}`}
              className="block"
            >
              {icon}
            </a>
          ) : (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => canEdit && startEdit(field, "")}
              title={canEdit ? `Add ${label} URL` : `No ${label} URL`}
              className={cn(
                "block opacity-35 transition-opacity",
                canEdit && "cursor-pointer hover:opacity-75"
              )}
            >
              {icon}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => startEdit(field, url || "")}
              title={cleanHref ? `Edit ${label}` : `Add ${label}`}
              className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm opacity-90 hover:border-primary hover:text-primary"
            >
              {cleanHref ? <Pencil className="h-2.5 w-2.5" /> : <Plus className="h-2.5 w-2.5" />}
            </button>
          )}
        </div>
        <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
          Contact Information & Channels
        </h2>
        <CompanyLogoAvatar
          companyName={lead.company_name}
          leadName={lead.name}
          websiteUrl={lead.website_url}
          logoUrl={lead.company_logo_url}
          size="sm"
        />
      </div>

      {/* Authentic App-Style Squircle Action & Social Bar */}
      <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
        <div className="flex flex-wrap items-start gap-3">
          {telHref && (
            <a href={telHref} className="group flex flex-col items-center gap-1" title={`Call ${lead.phone}`}>
              <CallSquircleIcon />
              <span className="text-[10px] font-medium text-muted-foreground">Call</span>
            </a>
          )}
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex flex-col items-center gap-1"
              title={`WhatsApp ${lead.phone}`}
            >
              <WhatsAppSquircleIcon />
              <span className="text-[10px] font-medium text-muted-foreground">WhatsApp</span>
            </a>
          )}
          {lead.email && (
            <a
              href={buildGmailComposeHref(lead.email) || `mailto:${lead.email}`}
              target={buildGmailComposeHref(lead.email) ? "_blank" : undefined}
              rel={buildGmailComposeHref(lead.email) ? "noopener noreferrer" : undefined}
              className="group flex flex-col items-center gap-1"
              title={`Compose email to ${lead.email}`}
            >
              <GmailSquircleIcon />
              <span className="text-[10px] font-medium text-muted-foreground">Email</span>
            </a>
          )}
          <div className="flex flex-col items-center gap-1">
            <div className="relative group">
              {lead.website_url ? (
                <a
                  href={formatExternalHref(lead.website_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={lead.website_url}
                  className="block"
                >
                  <WebsiteSquircleIcon />
                </a>
              ) : (
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => canEdit && startEdit("website_url", "")}
                  className={cn("block opacity-35", canEdit && "hover:opacity-75")}
                >
                  <WebsiteSquircleIcon />
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => startEdit("website_url", lead.website_url || "")}
                  className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:border-primary hover:text-primary"
                >
                  {lead.website_url ? <Pencil className="h-2.5 w-2.5" /> : <Plus className="h-2.5 w-2.5" />}
                </button>
              )}
            </div>
            <span className="text-[10px] font-medium text-muted-foreground">Website</span>
          </div>

          {renderSocialTile({
            field: "linkedin_url",
            label: "LinkedIn",
            url: lead.linkedin_url,
            icon: <LinkedInSquircleIcon />,
          })}
          {renderSocialTile({
            field: "instagram_url",
            label: "Instagram",
            url: lead.instagram_url,
            icon: <InstagramSquircleIcon />,
          })}
          {renderSocialTile({
            field: "facebook_url",
            label: "Facebook",
            url: lead.facebook_url,
            icon: <FacebookSquircleIcon />,
          })}

          {directoryLinks.map((dir, idx) => (
            <div key={`${dir.url}-${idx}`} className="flex flex-col items-center gap-1">
              <div className="relative group">
                <a
                  href={formatExternalHref(dir.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`${dir.label}: ${dir.url}`}
                  className="block"
                >
                  <DirectorySquircleIcon />
                </a>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleRemoveDirectory(idx)}
                    title={`Remove ${dir.label}`}
                    className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-border bg-card text-destructive shadow-sm opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
              <span className="max-w-[54px] truncate text-[10px] font-medium text-muted-foreground">
                {dir.label}
              </span>
            </div>
          ))}
        </div>

        {/* Inline URL editor for quick-bar social/website links */}
        {(editingField === "website_url" ||
          editingField === "linkedin_url" ||
          editingField === "instagram_url" ||
          editingField === "facebook_url" ||
          editingField === "company_logo_url") && (
          <div className="mt-3 space-y-1.5 border-t border-border/60 pt-2.5">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Edit {editingField.replace("_url", "").replace("_", " ")} URL
            </p>
            <div className="flex items-center gap-1.5">
              <Input
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                placeholder="https://..."
                className="h-8 text-xs"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") cancelEdit();
                }}
              />
              <Button size="sm" className="h-8 px-2.5" disabled={isSaving} onClick={commitEdit}>
                <Check className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" className="h-8 px-2" onClick={cancelEdit}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Phone Row (Validated + Copy + Blue Tick + Audit History) */}
      <div className="rounded-lg border border-border/60 bg-muted/10 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            Phone / WhatsApp
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {renderContactAuditPopover("phone", lead.phone_change_count || 0)}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={!canEdit || isSaving}
                  onClick={() => toggleVerification("phone")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors",
                    lead.phone_verified
                      ? "border-[#1D9BF0]/40 bg-[#1D9BF0]/15 text-[#1D9BF0]"
                      : "border-border bg-muted/50 text-muted-foreground hover:border-[#1D9BF0]/40 hover:text-[#1D9BF0]"
                  )}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {lead.phone_verified ? "Verified" : "Verify"}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {lead.phone_verified && lead.phone_verified_at
                  ? `Verified by ${resolveMemberName(lead.phone_verified_by)} on ${new Date(lead.phone_verified_at).toLocaleDateString("en-IN")}`
                  : "Click to mark this phone number verified after confirming with company"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {editingField === "phone" ? (
          <div className="space-y-2">
            <Input
              value={editValue}
              inputMode="tel"
              onChange={(e) => {
                const raw = e.target.value;
                if (/[^0-9+\s\-().]/.test(raw) || raw.slice(1).includes("+")) {
                  setValidationError("Phone number can only contain digits, spaces, '-', '()', and a leading '+'.");
                  return;
                }
                setEditValue(raw);
                setValidationError(null);
              }}
              placeholder="+91 98765 43210"
              className="h-8 text-sm"
              autoFocus
            />
            <Input
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Reason for change (e.g. Receptionist → Decision Maker)"
              className="h-7 text-xs"
            />
            {validationError && (
              <p className="flex items-center gap-1 text-xs text-destructive">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {validationError}
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={isSaving} onClick={commitEdit}>
                <Check className="h-3 w-3" /> Save & Audit
              </Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={cancelEdit}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="text-sm font-medium text-foreground break-all">{lead.phone || "—"}</span>
              {lead.phone_verified && (
                <BadgeCheck className="h-4 w-4 shrink-0 text-[#1D9BF0]" aria-label="Phone Verified" />
              )}
              {lead.phone && !phoneCheck.valid && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  </TooltipTrigger>
                  <TooltipContent>{phoneCheck.error}</TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="flex items-center gap-1">
              {lead.phone && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  onClick={() => handleCopy("phone", lead.phone)}
                  title="Copy phone number"
                >
                  {copiedField === "phone" ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-primary"
                  onClick={() => startEdit("phone", lead.phone)}
                  title="Edit phone number (recorded in audit trail)"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Email Row (Validated + Copy + Blue Tick + Audit History) */}
      <div className="rounded-lg border border-border/60 bg-muted/10 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            Email Address
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {renderContactAuditPopover("email", lead.email_change_count || 0)}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={!canEdit || isSaving}
                  onClick={() => toggleVerification("email")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors",
                    lead.email_verified
                      ? "border-[#1D9BF0]/40 bg-[#1D9BF0]/15 text-[#1D9BF0]"
                      : "border-border bg-muted/50 text-muted-foreground hover:border-[#1D9BF0]/40 hover:text-[#1D9BF0]"
                  )}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {lead.email_verified ? "Verified" : "Verify"}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {lead.email_verified && lead.email_verified_at
                  ? `Verified by ${resolveMemberName(lead.email_verified_by)} on ${new Date(lead.email_verified_at).toLocaleDateString("en-IN")}`
                  : "Click to mark this email verified"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {editingField === "email" ? (
          <div className="space-y-2">
            <Input
              value={editValue}
              onChange={(e) => {
                setEditValue(e.target.value);
                setValidationError(null);
              }}
              placeholder="founder@company.com"
              className="h-8 text-sm"
              autoFocus
            />
            <Input
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Reason for change (e.g. Generic info@ → Direct DM email)"
              className="h-7 text-xs"
            />
            {validationError && (
              <p className="flex items-center gap-1 text-xs text-destructive">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {validationError}
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={isSaving} onClick={commitEdit}>
                <Check className="h-3 w-3" /> Save & Audit
              </Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={cancelEdit}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="text-sm font-medium text-foreground break-all">{lead.email || "—"}</span>
              {lead.email_verified && (
                <BadgeCheck className="h-4 w-4 shrink-0 text-[#1D9BF0]" aria-label="Email Verified" />
              )}
              {lead.email && !emailValid && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  </TooltipTrigger>
                  <TooltipContent>Email format looks invalid or placeholder</TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="flex items-center gap-1">
              {lead.email && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  onClick={() => handleCopy("email", lead.email)}
                  title="Copy email"
                >
                  {copiedField === "email" ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-primary"
                  onClick={() => startEdit("email", lead.email)}
                  title="Edit email (recorded in audit trail)"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Company + Logo + Source + Directories */}
      <div className="space-y-2 pt-1 text-sm">
        <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/30">
          <div className="flex min-w-0 items-center gap-2.5">
            <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Company</p>
              {editingField === "company_name" ? (
                <div className="mt-1 flex items-center gap-1.5">
                  <Input
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="h-7 text-xs"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitEdit();
                      if (e.key === "Escape") cancelEdit();
                    }}
                  />
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-success" onClick={commitEdit}>
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={cancelEdit}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <p className="truncate font-medium text-foreground">{lead.company_name || "—"}</p>
              )}
            </div>
          </div>
          {canEdit && editingField !== "company_name" && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px] text-muted-foreground"
                onClick={() => startEdit("company_logo_url", lead.company_logo_url || "")}
                title="Set custom company logo URL"
              >
                Logo
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-muted-foreground"
                onClick={() => startEdit("company_name", lead.company_name || "")}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/30">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Source URL</p>
              {editingField === "source_url" ? (
                <div className="mt-1 flex items-center gap-1.5">
                  <Input
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="h-7 text-xs"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitEdit();
                      if (e.key === "Escape") cancelEdit();
                    }}
                  />
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-success" onClick={commitEdit}>
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={cancelEdit}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : lead.source_url ? (
                <a
                  href={formatExternalHref(lead.source_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline break-all"
                >
                  <span>{lead.source_url}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">—</p>
              )}
            </div>
          </div>
          {canEdit && editingField !== "source_url" && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground"
              onClick={() => startEdit("source_url", lead.source_url || "")}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        {/* Directory Links list + Add Directory Link */}
        {(directoryLinks.length > 0 || canEdit) && (
          <div className="space-y-2 px-2 pt-1">
            {directoryLinks.length > 0 && (
              <div className="space-y-1">
                {directoryLinks.map((dir, idx) => (
                  <div
                    key={`${dir.url}-${idx}`}
                    className="group flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-1.5 text-xs"
                  >
                    <a
                      href={formatExternalHref(dir.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-2 text-foreground hover:text-primary"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span className="shrink-0 font-semibold">{dir.label}</span>
                      <span className="truncate text-muted-foreground">{dir.url}</span>
                    </a>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleRemoveDirectory(idx)}
                        title={`Remove ${dir.label}`}
                        className="shrink-0 rounded p-0.5 text-muted-foreground opacity-70 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canEdit && (addingDir ? (
              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Add Directory / Listing Link
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <Input
                    value={dirLabel}
                    onChange={(e) => setDirLabel(e.target.value)}
                    placeholder="Label (e.g. GMB, Clutch, Justdial)"
                    className="h-8 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleAddDirectory();
                      }
                    }}
                  />
                  <Input
                    value={dirUrl}
                    onChange={(e) => setDirUrl(e.target.value)}
                    placeholder="https://..."
                    className="h-8 text-xs"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleAddDirectory();
                      }
                      if (e.key === "Escape") setAddingDir(false);
                    }}
                  />
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={isSaving || !dirUrl.trim()} onClick={handleAddDirectory}>
                    Add Link
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setAddingDir(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 text-xs"
                onClick={() => setAddingDir(true)}
              >
                <Plus className="h-3.5 w-3.5" /> Add Directory Link (GMB / Clutch / etc.)
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
