import { describe, expect, it } from "vitest";
import {
  buildEmployeeIdPreview,
  departmentIndexToCode,
  formatEmployeeId,
  getFinancialYearStart,
  subDepartmentIndexToCode,
} from "@/lib/employee-id";

describe("Employee ID & Department/Sub-Department formatting", () => {
  it("computes Indian financial year start (Apr-Mar in IST)", () => {
    expect(getFinancialYearStart(new Date("2026-12-19T10:00:00+05:30"))).toBe(2026);
    expect(getFinancialYearStart(new Date("2027-03-31T23:00:00+05:30"))).toBe(2026);
    expect(getFinancialYearStart(new Date("2027-04-01T00:30:00+05:30"))).toBe(2027);
  });

  it("maps department creation indices 0..9 to A..J and rejects 10+", () => {
    expect(departmentIndexToCode(0)).toBe("A");
    expect(departmentIndexToCode(1)).toBe("B");
    expect(departmentIndexToCode(9)).toBe("J");
    expect(() => departmentIndexToCode(-1)).toThrow();
    expect(() => departmentIndexToCode(10)).toThrow();
  });

  it("maps sub-department creation indices 1..10 to 01..10 and rejects >10", () => {
    expect(subDepartmentIndexToCode(1)).toBe("01");
    expect(subDepartmentIndexToCode(3)).toBe("03");
    expect(subDepartmentIndexToCode(10)).toBe("10");
    expect(() => subDepartmentIndexToCode(0)).toThrow();
    expect(() => subDepartmentIndexToCode(11)).toThrow();
  });

  it("formats continuous 4-part Employee ID without hyphens", () => {
    expect(
      formatEmployeeId({
        fyStartYear: 2026,
        deptCode: "A",
        subDeptCode: "01",
        sequence: 1,
      })
    ).toBe("2026A010001");

    expect(
      formatEmployeeId({
        fyStartYear: 2026,
        deptCode: "C",
        subDeptCode: "03",
        sequence: 15,
      })
    ).toBe("2026C030015");
  });

  it("builds preview format for selected department and sub-department", () => {
    expect(buildEmployeeIdPreview("A", "01", new Date("2026-12-19T10:00:00+05:30"))).toBe("2026A01XXXX");
    expect(buildEmployeeIdPreview("", "01")).toBeNull();
  });
});
