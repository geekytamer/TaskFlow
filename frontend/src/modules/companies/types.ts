import type { CompanyBranding } from '@/modules/branding/brand';

export interface Company {
  id: string;
  name: string;
  website?: string;
  address?: string;
  logoUrl?: string;
  legalName?: string;
  taxNumber?: string;
  payrollAccount?: string;
  payrollBankCode?: string;
  registrationNumber?: string;
  phone?: string;
  email?: string;
  city?: string;
  country?: string;
  taxDetails?: string;
  /** Modules the platform super admin switched off for this company. */
  disabledModules?: string[];
  /** A TaskFlow Academy practice company (only its trainee sees it). */
  isTraining?: boolean;
  /** A group that only gathers its companies' registers: nothing legal is made in it. */
  isUmbrella?: boolean;
  /** In a group, but its work (tasks, finance, sales...) stays its own. */
  keepsSeparate?: boolean;
  /** The company whose contact book this one uses: the group's when it shares the group's work (phase 3). */
  contactBookId?: string;
  trainingOwnerUserId?: string;
  /** The company's own look in the app; absent = TaskFlow's. */
  branding?: CompanyBranding;
  /** The group company this one sits under; absent = a top company. */
  parentCompanyId?: string;
}

export interface Position {
    id: string;
    title: string;
    companyId?: string;
}
