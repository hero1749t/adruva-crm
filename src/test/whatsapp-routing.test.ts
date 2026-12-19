import { describe, expect, it } from "vitest";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp-notifications";

describe("WhatsApp notification phone normalization", () => {
  it("normalizes 10-digit Indian mobile numbers to +91 E.164", () => {
    expect(normalizeWhatsAppPhone("9876543210")).toBe("+919876543210");
    expect(normalizeWhatsAppPhone("098765 43210")).toBe("+919876543210");
    expect(normalizeWhatsAppPhone("+91 98765-43210")).toBe("+919876543210");
  });

  it("preserves valid international E.164 numbers", () => {
    expect(normalizeWhatsAppPhone("+14155552671")).toBe("+14155552671");
    expect(normalizeWhatsAppPhone("447911123456")).toBe("+447911123456");
  });

  it("rejects empty or invalid numbers", () => {
    expect(normalizeWhatsAppPhone("")).toBeNull();
    expect(normalizeWhatsAppPhone("   ")).toBeNull();
    expect(normalizeWhatsAppPhone("12345")).toBeNull();
    expect(normalizeWhatsAppPhone("not-a-number")).toBeNull();
  });
});
