export interface DirectoryLink {
  label: string;
  url: string;
}

export interface PhoneValidationResult {
  valid: boolean;
  formatted: string;
  digitsOnly: string;
  whatsappDigits: string;
  error?: string;
}

/**
 * Validates and normalizes phone numbers across India (+91), UAE (+971), and E.164 international formats.
 * - Accepts clean 10-digit Indian numbers (normalizing to +91 XXXXX XXXXX)
 * - Accepts UAE numbers with or without '+' (971 + 8-9 digits for landline/mobile, e.g. 9714xxxxxxx, 9715xxxxxxxx)
 * - Rejects malformed unprefixed 11–12 digit numbers that don't match known country prefixes (0/91/971).
 */
export function validateAndNormalizePhone(raw: string | null | undefined): PhoneValidationResult {
  const input = (raw || "").trim();
  if (!input) {
    return { valid: false, formatted: "", digitsOnly: "", whatsappDigits: "", error: "Phone number is required." };
  }

  // Strictly reject alphabetic letters or unexpected symbols (never silently strip them).
  if (/[^0-9+\s\-().]/.test(input)) {
    return {
      valid: false,
      formatted: input,
      digitsOnly: input.replace(/\D/g, ""),
      whatsappDigits: "",
      error: "Phone number can only contain digits, spaces, '-', '()', and a leading '+'.",
    };
  }

  // '+' is only valid as the very first character.
  if (input.slice(1).includes("+")) {
    return {
      valid: false,
      formatted: input,
      digitsOnly: input.replace(/\D/g, ""),
      whatsappDigits: "",
      error: "'+' is only allowed at the beginning of the phone number.",
    };
  }

  const hasPlus = input.startsWith("+");
  const digits = input.replace(/\D/g, "");

  if (digits.length < 10 || digits.length > 15) {
    return {
      valid: false,
      formatted: input,
      digitsOnly: digits,
      whatsappDigits: digits,
      error: `Invalid length (${digits.length} digits). Enter a 10-digit mobile number or +country-code number (10–15 digits).`,
    };
  }

  if (!hasPlus) {
    if (digits.length === 10) {
      return {
        valid: true,
        formatted: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
        digitsOnly: digits,
        whatsappDigits: `91${digits}`,
      };
    }
    if (digits.length === 11 && digits.startsWith("0")) {
      const core = digits.slice(1);
      return {
        valid: true,
        formatted: `+91 ${core.slice(0, 5)} ${core.slice(5)}`,
        digitsOnly: core,
        whatsappDigits: `91${core}`,
      };
    }
    if (digits.length === 12 && digits.startsWith("91")) {
      const core = digits.slice(2);
      return {
        valid: true,
        formatted: `+91 ${core.slice(0, 5)} ${core.slice(5)}`,
        digitsOnly: digits,
        whatsappDigits: digits,
      };
    }
    if (digits.startsWith("971") && (digits.length === 11 || digits.length === 12)) {
      return {
        valid: true,
        formatted: `+${digits.slice(0, 3)} ${digits.slice(3)}`,
        digitsOnly: digits,
        whatsappDigits: digits,
      };
    }
    return {
      valid: false,
      formatted: input,
      digitsOnly: digits,
      whatsappDigits: digits,
      error: `Found ${digits.length} digits without a country prefix (+). Check for extra digits or include '+'.`,
    };
  }

  // With explicit '+' prefix: keep valid E.164 (10–15 digits); enforce 10-digit mobile rule on +91
  if (digits.startsWith("91") && digits.length !== 12) {
    return {
      valid: false,
      formatted: input,
      digitsOnly: digits,
      whatsappDigits: digits,
      error: `Indian +91 number must have 10 digits after +91 (found ${digits.length - 2}).`,
    };
  }

  if (digits.startsWith("971") && digits.length !== 11 && digits.length !== 12) {
    return {
      valid: false,
      formatted: input,
      digitsOnly: digits,
      whatsappDigits: digits,
      error: `UAE +971 number must have 8 or 9 digits after +971 (found ${digits.length - 3}).`,
    };
  }

  return {
    valid: true,
    formatted: digits.startsWith("91") && digits.length === 12
      ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
      : `+${digits}`,
    digitsOnly: digits,
    whatsappDigits: digits,
  };
}

export function isValidEmailAddress(raw: string | null | undefined): boolean {
  const email = (raw || "").trim();
  if (!email || email.length > 255) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function formatExternalHref(rawUrl: string | null | undefined): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function extractDomainFromUrl(rawUrl: string | null | undefined): string | null {
  const href = formatExternalHref(rawUrl);
  if (!href) return null;
  try {
    const parsed = new URL(href);
    return parsed.hostname.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
}

export function resolveCompanyFaviconUrl(websiteUrl: string | null | undefined): string | null {
  const domain = extractDomainFromUrl(websiteUrl);
  if (!domain) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
}

export function parseDirectoryLinks(raw: unknown): DirectoryLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const rec = item as Record<string, unknown>;
      const label = typeof rec.label === "string" ? rec.label.trim() : "";
      const url = typeof rec.url === "string" ? rec.url.trim() : "";
      if (!url) return null;
      return { label: label || extractDomainFromUrl(url) || "Directory", url };
    })
    .filter((v): v is DirectoryLink => v !== null);
}

export function buildWhatsAppHref(phone: string | null | undefined): string | null {
  const res = validateAndNormalizePhone(phone);
  if (!res.whatsappDigits) return null;
  return `https://wa.me/${res.whatsappDigits}`;
}

export function buildTelHref(phone: string | null | undefined): string | null {
  const trimmed = (phone || "").trim();
  if (!trimmed) return null;
  const res = validateAndNormalizePhone(trimmed);
  if (res.valid) return `tel:+${res.whatsappDigits}`;
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `tel:${digits}` : null;
}

export function buildGmailComposeHref(email: string | null | undefined): string | null {
  const trimmed = (email || "").trim();
  if (!trimmed || !isValidEmailAddress(trimmed)) return null;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(trimmed)}`;
}
