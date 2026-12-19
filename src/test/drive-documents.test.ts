import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRIVE_STATUS,
  computeDriveDestinationPreview,
  formatFileSize,
  sanitizeDriveSegment,
} from "@/lib/drive-documents";

describe("Google Drive documents & folder routing", () => {
  it("sanitizes unsafe path characters cleanly", () => {
    expect(sanitizeDriveSegment("Acme / Corp: Dubai?")).toBe("Acme Corp Dubai");
    expect(sanitizeDriveSegment("   ", "Fallback")).toBe("Fallback");
  });

  it("builds default module_entity folder paths and auto-renamed filenames", () => {
    const preview = computeDriveDestinationPreview(DEFAULT_DRIVE_STATUS, {
      entityType: "lead",
      entityName: "Ismail Al Hammadi",
      category: "proposal",
      originalFileName: "Website Scope.pdf",
    });

    expect(preview.folderPath).toBe("Adruva CRM Documents / Leads / Ismail Al Hammadi");
    expect(preview.segments).toEqual(["Leads", "Ismail Al Hammadi"]);
    expect(preview.fileName).toMatch(/^Ismail_Al_Hammadi_proposal_\d{4}-\d{2}-\d{2}_Website Scope\.pdf$/);
  });

  it("supports module_entity_category, category_entity, and status_entity strategies", () => {
    const catSub = computeDriveDestinationPreview(
      { ...DEFAULT_DRIVE_STATUS, folderStrategy: "module_entity_category" },
      {
        entityType: "client",
        entityName: "BlueSky Dental",
        category: "contract",
        originalFileName: "MSA.pdf",
      }
    );
    expect(catSub.folderPath).toBe("Adruva CRM Documents / Clients / BlueSky Dental / Contracts");

    const byCat = computeDriveDestinationPreview(
      { ...DEFAULT_DRIVE_STATUS, folderStrategy: "category_entity" },
      {
        entityType: "invoice",
        entityName: "ADR-2627-00001",
        category: "invoice",
        originalFileName: "Invoice.pdf",
      }
    );
    expect(byCat.folderPath).toBe("Adruva CRM Documents / Invoices / ADR-2627-00001");

    const byStatus = computeDriveDestinationPreview(
      { ...DEFAULT_DRIVE_STATUS, folderStrategy: "status_entity", autoRename: false },
      {
        entityType: "lead",
        entityName: "Neha Sharma",
        category: "audit",
        status: "lead_won",
        originalFileName: "SEO Audit.pdf",
      }
    );
    expect(byStatus.folderPath).toBe("Adruva CRM Documents / Leads / Lead Won / Neha Sharma");
    expect(byStatus.fileName).toBe("SEO Audit.pdf");
  });

  it("respects custom folder path override and formats file sizes", () => {
    const custom = computeDriveDestinationPreview(DEFAULT_DRIVE_STATUS, {
      entityType: "task",
      entityName: "LP Redesign",
      category: "asset",
      customFolderPath: "Campaigns/2026/Q4",
      originalFileName: "Mockup.png",
    });
    expect(custom.folderPath).toBe("Adruva CRM Documents / Campaigns / 2026 / Q4");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});
