export type UserRole = 'Admin' | 'Manager' | 'Employee' | 'Accountant';

export interface CompanyRoleAssignment {
  companyId: string;
  role: UserRole;
  positionId?: string;
}

export type CommissionBasis = 'Revenue' | 'Paid Amount' | 'Profit';

export interface User {
  id: string;
  name: string;
  /** Two-language names; `name` stays filled (spec 2026-11-10-bilingual-names-design). */
  nameAr?: string;
  nameEn?: string;
  email: string;
  role: UserRole; // primary/default; company-specific role may differ per companyRoles
  companyIds: string[];
  positionId?: string; // legacy
  companyRoles?: CompanyRoleAssignment[];
  avatar?: string;
  // Platform super-admin flag
  isSuperAdmin?: boolean;
  /** The one person who decides who is a super admin. */
  isPlatformOwner?: boolean;
  /** On the signed-in person only: decides who is a super admin and what the standard roles hold. */
  controlsPlatform?: boolean;
  /** Where the person works, set by the super admin; null = not set yet. */
  workScope?: import('@/lib/work-scope').WorkScope;
  // Commission profile
  commissionEligible?: boolean;
  defaultCommissionRate?: number;
  defaultCommissionBasis?: CommissionBasis;
  costRatePerHour?: number;
}
