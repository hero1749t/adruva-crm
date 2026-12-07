import { describe, expect, it } from "vitest";
import {
  getLeadDateRangeBounds,
  getLeadGateCount,
  getRejectionPoints,
  hasPassedWonQualification,
} from "@/lib/lead-config";

describe("Lead Flow SOP Helpers", () => {
  it("counts 5 mandatory SQL gates accurately", () => {
    expect(getLeadGateCount({})).toBe(0);
    expect(
      getLeadGateCount({
        sql_gate_pain: true,
        sql_gate_fit: true,
        sql_gate_authority: false,
        sql_gate_timeline: true,
        sql_gate_budget: false,
      })
    ).toBe(3);
    expect(
      getLeadGateCount({
        sql_gate_pain: true,
        sql_gate_fit: true,
        sql_gate_authority: true,
        sql_gate_timeline: true,
        sql_gate_budget: true,
      })
    ).toBe(5);
  });

  it("enforces both 5/5 gates and >= 12/21 scorecard for Lead Won / Client conversion", () => {
    const allGates = {
      sql_gate_pain: true,
      sql_gate_fit: true,
      sql_gate_authority: true,
      sql_gate_timeline: true,
      sql_gate_budget: true,
    };

    expect(hasPassedWonQualification({ ...allGates, scorecard_total: 11 })).toBe(false);
    expect(hasPassedWonQualification({ ...allGates, scorecard_total: 12 })).toBe(true);
    expect(hasPassedWonQualification({ ...allGates, sql_gate_budget: false, scorecard_total: 21 })).toBe(false);
  });

  it("weights Fit and Authority at 2 points and others at 1 point for rejections", () => {
    expect(getRejectionPoints(["pain"])).toBe(1);
    expect(getRejectionPoints(["fit"])).toBe(2);
    expect(getRejectionPoints(["authority"])).toBe(2);
    expect(getRejectionPoints(["pain", "budget", "timeline"])).toBe(3);
  });

  it("builds consistent date filter bounds", () => {
    expect(getLeadDateRangeBounds("all")).toEqual({});
    expect(getLeadDateRangeBounds("today").startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const yesterday = getLeadDateRangeBounds("yesterday");
    expect(yesterday.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(yesterday.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(getLeadDateRangeBounds("this_month").startDate).toMatch(/^\d{4}-\d{2}-01$/);
  });
});
