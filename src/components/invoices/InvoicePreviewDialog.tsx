import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { invokeSupabaseFunction } from "@/lib/supabase-function-fallback";
import { logActivity } from "@/hooks/useActivityLog";
import { useToast } from "@/hooks/use-toast";
import {
  type AgencyBillingProfile,
  type InvoiceRecordInput,
  type InvoiceTemplateStyle,
  INVOICE_TEMPLATE_OPTIONS,
  buildInvoiceRenderData,
  loadAgencyBillingProfile,
  loadSavedInvoiceTemplate,
  renderInvoiceDocumentHtml,
  saveAgencyBillingProfile,
  saveInvoiceTemplatePreference,
} from "@/lib/invoice-template";
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mail,
  Printer,
  Send,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EntityDocuments } from "@/components/documents/EntityDocuments";

interface InvoicePreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: InvoiceRecordInput | null;
  templateNames: string[];
  canSend: boolean;
  initialFocusSend?: boolean;
  onSent?: () => void;
}

export function InvoicePreviewDialog({
  open,
  onOpenChange,
  invoice,
  templateNames,
  canSend,
  initialFocusSend = false,
  onSent,
}: InvoicePreviewDialogProps) {
  const { toast } = useToast();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [style, setStyle] = useState<InvoiceTemplateStyle>(() => loadSavedInvoiceTemplate());
  const [agency, setAgency] = useState<AgencyBillingProfile>(() => loadAgencyBillingProfile());
  const [showCompanyEditor, setShowCompanyEditor] = useState(false);

  const [recipientEmail, setRecipientEmail] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [sending, setSending] = useState(false);
  const [lastDelivery, setLastDelivery] = useState<{ to: string; emailId?: string | null; from?: string } | null>(null);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  useEffect(() => {
    if (invoice && open) {
      setRecipientEmail(invoice.clients?.email || "");
      setEmailSubject(`Invoice ${invoice.invoice_number} — ${agency.agencyName}`);
      setLastDelivery(null);
      setDeliveryError(null);
    }
  }, [invoice, open, agency.agencyName]);

  const invoiceData = useMemo(() => {
    if (!invoice) return null;
    return buildInvoiceRenderData(invoice, templateNames, agency);
  }, [invoice, templateNames, agency]);

  const previewHtml = useMemo(() => {
    if (!invoiceData) return "";
    return renderInvoiceDocumentHtml(invoiceData, style, { forEmail: false });
  }, [invoiceData, style]);

  const emailHtml = useMemo(() => {
    if (!invoiceData) return "";
    return renderInvoiceDocumentHtml(invoiceData, style, { forEmail: true });
  }, [invoiceData, style]);

  if (!invoice || !invoiceData) return null;

  const handleStyleChange = (next: InvoiceTemplateStyle) => {
    setStyle(next);
    saveInvoiceTemplatePreference(next);
  };

  const handlePrint = () => {
    const iframeWindow = iframeRef.current?.contentWindow;
    if (iframeWindow) {
      iframeWindow.focus();
      iframeWindow.print();
      return;
    }

    const printWin = window.open("", "_blank", "width=900,height=980");
    if (!printWin) {
      toast({
        title: "Popup blocked",
        description: "Please allow popups for this site to open the print dialog.",
        variant: "destructive",
      });
      return;
    }
    printWin.document.open();
    printWin.document.write(previewHtml);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => printWin.print(), 250);
  };

  const handleSendInvoice = async () => {
    const trimmedTo = recipientEmail.trim();
    if (!trimmedTo || !trimmedTo.includes("@")) {
      setDeliveryError("Valid client email address is required before sending.");
      return;
    }

    setSending(true);
    setDeliveryError(null);
    setLastDelivery(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error("Please sign in again before sending invoices.");
      }

      const payload = {
        invoiceId: invoice.id,
        toEmail: trimmedTo,
        subject: emailSubject.trim() || `Invoice ${invoice.invoice_number} — ${agency.agencyName}`,
        html: emailHtml,
        invoiceNumber: invoice.invoice_number,
      };

      let result: { to?: string; emailId?: string | null; from?: string } | null = null;

      const apiResp = await fetch("/api/send-invoice", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      });

      const contentType = apiResp.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const json = await apiResp.json();
        if (!apiResp.ok) {
          throw new Error(json?.error || "Email delivery failed");
        }
        result = json;
      } else {
        // Fallback when running `vite dev` locally without Worker /api runtime
        const fnResp = await invokeSupabaseFunction("send-invoice", payload);
        if (fnResp.missing || !fnResp.data) {
          throw new Error(
            "Local dev server does not run /api/send-invoice. Test email delivery on the live Cloudflare Workers deployment."
          );
        }
        result = fnResp.data;
      }

      logActivity({
        entity: "invoice",
        entityId: invoice.id,
        action: "email_sent",
        metadata: {
          invoice: invoice.invoice_number,
          to: result?.to || trimmedTo,
          template: style,
          emailId: result?.emailId || null,
        },
      });

      setLastDelivery({
        to: result?.to || trimmedTo,
        emailId: result?.emailId || null,
        from: result?.from,
      });

      toast({
        title: "Invoice sent via Resend",
        description: `Delivered to ${result?.to || trimmedTo}`,
      });
      onSent?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send invoice email";
      setDeliveryError(msg);
      toast({
        title: "Invoice email failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[94vh] flex-col overflow-hidden border-border bg-card p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-border px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="font-display text-lg">
                Invoice Preview — {invoice.invoice_number}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Switch templates, print/save a crisp A4 PDF, or email directly to the client via Resend.
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={handlePrint}>
                <Printer className="h-4 w-4" /> Print / Save PDF
              </Button>
            </div>
          </div>

          {/* Template selector + Agency details toggle */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {INVOICE_TEMPLATE_OPTIONS.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleStyleChange(tpl.id)}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-left text-xs transition-all",
                    style === tpl.id
                      ? "border-primary bg-primary/15 font-semibold text-primary"
                      : "border-border bg-muted/20 text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                  )}
                  title={tpl.description}
                >
                  {tpl.name}
                </button>
              ))}
            </div>

            {canSend && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs text-muted-foreground"
                onClick={() => setShowCompanyEditor((prev) => !prev)}
              >
                <Building2 className="h-3.5 w-3.5" />
                Company &amp; Bank Info
                {showCompanyEditor ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Editable Company / Bank Info */}
          {showCompanyEditor && canSend && (
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">Agency Header &amp; Payment Details</p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 text-xs"
                  onClick={() => {
                    saveAgencyBillingProfile(agency);
                    toast({ title: "Company details saved for invoices" });
                    setShowCompanyEditor(false);
                  }}
                >
                  Save Details
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Agency Name</label>
                  <Input
                    value={agency.agencyName}
                    onChange={(e) => setAgency({ ...agency, agencyName: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Contact Email</label>
                  <Input
                    value={agency.email}
                    onChange={(e) => setAgency({ ...agency, email: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Phone / GSTIN</label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      placeholder="Phone"
                      value={agency.phone}
                      onChange={(e) => setAgency({ ...agency, phone: e.target.value })}
                      className="h-8 text-xs"
                    />
                    <Input
                      placeholder="GSTIN"
                      value={agency.gstin}
                      onChange={(e) => setAgency({ ...agency, gstin: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Office Address</label>
                  <Textarea
                    rows={2}
                    placeholder="Street, City, State, PIN"
                    value={agency.address}
                    onChange={(e) => setAgency({ ...agency, address: e.target.value })}
                    className="text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Bank / UPI Details</label>
                  <div className="space-y-1.5">
                    <Textarea
                      rows={2}
                      placeholder="Account Name, Bank, A/C No, IFSC"
                      value={agency.bankDetails}
                      onChange={(e) => setAgency({ ...agency, bankDetails: e.target.value })}
                      className="text-xs"
                    />
                    <Input
                      placeholder="UPI ID (e.g. adruva@okaxis)"
                      value={agency.upiId}
                      onChange={(e) => setAgency({ ...agency, upiId: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Send via Resend Bar */}
          {canSend && (
            <div
              className={cn(
                "rounded-xl border p-4 space-y-3",
                initialFocusSend ? "border-primary/50 bg-primary/5" : "border-border bg-muted/15"
              )}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Mail className="h-4 w-4 text-primary" />
                Send Invoice via Resend Email
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-4">
                  <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Recipient (Client Email)
                  </label>
                  <Input
                    type="email"
                    placeholder="client@company.com"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Email Subject
                  </label>
                  <Input
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <Button
                    type="button"
                    className="h-9 w-full gap-1.5"
                    disabled={sending}
                    onClick={handleSendInvoice}
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    {sending ? "Sending..." : "Send Email"}
                  </Button>
                </div>
              </div>

              {lastDelivery && (
                <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-xs text-success">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Sent to <strong>{lastDelivery.to}</strong>
                    {lastDelivery.from ? ` from ${lastDelivery.from}` : ""}
                    {lastDelivery.emailId ? ` (Resend ID: ${lastDelivery.emailId})` : ""}
                  </span>
                </div>
              )}

              {deliveryError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {deliveryError}
                </div>
              )}
            </div>
          )}

          {/* Crisp A4 Print Preview */}
          <div className="overflow-hidden rounded-xl border border-border bg-slate-100">
            <iframe
              ref={iframeRef}
              title={`Invoice ${invoice.invoice_number}`}
              srcDoc={previewHtml}
              className="h-[560px] w-full border-0 bg-white"
            />
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <EntityDocuments
              entityType="invoice"
              entityId={invoice.id}
              entityName={invoice.invoice_number}
              clientId={(invoice as any).client_id || null}
              status={(invoice as any).payment_status || invoice.status}
              canEdit={canSend}
              compact
              title="Signed Invoice PDFs & Receipts"
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
