import { supabase } from "@/integrations/supabase/client";
import type { CustomFieldDef } from "@/hooks/useCustomFields";
import { isMissingRelationError } from "@/lib/supabase-errors";
import { isValidPriorityTier, type PriorityTier } from "@/lib/lead-config";

export const CRM_IMPORT_FIELDS = [
  { key: "name", label: "Name (Contact / Decision Maker)", required: true },
  { key: "email", label: "Email", required: true },
  { key: "phone", label: "Phone / WhatsApp", required: true },
  { key: "company_name", label: "Company / Business Name", required: false },
  { key: "status", label: "Status", required: false },
  { key: "priority_tier", label: "Priority Tier (A1–C3)", required: false },
  { key: "website_url", label: "Website URL / Domain", required: false },
  { key: "source_url", label: "Source URL", required: false },
  { key: "primary_offer", label: "Primary Offer", required: false },
  { key: "public_trigger", label: "Public Trigger", required: false },
  { key: "observations", label: "Observations / Pain Points", required: false },
  { key: "notes", label: "Notes", required: false },
] as const;

const CSV_HEADERS = CRM_IMPORT_FIELDS.map((f) => f.key);
const REQUIRED_FIELDS = ["name", "email", "phone"] as const;

const HEADER_ALIASES: Record<string, string> = {
  // name
  name: "name",
  full_name: "name",
  contact_name: "name",
  decision_maker: "name",
  // email
  email: "email",
  email_address: "email",
  business_email: "email",
  // phone
  phone: "phone",
  phone_number: "phone",
  mobile: "phone",
  whatsapp: "phone",
  phone_wa: "phone",
  // company_name
  company_name: "company_name",
  company: "company_name",
  business_name: "company_name",
  account_name: "company_name",
  // status
  status: "status",
  mql_status: "status",
  gate_status: "status",
  stage: "status",
  // priority_tier
  priority_tier: "priority_tier",
  priority: "priority_tier",
  segment: "priority_tier",
  segment_abc: "priority_tier",
  outreach_tier: "priority_tier",
  // website_url
  website_url: "website_url",
  website: "website_url",
  domain: "website_url",
  url: "website_url",
  // source_url
  source_url: "source_url",
  source_link: "source_url",
  // primary_offer
  primary_offer: "primary_offer",
  recommended_offer: "primary_offer",
  primary_service_package: "primary_offer",
  offer: "primary_offer",
  // public_trigger
  public_trigger: "public_trigger",
  trigger: "public_trigger",
  intent_tag: "public_trigger",
  // observations
  observations: "observations",
  revenue_pain_point: "observations",
  pain_point: "observations",
  live_verified_audit_findings: "observations",
  // notes
  notes: "notes",
  outreach_hook_copy: "notes",
  // common custom fields
  source: "source",
  lead_source: "source",
  sourcing_registry: "source",
  business_type: "business_type",
  sector: "business_type",
  service_interest: "service_interest",
};

const STATUS_MAP: Record<string, string> = {
  "new_lead": "new_lead", "new lead": "new_lead", "approved_active": "new_lead", "pending_review": "new_lead", "gate_4_passed_ready_mql": "new_lead",
  "in_progress": "in_progress", "in progress": "in_progress", "nurture_c": "in_progress",
  "lead_won": "lead_won", "lead won": "lead_won", "won": "lead_won",
  "rejected": "rejected", "rejected leads": "rejected", "rejected_leads": "rejected",
  "lead_lost": "lead_lost", "lead lost": "lead_lost", "lost": "lead_lost",
};

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .trim()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function normalizePriorityTier(raw: string | undefined | null): PriorityTier | null {
  if (!raw?.trim()) return null;
  const cleaned = raw.trim().toUpperCase();
  if (isValidPriorityTier(cleaned)) return cleaned;

  // Match e.g. "A-95", "B-27", "C-6", "Segment A (Whale Retainer)", "A", "B", "C"
  const letterMatch = cleaned.match(/\b([ABC])(?:[\s\-_]*([123]))?\b/) || cleaned.match(/^([ABC])-\d+/);
  if (letterMatch) {
    const letter = letterMatch[1];
    const num = letterMatch[2] || "1";
    const candidate = `${letter}${num}`;
    if (isValidPriorityTier(candidate)) return candidate;
  }
  return null;
}

export function suggestColumnMapping(headers: string[], customFieldKeys: string[] = []): Record<string, string> {
  const mapping: Record<string, string> = {};
  const usedTargets = new Set<string>();
  const customSet = new Set(customFieldKeys.map((k) => k.toLowerCase()));

  for (const h of headers) {
    const norm = normalizeHeaderKey(h);
    const candidate = HEADER_ALIASES[norm] || (customSet.has(norm) ? norm : "");
    if (candidate && !usedTargets.has(candidate)) {
      mapping[h] = candidate;
      usedTargets.add(candidate);
    } else {
      mapping[h] = "ignore";
    }
  }
  return mapping;
}

function mapEnum(value: string | undefined, map: Record<string, string>): string | null {
  if (!value?.trim()) return null;
  return map[value.trim().toLowerCase()] || null;
}

function escapeCsvField(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        fields.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
  }
  fields.push(current.trim());
  return fields;
}

export async function previewCsvHeaders(file: File): Promise<{
  headers: string[];
  rowCount: number;
  suggestedMapping: Record<string, string>;
}> {
  const text = await file.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) {
    return { headers: [], rowCount: 0, suggestedMapping: {} };
  }
  const headers = parseCsvLine(lines[0]);
  const { data: defs } = await supabase
    .from("custom_field_definitions")
    .select("field_key")
    .eq("entity_type", "lead");
  const customKeys = (defs || []).map((d) => d.field_key);
  return {
    headers,
    rowCount: Math.max(0, lines.length - 1),
    suggestedMapping: suggestColumnMapping(headers, customKeys),
  };
}

function uniqueFieldKeys(headers: string[]) {
  return headers.filter((header, index) => headers.indexOf(header) === index);
}

function getCustomFieldSampleValue(fieldKey: string) {
  switch (fieldKey) {
    case "source":
      return "google";
    case "service_interest":
      return "seo;google_ads_management";
    case "business_type":
      return "restaurant";
    default:
      return "";
  }
}

export function exportLeadsCsv(
  leads: any[],
  customFieldDefs: CustomFieldDef[] = [],
  customFieldValues: Record<string, Record<string, string>> = {}
) {
  const allHeaders = uniqueFieldKeys([...CSV_HEADERS, ...customFieldDefs.map((d) => d.field_key)]);
  const headerRow = allHeaders.map((h) => escapeCsvField(h)).join(",");
  const rows = leads.map((lead) => {
    const row = allHeaders.map((header) => {
      const matchingDef = customFieldDefs.find((def) => def.field_key === header);
      if (matchingDef) {
        return escapeCsvField(customFieldValues[lead.id]?.[matchingDef.id] || "");
      }
      return escapeCsvField(String(lead[header] ?? ""));
    });
    return row.join(",");
  });
  const csv = [headerRow, ...rows].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `leads-export-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportClientsCsv(
  clients: any[],
  customFieldDefs: CustomFieldDef[] = [],
  customFieldValues: Record<string, Record<string, string>> = {}
) {
  const baseHeaders = ["client_name", "company_name", "email", "phone", "plan", "status", "billing_status", "monthly_payment", "start_date", "contract_end_date"];
  const allHeaders = [...baseHeaders, ...customFieldDefs.map((d) => d.field_key)];
  const headerRow = allHeaders.map((h) => escapeCsvField(h)).join(",");
  const rows = clients.map((client) => {
    const baseCols = baseHeaders.map((h) => escapeCsvField(String(client[h] ?? "")));
    const customCols = customFieldDefs.map((def) =>
      escapeCsvField(customFieldValues[client.id]?.[def.id] || "")
    );
    return [...baseCols, ...customCols].join(",");
  });
  const csv = [headerRow, ...rows].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `clients-export-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export interface ImportResult {
  success: number;
  errors: { row: number; message: string }[];
}

export async function importLeadsCsv(
  file: File,
  customColumnMapping?: Record<string, string>
): Promise<ImportResult> {
  const text = await file.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim());

  if (lines.length < 2) {
    return { success: 0, errors: [{ row: 0, message: "CSV file is empty or has no data rows" }] };
  }

  const rawHeaders = parseCsvLine(lines[0]);

  const { data: defs, error: defsError } = await supabase
    .from("custom_field_definitions")
    .select("id, field_key")
    .eq("entity_type", "lead");
  if (defsError && !isMissingRelationError(defsError, "custom_field_definitions")) {
    throw defsError;
  }

  const customFieldMap: Record<string, string> = {};
  for (const def of defs || []) {
    customFieldMap[def.field_key] = def.id;
  }

  const resolvedMapping =
    customColumnMapping || suggestColumnMapping(rawHeaders, Object.keys(customFieldMap));

  const mappedTargets = new Set(Object.values(resolvedMapping).filter((v) => v && v !== "ignore"));
  const missingRequired = REQUIRED_FIELDS.filter((f) => !mappedTargets.has(f));
  if (missingRequired.length > 0) {
    return {
      success: 0,
      errors: [{ row: 0, message: `Missing required mapped columns: ${missingRequired.join(", ")}` }],
    };
  }

  const result: ImportResult = { success: 0, errors: [] };
  const validLeads: Record<string, any>[] = [];
  const customValuesPerLead: { defId: string; value: string }[][] = [];
  const seenEmails = new Set<string>();
  const seenPhones = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    rawHeaders.forEach((rawH, idx) => {
      const target = resolvedMapping[rawH];
      if (target && target !== "ignore") {
        row[target] = values[idx] || "";
      }
    });

    const rowErrors: string[] = [];
    if (!row.name?.trim()) rowErrors.push("name is required");
    if (!row.email?.trim()) rowErrors.push("email is required");
    if (!row.phone?.trim()) rowErrors.push("phone is required");

    const normalizedEmail = (row.email || "").trim().toLowerCase();
    const normalizedPhone = (row.phone || "").trim();

    if (normalizedEmail && seenEmails.has(normalizedEmail)) rowErrors.push("duplicate email in CSV");
    if (normalizedPhone && seenPhones.has(normalizedPhone)) rowErrors.push("duplicate phone in CSV");

    if (rowErrors.length > 0) {
      result.errors.push({ row: i + 1, message: rowErrors.join("; ") });
      continue;
    }

    seenEmails.add(normalizedEmail);
    seenPhones.add(normalizedPhone);

    const priority_tier = normalizePriorityTier(row.priority_tier);

    validLeads.push({
      name: row.name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      company_name: row.company_name?.trim() || null,
      status: mapEnum(row.status, STATUS_MAP) || "new_lead",
      priority_tier,
      website_url: row.website_url?.trim() || null,
      source_url: row.source_url?.trim() || null,
      primary_offer: row.primary_offer?.trim() || null,
      public_trigger: row.public_trigger?.trim() || null,
      observations: row.observations?.trim() || null,
      notes: row.notes?.trim() || null,
    });

    const cfValues: { defId: string; value: string }[] = [];
    for (const [fieldKey, defId] of Object.entries(customFieldMap)) {
      if (row[fieldKey]?.trim()) {
        cfValues.push({ defId, value: row[fieldKey].trim() });
      }
    }
    customValuesPerLead.push(cfValues);
  }

  if (validLeads.length === 0) {
    return result;
  }

  const existingEmails = Array.from(new Set(validLeads.map((lead) => lead.email).filter(Boolean)));
  const existingPhones = Array.from(new Set(validLeads.map((lead) => lead.phone).filter(Boolean)));
  const existingLeadLookup = new Set<string>();

  if (existingEmails.length > 0 || existingPhones.length > 0) {
    let existingQuery = supabase.from("leads").select("email, phone").eq("is_deleted", false);
    const filters: string[] = [];
    if (existingEmails.length > 0) {
      filters.push(...existingEmails.map((email) => `email.eq.${email}`));
    }
    if (existingPhones.length > 0) {
      filters.push(...existingPhones.map((phone) => `phone.eq.${phone}`));
    }
    if (filters.length > 0) {
      existingQuery = existingQuery.or(filters.join(","));
    }

    const { data: existingLeads, error: existingError } = await existingQuery;
    if (existingError) throw existingError;

    for (const lead of existingLeads || []) {
      if (lead.email) existingLeadLookup.add(`email:${lead.email.toLowerCase()}`);
      if (lead.phone) existingLeadLookup.add(`phone:${lead.phone}`);
    }
  }

  const filteredLeads: Record<string, any>[] = [];
  const filteredCustomValues: { defId: string; value: string }[][] = [];

  validLeads.forEach((lead, index) => {
    const duplicateReasons: string[] = [];
    if (lead.email && existingLeadLookup.has(`email:${lead.email.toLowerCase()}`)) {
      duplicateReasons.push("email already exists");
    }
    if (lead.phone && existingLeadLookup.has(`phone:${lead.phone}`)) {
      duplicateReasons.push("phone already exists");
    }

    if (duplicateReasons.length > 0) {
      result.errors.push({
        row: index + 2,
        message: `duplicate skipped: ${duplicateReasons.join(", ")}`,
      });
      return;
    }

    filteredLeads.push(lead);
    filteredCustomValues.push(customValuesPerLead[index] || []);
  });

  if (filteredLeads.length === 0) {
    return result;
  }

  // Batch insert in chunks of 50
  const CHUNK_SIZE = 50;
  for (let i = 0; i < filteredLeads.length; i += CHUNK_SIZE) {
    const chunk = filteredLeads.slice(i, i + CHUNK_SIZE);
    const { data: inserted, error } = await supabase
      .from("leads")
      .insert(chunk as any)
      .select("id");
    if (error) {
      result.errors.push({
        row: i + 2,
        message: `Batch insert failed: ${error.message}`,
      });
    } else {
      result.success += chunk.length;

      if (inserted) {
        const cfInserts: any[] = [];
        for (let j = 0; j < inserted.length; j++) {
          const leadIdx = i + j;
          const cfValues = filteredCustomValues[leadIdx] || [];
          for (const cf of cfValues) {
            cfInserts.push({
              entity_type: "lead",
              entity_id: inserted[j].id,
              field_definition_id: cf.defId,
              value: cf.value,
            });
          }
        }
        if (cfInserts.length > 0) {
          const { error } = await supabase.from("custom_field_values").insert(cfInserts);
          if (error && !isMissingRelationError(error, "custom_field_values")) {
            throw error;
          }
        }
      }
    }
  }

  return result;
}

export async function downloadCsvTemplate() {
  const { data: customDefs, error } = await supabase
    .from("custom_field_definitions")
    .select("field_key")
    .eq("entity_type", "lead")
    .eq("is_visible", true)
    .order("sort_order");
  if (error && !isMissingRelationError(error, "custom_field_definitions")) {
    throw error;
  }

  const allHeaders = uniqueFieldKeys([...CSV_HEADERS, ...(customDefs || []).map((d) => d.field_key)]);
  const sampleValues: Record<string, string> = {
    name: "John Doe",
    email: "john@example.com",
    phone: "+1234567890",
    company_name: "Acme Corp",
    status: "new_lead",
    priority_tier: "A1",
    website_url: "https://example.com",
    source_url: "https://example.com/contact",
    primary_offer: "SV-01",
    public_trigger: "New branch launch",
    observations: "Slow mobile site; missing direct CTA",
    notes: "Initial contact",
  };
  const sampleRow = allHeaders.map((header) => sampleValues[header] ?? getCustomFieldSampleValue(header));
  const csv = allHeaders.join(",") + "\n" + sampleRow.join(",");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "leads-import-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}
