import { describe, expect, it } from "vitest";
import {
  LEAD_STATUS_CONFIG,
  LEAD_SUB_STATUS_CONFIG,
  MAX_EVIDENCE_FILE_BYTES,
  MAX_EVIDENCE_IMAGES,
  canUserAcceptOrRejectNewLead,
  validateEvidenceFiles,
} from "@/lib/lead-config";
import { computeLeadStageTimer } from "@/lib/lead-timer";

function makeFakeImage(name: string, sizeBytes: number, type = "image/png"): File {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: sizeBytes });
  return file;
}

describe("Lead Lifecycle State Machine, Evidence Limits & Multi-Stage Timers", () => {
  it("enforces green styling for accepted and red styling for rejected", () => {
    expect(LEAD_STATUS_CONFIG.accepted.color).toContain("emerald");
    expect(LEAD_STATUS_CONFIG.rejected.color).toContain("red");
    expect(LEAD_SUB_STATUS_CONFIG.not_responded.label).toBe("Not Responded");
    expect(LEAD_SUB_STATUS_CONFIG.responded.label).toBe("Responded");
  });

  it("blocks unassigned leads and non-assigned reps from accepting/rejecting new leads", () => {
    expect(canUserAcceptOrRejectNewLead({ status: "new_lead", assigned_to: null }, "user-1").allowed).toBe(false);
    expect(canUserAcceptOrRejectNewLead({ status: "new_lead", assigned_to: "user-2" }, "user-1").allowed).toBe(false);
    expect(canUserAcceptOrRejectNewLead({ status: "new_lead", assigned_to: "user-1" }, "user-1").allowed).toBe(true);
    expect(canUserAcceptOrRejectNewLead({ status: "accepted", assigned_to: "user-1" }, "user-1").allowed).toBe(false);
  });

  it("enforces up to 5 screenshots and max 8 MB per image", () => {
    const okFiles = [
      makeFakeImage("shot1.png", 2 * 1024 * 1024),
      makeFakeImage("shot2.jpg", MAX_EVIDENCE_FILE_BYTES, "image/jpeg"),
    ];
    expect(validateEvidenceFiles(okFiles)).toEqual({ valid: okFiles, errors: [] });

    const oversized = [makeFakeImage("huge.png", MAX_EVIDENCE_FILE_BYTES + 1)];
    const overRes = validateEvidenceFiles(oversized);
    expect(overRes.valid).toHaveLength(0);
    expect(overRes.errors[0]).toContain("8 MB");

    const pdf = [makeFakeImage("doc.pdf", 500_000, "application/pdf")];
    expect(validateEvidenceFiles(pdf).errors[0]).toContain("screenshot image");

    const sixFiles = Array.from({ length: MAX_EVIDENCE_IMAGES + 1 }, (_, i) =>
      makeFakeImage(`img-${i}.png`, 100_000)
    );
    const maxRes = validateEvidenceFiles(sixFiles);
    expect(maxRes.valid).toHaveLength(MAX_EVIDENCE_IMAGES);
    expect(maxRes.errors[0]).toContain("Maximum 5");
  });

  it("evaluates independent schedulers across all 4 lead stages", () => {
    const now = Date.parse("2026-12-19T12:00:00Z");

    const unassigned = computeLeadStageTimer({ status: "new_lead", assigned_to: null, created_at: "2026-12-19T10:00:00Z" }, now);
    expect(unassigned.schedulerKey).toBe("unassigned");
    expect(unassigned.badgeText).toContain("Unassigned");

    const pendingAccept = computeLeadStageTimer(
      { status: "new_lead", assigned_to: "u1", assigned_at: "2026-12-19T10:00:00Z" },
      now
    );
    expect(pendingAccept.schedulerKey).toBe("accept_sla");
    expect(pendingAccept.isOverdue).toBe(false);
    expect(pendingAccept.badgeText).toContain("22h");

    const acceptOverdue = computeLeadStageTimer(
      { status: "new_lead", assigned_to: "u1", stage_sla_deadline_at: "2026-12-19T11:00:00Z" },
      now
    );
    expect(acceptOverdue.isOverdue).toBe(true);
    expect(acceptOverdue.tone).toBe("red");

    const outreachSla = computeLeadStageTimer(
      { status: "accepted", assigned_to: "u1", accepted_at: "2026-12-19T11:00:00Z" },
      now
    );
    expect(outreachSla.schedulerKey).toBe("outreach_sla");
    expect(outreachSla.badgeText).toContain("23h");

    const scheduledFollowup = computeLeadStageTimer(
      { status: "contacted", sub_status: "not_responded", next_followup_at: "2026-12-19T14:00:00Z" },
      now
    );
    expect(scheduledFollowup.schedulerKey).toBe("followup_schedule");
    expect(scheduledFollowup.tone).toBe("amber");
    expect(scheduledFollowup.badgeText).toContain("2h");
  });
});
