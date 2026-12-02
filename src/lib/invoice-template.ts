import { BRAND } from "@/lib/brand";

export type InvoiceTemplateStyle = "modern_agency" | "executive_minimal" | "classic_corporate";

export interface InvoiceTemplateOption {
  id: InvoiceTemplateStyle;
  name: string;
  description: string;
}

export const INVOICE_TEMPLATE_OPTIONS: InvoiceTemplateOption[] = [
  {
    id: "modern_agency",
    name: "Modern Agency",
    description: "Signature Adruva orange & navy header with clean summary cards",
  },
  {
    id: "executive_minimal",
    name: "Executive Minimal",
    description: "High-contrast monochrome layout with crisp Swiss typography",
  },
  {
    id: "classic_corporate",
    name: "Classic Corporate",
    description: "Structured GST tax-invoice grid with formal signatory block",
  },
];

export interface AgencyBillingProfile {
  agencyName: string;
  tagline: string;
  email: string;
  phone: string;
  address: string;
  gstin: string;
  bankDetails: string;
  upiId: string;
  footerNote: string;
}

const AGENCY_BILLING_STORAGE_KEY = "adruva_invoice_agency_profile_v1";
const TEMPLATE_STYLE_STORAGE_KEY = "adruva_invoice_template_style_v1";

export const DEFAULT_AGENCY_BILLING_PROFILE: AgencyBillingProfile = {
  agencyName: BRAND.fullName,
  tagline: BRAND.tagline,
  email: "adruvaadsagency@gmail.com",
  phone: "",
  address: "",
  gstin: "",
  bankDetails: "",
  upiId: "",
  footerNote: "Thank you for partnering with Adruva Solution. Please remit payment on or before the due date.",
};

export function loadAgencyBillingProfile(): AgencyBillingProfile {
  if (typeof window === "undefined") return DEFAULT_AGENCY_BILLING_PROFILE;
  try {
    const raw = window.localStorage.getItem(AGENCY_BILLING_STORAGE_KEY);
    if (!raw) return DEFAULT_AGENCY_BILLING_PROFILE;
    return { ...DEFAULT_AGENCY_BILLING_PROFILE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_AGENCY_BILLING_PROFILE;
  }
}

export function saveAgencyBillingProfile(profile: AgencyBillingProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AGENCY_BILLING_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadSavedInvoiceTemplate(): InvoiceTemplateStyle {
  if (typeof window === "undefined") return "modern_agency";
  const raw = window.localStorage.getItem(TEMPLATE_STYLE_STORAGE_KEY);
  if (raw === "modern_agency" || raw === "executive_minimal" || raw === "classic_corporate") {
    return raw;
  }
  return "modern_agency";
}

export function saveInvoiceTemplatePreference(style: InvoiceTemplateStyle): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TEMPLATE_STYLE_STORAGE_KEY, style);
  } catch {
    // Ignore storage quota issues
  }
}

export interface InvoiceRecordInput {
  id: string;
  invoice_number: string;
  amount: number;
  tax_amount: number;
  total_amount: number;
  status: string;
  payment_status?: string | null;
  due_date: string;
  next_payment_date?: string | null;
  last_payment_date?: string | null;
  billing_period_start?: string | null;
  billing_period_end?: string | null;
  installment_type?: string | null;
  notes?: string | null;
  created_at?: string | null;
  clients?: {
    client_name?: string | null;
    company_name?: string | null;
    email?: string | null;
    phone?: string | null;
    plan?: string | null;
    services?: string[] | null;
  } | null;
}

export interface NormalizedInvoiceData {
  invoiceNumber: string;
  invoiceId: string;
  issueDate: string;
  dueDate: string;
  nextPaymentDate: string;
  billingPeriod: string;
  installmentLabel: string;
  statusLabel: string;
  paymentStatusLabel: string;
  isPaid: boolean;
  isOverdue: boolean;
  clientName: string;
  companyName: string;
  clientEmail: string;
  clientPhone: string;
  planName: string;
  lineItems: { title: string; subtitle: string; amountFormatted: string }[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  taxRateLabel: string;
  notes: string;
  agency: AgencyBillingProfile;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateDisplay(value?: string | null): string {
  if (!value) return "—";
  const datePart = String(value).slice(0, 10);
  const parts = datePart.split("-");
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return datePart;
}

export function formatINR(value: number): string {
  return `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildInvoiceRenderData(
  invoice: InvoiceRecordInput,
  templateNames: string[],
  agency: AgencyBillingProfile
): NormalizedInvoiceData {
  const subtotal = Number(invoice.amount || 0);
  const taxAmount = Number(invoice.tax_amount || 0);
  const totalAmount = Number(invoice.total_amount ?? subtotal + taxAmount);
  const taxPct = subtotal > 0 && taxAmount > 0 ? Math.round((taxAmount / subtotal) * 1000) / 10 : 0;

  const services = (invoice.clients?.services || []).map((s) => String(s).replaceAll("_", " "));
  const planName = invoice.clients?.plan ? String(invoice.clients.plan).replaceAll("_", " ") : "Retainer";
  const allScopeTags = Array.from(new Set([...services, ...templateNames]));

  const lineItems =
    allScopeTags.length > 0
      ? allScopeTags.map((tag, index) => ({
          title: tag,
          subtitle:
            index === 0
              ? `Plan: ${planName}${invoice.billing_period_start && invoice.billing_period_end ? ` • ${formatDateDisplay(invoice.billing_period_start)} to ${formatDateDisplay(invoice.billing_period_end)}` : ""}`
              : "Included in active service package",
          amountFormatted: index === 0 ? formatINR(subtotal) : "Included",
        }))
      : [
          {
            title: `${planName} Services`,
            subtitle:
              invoice.billing_period_start && invoice.billing_period_end
                ? `Billing Period: ${formatDateDisplay(invoice.billing_period_start)} to ${formatDateDisplay(invoice.billing_period_end)}`
                : "Digital Marketing & Growth Services",
            amountFormatted: formatINR(subtotal),
          },
        ];

  const paymentStatusRaw = (
    invoice.payment_status ||
    (invoice.status === "paid" ? "paid" : invoice.status === "overdue" ? "overdue" : "due")
  ).toLowerCase();

  return {
    invoiceNumber: invoice.invoice_number || "DRAFT",
    invoiceId: invoice.id,
    issueDate: formatDateDisplay(invoice.created_at || new Date().toISOString()),
    dueDate: formatDateDisplay(invoice.due_date),
    nextPaymentDate: formatDateDisplay(invoice.next_payment_date),
    billingPeriod:
      invoice.billing_period_start || invoice.billing_period_end
        ? `${formatDateDisplay(invoice.billing_period_start)} – ${formatDateDisplay(invoice.billing_period_end)}`
        : "Standard Billing Cycle",
    installmentLabel: String(invoice.installment_type || "monthly").replaceAll("_", " "),
    statusLabel: String(invoice.status || "draft").toUpperCase(),
    paymentStatusLabel: paymentStatusRaw.toUpperCase(),
    isPaid: paymentStatusRaw === "paid" || invoice.status === "paid",
    isOverdue: paymentStatusRaw === "overdue" || invoice.status === "overdue",
    clientName: invoice.clients?.client_name || "Valued Client",
    companyName: invoice.clients?.company_name || "",
    clientEmail: invoice.clients?.email || "",
    clientPhone: invoice.clients?.phone || "",
    planName,
    lineItems,
    subtotal,
    taxAmount,
    totalAmount,
    taxRateLabel: taxPct > 0 ? `Tax / GST (${taxPct}%)` : "Tax / GST",
    notes: invoice.notes || "",
    agency,
  };
}

interface Palette {
  pageBg: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  headerBg: string;
  headerText: string;
  headerSub: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  border: string;
}

const PALETTES: Record<InvoiceTemplateStyle, Palette> = {
  modern_agency: {
    pageBg: "#ffffff",
    accent: "#ff6b00",
    accentSoft: "#fff4ec",
    accentText: "#c2410c",
    headerBg: "#0f172a",
    headerText: "#ffffff",
    headerSub: "#cbd5e1",
    tableHeaderBg: "#f8fafc",
    tableHeaderText: "#334155",
    border: "#e2e8f0",
  },
  executive_minimal: {
    pageBg: "#ffffff",
    accent: "#111827",
    accentSoft: "#f3f4f6",
    accentText: "#111827",
    headerBg: "#ffffff",
    headerText: "#111827",
    headerSub: "#6b7280",
    tableHeaderBg: "#111827",
    tableHeaderText: "#ffffff",
    border: "#e5e7eb",
  },
  classic_corporate: {
    pageBg: "#ffffff",
    accent: "#1d4ed8",
    accentSoft: "#eff6ff",
    accentText: "#1e40af",
    headerBg: "#1e3a8a",
    headerText: "#ffffff",
    headerSub: "#dbeafe",
    tableHeaderBg: "#eff6ff",
    tableHeaderText: "#1e3a8a",
    border: "#cbd5e1",
  },
};

export function renderInvoiceDocumentHtml(
  data: NormalizedInvoiceData,
  style: InvoiceTemplateStyle,
  options?: { forEmail?: boolean }
): string {
  const p = PALETTES[style];
  const forEmail = Boolean(options?.forEmail);
  const statusBg = data.isPaid ? "#dcfce7" : data.isOverdue ? "#fee2e2" : p.accentSoft;
  const statusColor = data.isPaid ? "#166534" : data.isOverdue ? "#991b1b" : p.accentText;
  const isMinimal = style === "executive_minimal";

  const rowsHtml = data.lineItems
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:12px 14px;border-bottom:1px solid ${p.border};vertical-align:top;color:#64748b;font-size:12px;width:36px;">${String(idx + 1).padStart(2, "0")}</td>
        <td style="padding:12px 14px;border-bottom:1px solid ${p.border};vertical-align:top;">
          <div style="font-weight:600;color:#0f172a;font-size:13px;">${escapeHtml(item.title)}</div>
          <div style="color:#64748b;font-size:11px;margin-top:3px;">${escapeHtml(item.subtitle)}</div>
        </td>
        <td style="padding:12px 14px;border-bottom:1px solid ${p.border};vertical-align:top;text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;color:#0f172a;font-size:13px;">${escapeHtml(item.amountFormatted)}</td>
      </tr>`
    )
    .join("");

  const paymentMethodsHtml =
    data.agency.bankDetails || data.agency.upiId
      ? `<div style="margin-top:18px;padding:14px 16px;background:#f8fafc;border:1px solid ${p.border};border-radius:8px;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.2px;color:#64748b;font-weight:700;margin-bottom:6px;">Payment Details</div>
          ${data.agency.bankDetails ? `<div style="font-size:12px;color:#1e293b;white-space:pre-line;line-height:1.5;">${escapeHtml(data.agency.bankDetails)}</div>` : ""}
          ${data.agency.upiId ? `<div style="font-size:12px;color:#0f172a;margin-top:4px;"><strong>UPI ID:</strong> <span style="font-family:ui-monospace,Menlo,monospace;">${escapeHtml(data.agency.upiId)}</span></div>` : ""}
        </div>`
      : "";

  const agencyContactParts = [
    data.agency.email ? escapeHtml(data.agency.email) : "",
    data.agency.phone ? escapeHtml(data.agency.phone) : "",
    data.agency.gstin ? `GSTIN: ${escapeHtml(data.agency.gstin)}` : "",
  ].filter(Boolean);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Invoice ${escapeHtml(data.invoiceNumber)} - ${escapeHtml(data.clientName)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${forEmail ? "16px" : "24px"};
      background: ${forEmail ? "#f1f5f9" : "#ffffff"};
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    @media print {
      body { padding: 0; background: #ffffff; }
      .invoice-sheet { box-shadow: none !important; border: none !important; max-width: 100% !important; margin: 0 !important; }
    }
  </style>
</head>
<body>
  <div class="invoice-sheet" style="max-width:760px;margin:0 auto;background:${p.pageBg};border:1px solid ${p.border};border-radius:${forEmail ? "12px" : "10px"};overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
    <div style="height:6px;background:${p.accent};"></div>

    <!-- Header -->
    <div style="padding:26px 30px;background:${p.headerBg};color:${p.headerText};${isMinimal ? `border-bottom:2px solid #111827;` : ""}">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="vertical-align:top;">
            <div style="font-size:22px;font-weight:800;letter-spacing:-0.4px;">${escapeHtml(data.agency.agencyName)}</div>
            <div style="font-size:12px;color:${p.headerSub};margin-top:4px;">${escapeHtml(data.agency.tagline)}</div>
            ${data.agency.address ? `<div style="font-size:11px;color:${p.headerSub};margin-top:6px;white-space:pre-line;">${escapeHtml(data.agency.address)}</div>` : ""}
            ${agencyContactParts.length > 0 ? `<div style="font-size:11px;color:${p.headerSub};margin-top:4px;">${agencyContactParts.join(" &nbsp;|&nbsp; ")}</div>` : ""}
          </td>
          <td style="vertical-align:top;text-align:right;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:2px;color:${p.headerSub};font-weight:700;">${style === "classic_corporate" ? "TAX INVOICE" : "INVOICE"}</div>
            <div style="font-size:20px;font-weight:700;font-family:ui-monospace,Menlo,monospace;margin-top:4px;">${escapeHtml(data.invoiceNumber)}</div>
            <div style="display:inline-block;margin-top:8px;padding:4px 10px;border-radius:999px;background:${statusBg};color:${statusColor};font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">
              ${escapeHtml(data.paymentStatusLabel)}
            </div>
          </td>
        </tr>
      </table>
    </div>

    <!-- Body -->
    <div style="padding:26px 30px;">
      <!-- Bill To & Meta -->
      <table style="width:100%;border-collapse:collapse;margin-bottom:22px;">
        <tr>
          <td style="width:55%;vertical-align:top;padding-right:16px;">
            <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.4px;color:#64748b;font-weight:700;">Bill To</div>
            <div style="font-size:16px;font-weight:700;color:#0f172a;margin-top:6px;">${escapeHtml(data.clientName)}</div>
            ${data.companyName ? `<div style="font-size:13px;font-weight:500;color:#334155;margin-top:2px;">${escapeHtml(data.companyName)}</div>` : ""}
            ${data.clientEmail ? `<div style="font-size:12px;color:#475569;margin-top:4px;">${escapeHtml(data.clientEmail)}</div>` : ""}
            ${data.clientPhone ? `<div style="font-size:12px;color:#475569;margin-top:2px;">${escapeHtml(data.clientPhone)}</div>` : ""}
          </td>
          <td style="width:45%;vertical-align:top;">
            <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid ${p.border};border-radius:8px;">
              <tr>
                <td style="padding:8px 12px;font-size:11px;color:#64748b;border-bottom:1px solid ${p.border};">Issue Date</td>
                <td style="padding:8px 12px;font-size:12px;font-weight:600;color:#0f172a;text-align:right;border-bottom:1px solid ${p.border};">${escapeHtml(data.issueDate)}</td>
              </tr>
              <tr>
                <td style="padding:8px 12px;font-size:11px;color:#64748b;border-bottom:1px solid ${p.border};">Due Date</td>
                <td style="padding:8px 12px;font-size:12px;font-weight:700;color:#0f172a;text-align:right;border-bottom:1px solid ${p.border};">${escapeHtml(data.dueDate)}</td>
              </tr>
              <tr>
                <td style="padding:8px 12px;font-size:11px;color:#64748b;border-bottom:1px solid ${p.border};">Billing Period</td>
                <td style="padding:8px 12px;font-size:11px;font-weight:600;color:#0f172a;text-align:right;border-bottom:1px solid ${p.border};">${escapeHtml(data.billingPeriod)}</td>
              </tr>
              <tr>
                <td style="padding:8px 12px;font-size:11px;color:#64748b;">Installment</td>
                <td style="padding:8px 12px;font-size:11px;font-weight:600;color:#0f172a;text-align:right;text-transform:capitalize;">${escapeHtml(data.installmentLabel)}</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>

      <!-- Line Items -->
      <table style="width:100%;border-collapse:collapse;border:1px solid ${p.border};border-radius:8px;overflow:hidden;">
        <thead>
          <tr style="background:${p.tableHeaderBg};">
            <th style="padding:10px 14px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:1.2px;color:${p.tableHeaderText};border-bottom:1px solid ${p.border};">#</th>
            <th style="padding:10px 14px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:1.2px;color:${p.tableHeaderText};border-bottom:1px solid ${p.border};">Service / Deliverables</th>
            <th style="padding:10px 14px;text-align:right;font-size:10px;text-transform:uppercase;letter-spacing:1.2px;color:${p.tableHeaderText};border-bottom:1px solid ${p.border};">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <!-- Totals + Notes -->
      <table style="width:100%;border-collapse:collapse;margin-top:20px;">
        <tr>
          <td style="width:55%;vertical-align:top;padding-right:20px;">
            ${data.notes ? `<div style="padding:12px 14px;background:#f8fafc;border-left:3px solid ${p.accent};border-radius:4px;">
              <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.2px;color:#64748b;font-weight:700;">Notes</div>
              <div style="font-size:12px;color:#334155;margin-top:4px;white-space:pre-line;line-height:1.5;">${escapeHtml(data.notes)}</div>
            </div>` : ""}
            ${paymentMethodsHtml}
          </td>
          <td style="width:45%;vertical-align:top;">
            <table style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="padding:8px 10px;font-size:13px;color:#475569;">Subtotal</td>
                <td style="padding:8px 10px;font-size:13px;font-weight:600;color:#0f172a;text-align:right;font-family:ui-monospace,Menlo,monospace;">${escapeHtml(formatINR(data.subtotal))}</td>
              </tr>
              <tr>
                <td style="padding:8px 10px;font-size:13px;color:#475569;border-bottom:1px solid ${p.border};">${escapeHtml(data.taxRateLabel)}</td>
                <td style="padding:8px 10px;font-size:13px;font-weight:600;color:#0f172a;text-align:right;font-family:ui-monospace,Menlo,monospace;border-bottom:1px solid ${p.border};">${escapeHtml(formatINR(data.taxAmount))}</td>
              </tr>
              <tr style="background:${p.accentSoft};">
                <td style="padding:12px 10px;font-size:14px;font-weight:800;color:#0f172a;">Total Amount</td>
                <td style="padding:12px 10px;font-size:17px;font-weight:800;color:${p.accentText};text-align:right;font-family:ui-monospace,Menlo,monospace;">${escapeHtml(formatINR(data.totalAmount))}</td>
              </tr>
            </table>
            ${style === "classic_corporate" ? `
            <div style="margin-top:26px;text-align:right;padding-top:16px;border-top:1px dashed ${p.border};">
              <div style="font-size:11px;font-weight:700;color:#0f172a;">Authorized Signatory</div>
              <div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(data.agency.agencyName)}</div>
            </div>` : ""}
          </td>
        </tr>
      </table>

      <!-- Footer -->
      <div style="margin-top:26px;padding-top:14px;border-top:1px solid ${p.border};text-align:center;font-size:11px;color:#64748b;line-height:1.5;">
        ${escapeHtml(data.agency.footerNote)}
      </div>
    </div>
  </div>
</body>
</html>`;
}
