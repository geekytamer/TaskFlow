import type { User } from '@/modules/users/types';

/**
 * Whether a person works in a company: the companies they belong to, and every
 * company for a super admin (the server treats them as its Admin without
 * adding them to it; backend store.actingUser).
 */
export function isCompanyMember(user: Pick<User, 'companyRoles' | 'companyIds' | 'isSuperAdmin'> | null | undefined, companyId: string | null | undefined): boolean {
  if (!user || !companyId) return false;
  if (user.isSuperAdmin) return true;
  if (user.companyRoles && user.companyRoles.length > 0) {
    return user.companyRoles.some((role) => role.companyId === companyId);
  }
  return (user.companyIds || []).includes(companyId);
}
