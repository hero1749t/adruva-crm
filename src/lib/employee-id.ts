export const MAX_DEPARTMENTS = 10;
export const MAX_SUB_DEPARTMENTS = 10;

export interface CrmDepartment {
  id: string;
  name: string;
  code: string; // A..J
  sort_index: number; // 0..9
  description: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrmSubDepartment {
  id: string;
  department_id: string;
  name: string;
  code: string; // 01..10
  sort_index: number; // 1..10
  description: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Returns the 4-digit Indian Financial Year start year (Apr-Mar) in IST.
 * E.g. 2026-12-19 -> 2026, 2027-03-31 -> 2026, 2027-04-01 -> 2027.
 */
export function getFinancialYearStart(date: Date = new Date()): number {
  const istString = date.toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
  const istDate = new Date(istString);
  const year = istDate.getFullYear();
  const month = istDate.getMonth() + 1;
  return month >= 4 ? year : year - 1;
}

/** Maps 0-based department slot (0..9) to A..J. */
export function departmentIndexToCode(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_DEPARTMENTS) {
    throw new Error(`Department index must be between 0 and ${MAX_DEPARTMENTS - 1}`);
  }
  return String.fromCharCode(65 + index);
}

/** Maps 1-based sub-department slot (1..10) to 01..10. */
export function subDepartmentIndexToCode(index: number): string {
  if (!Number.isInteger(index) || index < 1 || index > MAX_SUB_DEPARTMENTS) {
    throw new Error(`Sub-department index must be between 1 and ${MAX_SUB_DEPARTMENTS}`);
  }
  return String(index).padStart(2, "0");
}

/**
 * Formats the continuous 4-part Employee ID with no hyphens:
 * FY(4) + Dept(A-J) + SubDept(01-10) + Seq(0001).
 */
export function formatEmployeeId(params: {
  fyStartYear?: number;
  deptCode: string;
  subDeptCode: string;
  sequence: number;
}): string {
  const fy = params.fyStartYear ?? getFinancialYearStart();
  const dept = params.deptCode.trim().toUpperCase();
  const sub = params.subDeptCode.trim().padStart(2, "0");

  if (!/^[A-J]$/.test(dept)) {
    throw new Error(`Invalid department code "${dept}" (expected A–J)`);
  }
  if (!/^(0[1-9]|10)$/.test(sub)) {
    throw new Error(`Invalid sub-department code "${sub}" (expected 01–10)`);
  }
  if (!Number.isInteger(params.sequence) || params.sequence < 1 || params.sequence > 9999) {
    throw new Error("Employee sequence must be between 1 and 9999");
  }

  return `${fy}${dept}${sub}${String(params.sequence).padStart(4, "0")}`;
}

export function buildEmployeeIdPreview(deptCode?: string, subDeptCode?: string, date: Date = new Date()): string | null {
  if (!deptCode || !subDeptCode) return null;
  if (!/^[A-J]$/.test(deptCode) || !/^(0[1-9]|10)$/.test(subDeptCode)) return null;
  return `${getFinancialYearStart(date)}${deptCode}${subDeptCode}XXXX`;
}
