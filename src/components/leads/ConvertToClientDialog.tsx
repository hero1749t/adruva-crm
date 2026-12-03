import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { logActivity } from "@/hooks/useActivityLog";
import { notifyClientCreated } from "@/lib/email-notifications";
import { Loader2, UserCheck } from "lucide-react";

interface ConvertLeadInput {
  id: string;
  name: string;
  company_name?: string | null;
  email: string;
  phone: string;
  assigned_to?: string | null;
  website_url?: string | null;
  public_trigger?: string | null;
  observations?: string | null;
  primary_offer?: string | null;
  meeting_at?: string | null;
  source?: string | null;
  business_type?: string | null;
  service_interest?: string[] | null;
  profiles?: { name?: string } | null;
}

interface ConvertToClientDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: ConvertLeadInput | null;
  attachedPdfNames: string[];
  onConverted: () => void;
}

export function ConvertToClientDialog({
  open,
  onOpenChange,
  lead,
  attachedPdfNames,
  onConverted,
}: ConvertToClientDialogProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const [decisionMakerRole, setDecisionMakerRole] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [publicTrigger, setPublicTrigger] = useState("");
  const [buyerPainQuote, setBuyerPainQuote] = useState("");
  const [offerBundle, setOfferBundle] = useState("");
  const [planName, setPlanName] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");

  useEffect(() => {
    if (lead && open) {
      setDecisionMakerRole(`${lead.name} (Decision Maker)`);
      setWebsiteUrl(lead.website_url || "");
      setPublicTrigger(lead.public_trigger || "");
      setBuyerPainQuote(lead.observations || "");
      setOfferBundle(lead.primary_offer || "");
      setPlanName(lead.primary_offer || "Retainer");
      setMonthlyPayment("");
    }
  }, [lead, open]);

  if (!lead) return null;

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const handoffDossier = {
        company_and_url: `${lead.company_name || lead.name}${websiteUrl ? ` (${websiteUrl})` : ""}`,
        decision_maker: decisionMakerRole.trim(),
        public_trigger: publicTrigger.trim(),
        buyer_pain_quote: buyerPainQuote.trim(),
        proof_pdfs_sent: attachedPdfNames,
        offer_bundle: offerBundle.trim(),
        confirmed_meeting_at: lead.meeting_at || null,
        deal_id: lead.id,
        assigned_owner: lead.profiles?.name || lead.assigned_to || "Unassigned",
        handed_off_at: new Date().toISOString(),
      };

      const clientPayload = {
        client_name: lead.name,
        company_name: lead.company_name || null,
        email: lead.email,
        phone: lead.phone,
        assigned_manager: lead.assigned_to || null,
        lead_id: lead.id,
        source_lead_id: lead.id,
        plan: planName.trim() || null,
        monthly_payment: monthlyPayment ? Number(monthlyPayment) : null,
        services: lead.service_interest || (offerBundle ? [offerBundle.trim()] : null),
        source: lead.source || null,
        business_type: lead.business_type || null,
        status: "new",
        start_date: new Date().toISOString().split("T")[0],
        handoff_dossier: handoffDossier,
      };

      // Check if already converted
      const { data: existing } = await supabase
        .from("clients")
        .select("id")
        .eq("lead_id", lead.id)
        .maybeSingle();

      if (existing?.id) {
        const { error: updateExistingError } = await supabase
          .from("clients")
          .update(clientPayload as any)
          .eq("id", existing.id);
        if (updateExistingError) throw updateExistingError;
        await supabase
          .from("leads")
          .update({ converted_client_id: existing.id, status: "lead_won" })
          .eq("id", lead.id);
        toast({ title: "Client handoff dossier saved", description: "Opening client record." });
        onConverted();
        onOpenChange(false);
        navigate(`/clients/${existing.id}`);
        return;
      }

      const { data: created, error: insertError } = await supabase
        .from("clients")
        .insert(clientPayload as any)
        .select("id")
        .single();

      if (insertError) throw insertError;

      await supabase
        .from("leads")
        .update({ converted_client_id: created.id, status: "lead_won" })
        .eq("id", lead.id);

      await supabase.from("lead_activities").insert({
        lead_id: lead.id,
        type: "funnel",
        content: `Converted to Client (${lead.name})`,
        metadata: { clientId: created.id },
      });

      logActivity({
        entity: "client",
        entityId: created.id,
        action: "created_from_meeting_handoff",
        metadata: { leadId: lead.id, name: lead.name, pdfCount: attachedPdfNames.length },
      });

      notifyClientCreated({
        clientName: lead.name,
        companyName: lead.company_name,
        assignedManager: lead.profiles?.name || undefined,
      });

      toast({ title: "Client created with 8-Point Handoff Dossier" });
      onConverted();
      onOpenChange(false);
      navigate(`/clients/${created.id}`);
    } catch (err: any) {
      toast({ title: "Conversion failed", description: err.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-card sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <UserCheck className="h-5 w-5 text-success" />
            Convert to Client — 8-Point Delivery Handoff
          </DialogTitle>
          <DialogDescription>
            Confirm the 8-point handoff dossier for <span className="font-medium text-foreground">{lead.name}</span>. All {attachedPdfNames.length} attached PDF(s) stay linked to this deal.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConvert} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                1. Website URL
              </label>
              <Input value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://..." className="h-9 border-border bg-muted/30 text-sm" />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                2. Decision Maker & Role
              </label>
              <Input value={decisionMakerRole} onChange={(e) => setDecisionMakerRole(e.target.value)} className="h-9 border-border bg-muted/30 text-sm" required />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                3. Public Trigger
              </label>
              <Input value={publicTrigger} onChange={(e) => setPublicTrigger(e.target.value)} placeholder="Launch, expansion, site issue..." className="h-9 border-border bg-muted/30 text-sm" />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                6. Offer Bundle
              </label>
              <Input value={offerBundle} onChange={(e) => setOfferBundle(e.target.value)} placeholder="SV-01 / SV-06 / OG-01..." className="h-9 border-border bg-muted/30 text-sm" />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Plan Name
              </label>
              <Input value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Business Hero / Retainer" className="h-9 border-border bg-muted/30 text-sm" />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Monthly Payment (INR)
              </label>
              <Input type="number" min={0} value={monthlyPayment} onChange={(e) => setMonthlyPayment(e.target.value)} placeholder="e.g. 45000" className="h-9 border-border bg-muted/30 text-sm" />
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              4. Buyer Pain Quote & Observations
            </label>
            <Textarea
              value={buyerPainQuote}
              onChange={(e) => setBuyerPainQuote(e.target.value)}
              placeholder="Buyer's exact pain points confirmed during discovery..."
              className="min-h-[72px] border-border bg-muted/30 text-sm"
            />
          </div>

          <div className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            <div><strong className="text-foreground">5. Proof PDFs:</strong> {attachedPdfNames.length > 0 ? attachedPdfNames.join(", ") : "None attached"}</div>
            <div><strong className="text-foreground">7. Meeting Date:</strong> {lead.meeting_at ? new Date(lead.meeting_at).toLocaleString() : "Not scheduled"}</div>
            <div><strong className="text-foreground">8. Owner & Deal ID:</strong> {lead.profiles?.name || "Unassigned"} · {lead.id.slice(0, 8)}</div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="bg-success text-white hover:bg-success/90">
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Client & Handoff
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
