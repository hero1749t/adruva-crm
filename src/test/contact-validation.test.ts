import { describe, expect, it } from "vitest";
import {
  buildTelHref,
  buildWhatsAppHref,
  isValidEmailAddress,
  parseDirectoryLinks,
  resolveCompanyFaviconUrl,
  validateAndNormalizePhone,
} from "@/lib/contact-validation";
import { canAccessLeadQualification } from "@/lib/lead-config";

describe("contact-validation", () => {
  it("normalizes valid 10-digit Indian phone numbers and builds WhatsApp/Tel links", () => {
    const res = validateAndNormalizePhone("9876543210");
    expect(res.valid).toBe(true);
    expect(res.formatted).toBe("+91 98765 43210");
    expect(res.whatsappDigits).toBe("919876543210");
    expect(buildWhatsAppHref("9876543210")).toBe("https://wa.me/919876543210");
    expect(buildTelHref("9876543210")).toBe("tel:+919876543210");
  });

  it("supports UAE +971 landline/mobile numbers with or without '+'", () => {
    const mobile = validateAndNormalizePhone("971501234567");
    expect(mobile.valid).toBe(true);
    expect(mobile.whatsappDigits).toBe("971501234567");

    const landline = validateAndNormalizePhone("+971 4 123 4567");
    expect(landline.valid).toBe(true);
    expect(landline.whatsappDigits).toBe("97141234567");

    const badUae = validateAndNormalizePhone("+971 50123");
    expect(badUae.valid).toBe(false);
  });

  it("strictly rejects alphabetic characters and misplaced '+' in phone numbers", () => {
    const withLetter = validateAndNormalizePhone("+91n95131 49887");
    expect(withLetter.valid).toBe(false);
    expect(withLetter.whatsappDigits).toBe("");

    const withExtraPlus = validateAndNormalizePhone("+91+9513149887");
    expect(withExtraPlus.valid).toBe(false);
  });

  it("rejects malformed 11-12 digit numbers without a country prefix", () => {
    const eleven = validateAndNormalizePhone("98765432101");
    expect(eleven.valid).toBe(false);
    expect(eleven.error).toContain("11 digits");

    const invalidPlus91 = validateAndNormalizePhone("+91 98765432101");
    expect(invalidPlus91.valid).toBe(false);
    expect(invalidPlus91.error).toContain("10 digits after +91");
  });

  it("validates email addresses, company favicon URLs, and directory links", () => {
    expect(isValidEmailAddress("founder@adruva.in")).toBe(true);
    expect(isValidEmailAddress("not-an-email")).toBe(false);
    expect(resolveCompanyFaviconUrl("adruva.in")).toContain("domain=adruva.in");
    expect(
      parseDirectoryLinks([
        { label: "GMB", url: "https://maps.google.com/?cid=1" },
        { label: "", url: "" },
      ])
    ).toEqual([{ label: "GMB", url: "https://maps.google.com/?cid=1" }]);
  });

  it("locks 5-Gate & 21-Point Qualification until In Progress", () => {
    expect(canAccessLeadQualification("new_lead").unlocked).toBe(false);
    expect(canAccessLeadQualification("accepted").unlocked).toBe(false);
    expect(canAccessLeadQualification("contacted").unlocked).toBe(false);
    expect(canAccessLeadQualification("in_progress").unlocked).toBe(true);
    expect(canAccessLeadQualification("lead_won").unlocked).toBe(true);
  });
});
