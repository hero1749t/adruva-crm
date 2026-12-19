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
  { key: "linkedin_url", label: "LinkedIn URL", required: false },
  { key: "instagram_url", label: "Instagram URL", required: false },
  { key: "facebook_url", label: "Facebook URL", required: false },
  { key: "company_logo_url", label: "Company Logo URL", required: false },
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
  company_route_email: "email",
  // phone
  phone: "phone",
  phone_number: "phone",
  mobile: "phone",
  whatsapp: "phone",
  phone_wa: "phone",
  company_route_phone: "phone",
  // company_name
  company_name: "company_name",
  company: "company_name",
  business_name: "company_name",
  account_name: "company_name",
  display_name: "company_name",
  // status
  status: "status",
  mql_status: "status",
  gate_status: "status",
  stage: "status",
  // priority_tier
  priority_tier: "priority_tier",
  priority_code: "priority_tier",
  priority: "priority_tier",
  segment: "priority_tier",
  segment_abc: "priority_tier",
  outreach_tier: "priority_tier",
  // website_url
  website_url: "website_url",
  website: "website_url",
  identity_source_url: "website_url",
  canonical_domain: "website_url",
  domain: "website_url",
  url: "website_url",
  // source_url
  source_url: "source_url",
  source_link: "source_url",
  contact_source_url: "source_url",
  trigger_source_url: "source_url",
  dm_role_source_url: "source_url",
  // social & logo links
  linkedin_url: "linkedin_url",
  linkedin: "linkedin_url",
  linkedin_profile: "linkedin_url",
  instagram_url: "instagram_url",
  instagram: "instagram_url",
  ig_url: "instagram_url",
  facebook_url: "facebook_url",
  facebook: "facebook_url",
  fb_url: "facebook_url",
  company_logo_url: "company_logo_url",
  logo_url: "company_logo_url",
  // primary_offer
  primary_offer: "primary_offer",
  primary_offer_id: "primary_offer",
  recommended_offer: "primary_offer",
  primary_service_package: "primary_offer",
  package_name: "primary_offer",
  offer: "primary_offer",
  // public_trigger
  public_trigger: "public_trigger",
  trigger_event: "public_trigger",
  trigger_article_title: "public_trigger",
  trigger: "public_trigger",
  intent_tag: "public_trigger",
  // observations
  observations: "observations",
  pain_statement: "observations",
  pain_observed_issue: "observations",
  observation_1: "observations",
  revenue_pain_point: "observations",
  pain_point: "observations",
  live_verified_audit_findings: "observations",
  // notes
  notes: "notes",
  next_action: "notes",
  pain_commercial_opportunity: "notes",
  outreach_hook_copy: "notes",
  // custom fields (legacy + MQL schema)
  source: "source",
  lead_source: "source",
  sourcing_registry: "source",
  business_type: "business_type",
  sector: "business_type",
  service_interest: "service_interest",
  sector_code: "sector_code",
  location: "location",
  city: "location",
  metro_region: "location",
  mql_score: "mql_score",
  priority_score_8factor: "mql_score",
  opportunity_id: "opportunity_id",
};

const IMPORT_STATUS_MAP: Record<string, string> = {
  "new_lead": "new_lead", "new lead": "new_lead", "approved_active": "new_lead", "pending_review": "new_lead", "gate_4_passed_ready_mql": "new_lead",
  "in_progress": "in_progress", "in progress": "in_progress", "nurture_c": "in_progress",
};

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .trim()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeOfferCode(raw: string | undefined | null): string | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const codeMatch = trimmed.toUpperCase().match(/^(SV-01|SV-06|OG-01|VA-01|RR-01)(?:[-_\s]|$)/);
  return codeMatch ? codeMatch[1] : trimmed;
}

function normalizeWebsiteUrl(raw: string | undefined | null): string | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.includes(".") && !trimmed.includes(" ")) return `https://${trimmed}`;
  return trimmed;
}

export function normalizePriorityTier(
  raw: string | undefined | null,
  scoreRaw?: string | number | null
): PriorityTier | null {
  if (!raw?.trim()) return null;
  const cleaned = raw.trim().toUpperCase();
  if (isValidPriorityTier(cleaned)) return cleaned;
  if (/^SS?(?:[\s\-_]*TIER)?$/.test(cleaned)) return "A1";

  const rankedMatch = cleaned.match(/^([ABC])[\s\-_]*(\d+)$/) || cleaned.match(/\b([ABC])(?:[\s\-_]*(\d+))?\b/);
  if (rankedMatch) {
    const letter = rankedMatch[1];
    const rawNum = rankedMatch[2] ? Number(rankedMatch[2]) : NaN;
    let num: string | undefined = rawNum >= 1 && rawNum <= 3 ? String(rawNum) : undefined;

    if (!num) {
      const score = typeof scoreRaw === "number" ? scoreRaw : Number(String(scoreRaw || "").trim());
      if (!Number.isNaN(score) && score > 0) {
        if (letter === "A") num = score >= 36 ? "1" : score >= 33 ? "2" : "3";
        else if (letter === "B") num = score >= 30 ? "1" : score >= 26 ? "2" : "3";
        else num = score >= 25 ? "1" : score >= 23 ? "2" : "3";
      } else if (!Number.isNaN(rawNum) && rawNum >= 4) {
        // Lower-ranked rows like A7..A20 should never be promoted to A1 (Highest)
        num = "3";
      } else {
        num = "1";
      }
    }
    const candidate = `${letter}${num}`;
    if (isValidPriorityTier(candidate)) return candidate;
  }
  return null;
}

export function parseCsvRecords(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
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
        row.push(current.trim());
        current = "";
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && text[i + 1] === "\n") {
          i++;
        }
        row.push(current.trim());
        current = "";
        if (row.some((cell) => cell.length > 0)) {
          rows.push(row);
        }
        row = [];
      } else {
        current += char;
      }
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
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
  const records = parseCsvRecords(text);
  if (records.length === 0) {
    return { headers: [], rowCount: 0, suggestedMapping: {} };
  }
  const headers = records[0];
  const { data: defs } = await supabase
    .from("custom_field_definitions")
    .select("field_key")
    .eq("entity_type", "lead");
  const customKeys = (defs || []).map((d) => d.field_key);
  return {
    headers,
    rowCount: Math.max(0, records.length - 1),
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
    case "sector_code":
      return "REAL_ESTATE";
    case "location":
      return "Dubai, UAE";
    case "mql_score":
      return "34";
    case "opportunity_id":
      return "OPP-UAE-0001";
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

/** Export rejected leads with their 5-point reasons and notes for marketing workflows. */
export function exportRejectedLeadsCsv(leads: any[]) {
  const headers = [
    "name",
    "email",
    "phone",
    "company_name",
    "priority_tier",
    "rejection_reasons",
    "rejection_notes",
    "rejected_at",
    "website_url",
    "source_url",
  ];
  const headerRow = headers.map((h) => escapeCsvField(h)).join(",");
  const rows = leads.map((lead) =>
    headers
      .map((h) => {
        const val = lead[h];
        if (Array.isArray(val)) return escapeCsvField(val.join("; "));
        return escapeCsvField(String(val ?? ""));
      })
      .join(",")
  );
  const csv = [headerRow, ...rows].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rejected-leads-${new Date().toISOString().slice(0, 10)}.csv`;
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

export function exportTasksCsv(tasks: any[]) {
  const headers = ["task_title", "client", "priority", "status", "assigned_to", "deadline", "completed_at", "notes"];
  const headerRow = headers.map((h) => escapeCsvField(h)).join(",");
  const rows = tasks.map((task) => {
    const clientName = task.business_name || task.clients?.company_name || task.clients?.client_name || "";
    const assignedName = task.profiles?.name || "Unassigned";
    return [
      task.task_title || "",
      clientName,
      task.priority || "",
      task.status || "",
      assignedName,
      task.deadline ? String(task.deadline).slice(0, 10) : "",
      task.completed_at ? String(task.completed_at).slice(0, 10) : "",
      task.notes || "",
    ]
      .map((val) => escapeCsvField(String(val)))
      .join(",");
  });
  const csv = [headerRow, ...rows].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tasks-export-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export interface ImportResult {
  success: number;
  errors: { row: number; message: string }[];
}

function isGenericPlaceholderContact(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    !lower ||
    lower === "n/a" ||
    lower === "na" ||
    lower === "none" ||
    lower === "call / offline only" ||
    lower === "published form only" ||
    lower === "published email only"
  );
}

function joinUniqueParts(parts: Array<string | undefined | null>, sep = ", "): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const part of parts) {
    const trimmed = part?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
  }
  return clean.join(sep);
}

export async function importLeadsCsv(
  file: File,
  customColumnMapping?: Record<string, string>
): Promise<ImportResult> {
  const text = await file.text();
  const records = parseCsvRecords(text);

  if (records.length < 2) {
    return { success: 0, errors: [{ row: 0, message: "CSV file is empty or has no data rows" }] };
  }

  const rawHeaders = records[0];
  const normHeaders = rawHeaders.map(normalizeHeaderKey);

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

  for (let i = 1; i < records.length; i++) {
    const values = records[i];
    const row: Record<string, string> = {};
    const rawByHeader: Record<string, string> = {};
    rawHeaders.forEach((rawH, idx) => {
      const val = values[idx] || "";
      rawByHeader[normHeaders[idx]] = val;
      const target = resolvedMapping[rawH];
      if (target && target !== "ignore") {
        row[target] = val;
      }
    });

    const rowErrors: string[] = [];
    if (!row.name?.trim()) rowErrors.push("name is required");
    if (!row.email?.trim()) rowErrors.push("email is required");
    if (!row.phone?.trim()) rowErrors.push("phone is required");

    const rawEmail = (row.email || "").trim();
    const normalizedEmail = rawEmail.includes("@") ? rawEmail.toLowerCase() : rawEmail;
    const normalizedPhone = (row.phone || "").trim();

    const trackEmailDup = !isGenericPlaceholderContact(normalizedEmail);
    const trackPhoneDup = !isGenericPlaceholderContact(normalizedPhone);

    if (trackEmailDup && seenEmails.has(normalizedEmail.toLowerCase())) {
      rowErrors.push("duplicate email in CSV");
    }
    if (trackPhoneDup && seenPhones.has(normalizedPhone)) {
      rowErrors.push("duplicate phone in CSV");
    }

    if (rowErrors.length > 0) {
      result.errors.push({ row: i + 1, message: rowErrors.join("; ") });
      continue;
    }

    if (trackEmailDup) seenEmails.add(normalizedEmail.toLowerCase());
    if (trackPhoneDup) seenPhones.add(normalizedPhone);

    const mqlScore = row.mql_score?.trim() || rawByHeader.priority_score_8factor?.trim() || "";
    const priority_tier = normalizePriorityTier(row.priority_tier || rawByHeader.segment, mqlScore);

    // Enrich combined fields from structured MQL columns when available
    const combinedObservations = joinUniqueParts(
      [row.observations, rawByHeader.observation_1, rawByHeader.observation_2],
      "\n"
    );
    const combinedNotes = joinUniqueParts(
      [row.notes, rawByHeader.pain_commercial_opportunity],
      "\n"
    );
    if (row.location || rawByHeader.city || rawByHeader.country) {
      row.location = joinUniqueParts([
        row.location || rawByHeader.city,
        rawByHeader.state_emirate,
        rawByHeader.country,
      ]);
    }

    validLeads.push({
      name: row.name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      company_name: row.company_name?.trim() || null,
      status: mapEnum(row.status, IMPORT_STATUS_MAP) || "new_lead",
      priority_tier,
      website_url: normalizeWebsiteUrl(row.website_url),
      source_url: normalizeWebsiteUrl(row.source_url),
      linkedin_url: normalizeWebsiteUrl(row.linkedin_url),
      instagram_url: normalizeWebsiteUrl(row.instagram_url),
      facebook_url: normalizeWebsiteUrl(row.facebook_url),
      company_logo_url: normalizeWebsiteUrl(row.company_logo_url),
      primary_offer: normalizeOfferCode(row.primary_offer),
      public_trigger: row.public_trigger?.trim() || null,
      observations: combinedObservations || null,
      notes: combinedNotes || null,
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

  const existingEmails = Array.from(
    new Set(validLeads.map((lead) => lead.email).filter((v) => v && !isGenericPlaceholderContact(v)))
  );
  const existingPhones = Array.from(
    new Set(validLeads.map((lead) => lead.phone).filter((v) => v && !isGenericPlaceholderContact(v)))
  );
  const existingLeadLookup = new Set<string>();
  const softDeletedEmailToId = new Map<string, string>();

  const LOOKUP_CHUNK = 50;
  for (let i = 0; i < existingEmails.length; i += LOOKUP_CHUNK) {
    const emailChunk = existingEmails.slice(i, i + LOOKUP_CHUNK);
    const { data, error } = await supabase
      .from("leads")
      .select("id, email, is_deleted")
      .in("email", emailChunk);
    if (error) throw error;
    for (const lead of data || []) {
      if (!lead.email) continue;
      const key = lead.email.toLowerCase();
      if (lead.is_deleted) {
        softDeletedEmailToId.set(key, lead.id);
      } else {
        existingLeadLookup.add(`email:${key}`);
      }
    }
  }
  for (let i = 0; i < existingPhones.length; i += LOOKUP_CHUNK) {
    const phoneChunk = existingPhones.slice(i, i + LOOKUP_CHUNK);
    const { data, error } = await supabase
      .from("leads")
      .select("phone")
      .eq("is_deleted", false)
      .in("phone", phoneChunk);
    if (error) throw error;
    for (const lead of data || []) {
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

  const insertRows: { lead: Record<string, any>; cfValues: { defId: string; value: string }[] }[] = [];
  const restoreRows: { id: string; lead: Record<string, any>; cfValues: { defId: string; value: string }[] }[] = [];

  for (let idx = 0; idx < filteredLeads.length; idx++) {
    const lead = filteredLeads[idx];
    const cfValues = filteredCustomValues[idx] || [];
    const softDeletedId = lead.email ? softDeletedEmailToId.get(lead.email.toLowerCase()) : undefined;
    if (softDeletedId) {
      restoreRows.push({
        id: softDeletedId,
        lead: {
          ...lead,
          is_deleted: false,
          moved_to_meeting: false,
          moved_to_meeting_at: null,
          meeting_at: null,
          meeting_notes: null,
          rejection_reasons: null,
          rejection_notes: null,
          rejected_at: null,
          rejected_by: null,
          sales_reviewed: false,
          sales_reviewed_at: null,
          sql_gate_pain: null,
          sql_gate_fit: null,
          sql_gate_authority: null,
          sql_gate_timeline: null,
          sql_gate_budget: null,
          scorecard_pain: null,
          scorecard_fit: null,
          scorecard_buyer: null,
          scorecard_timeline: null,
          scorecard_budget: null,
          scorecard_competitive: null,
          scorecard_total: null,
          scorecard_needs_owner_approval: false,
          converted_client_id: null,
        },
        cfValues,
      });
    } else {
      insertRows.push({ lead, cfValues });
    }
  }

  const upsertCustomValues = async (leadId: string, cfValues: { defId: string; value: string }[]) => {
    if (cfValues.length === 0) return;
    const cfInserts = cfValues.map((cf) => ({
      entity_type: "lead",
      entity_id: leadId,
      field_definition_id: cf.defId,
      value: cf.value,
    }));
    const { error } = await supabase
      .from("custom_field_values")
      .upsert(cfInserts, { onConflict: "field_definition_id,entity_id" });
    if (error && !isMissingRelationError(error, "custom_field_values")) {
      throw error;
    }
  };

  for (const item of restoreRows) {
    const { error } = await supabase.from("leads").update(item.lead as any).eq("id", item.id);
    if (error) {
      result.errors.push({ row: 0, message: `Re-import failed for ${item.lead.email}: ${error.message}` });
    } else {
      result.success += 1;
      await upsertCustomValues(item.id, item.cfValues);
    }
  }

  // Batch insert fresh leads in chunks of 50
  const CHUNK_SIZE = 50;
  for (let i = 0; i < insertRows.length; i += CHUNK_SIZE) {
    const chunk = insertRows.slice(i, i + CHUNK_SIZE);
    const { data: inserted, error } = await supabase
      .from("leads")
      .insert(chunk.map((c) => c.lead) as any)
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
          for (const cf of chunk[j].cfValues) {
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
