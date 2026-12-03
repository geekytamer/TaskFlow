import { apiFetch, isApiError } from '@/lib/api-client';
import type { Company, Position } from '@/modules/companies/types';

export async function getCompanies(): Promise<Company[]> {
  return apiFetch<Company[]>('/companies');
}

export async function getCompanyById(id: string): Promise<Company | undefined> {
  if (!id) return undefined;
  try {
    return await apiFetch<Company>(`/companies/${id}`);
  } catch (error) {
    if (isApiError(error) && error.status === 404) {
      return undefined;
    }
    console.error(`Error fetching company ${id}`, error);
    throw error;
  }
}

export async function createCompany(companyData: Omit<Company, 'id'>): Promise<Company> {
  return apiFetch<Company>('/companies', {
    method: 'POST',
    body: JSON.stringify(companyData),
  });
}

/** A company inside a group that keeps its own work (super admin). */
/** Moves a company under a group (keepsSeparate set in the same step), or to the top with null. */
export async function setCompanyParent(companyId: string, parentCompanyId: string | null, keepsSeparate?: boolean): Promise<Company> {
  return apiFetch<Company>(`/companies/${companyId}/parent`, {
    method: 'PUT',
    body: JSON.stringify(parentCompanyId ? { parentCompanyId, keepsSeparate } : { parentCompanyId: null }),
  });
}

export async function setCompanyKeepsSeparate(companyId: string, keepsSeparate: boolean): Promise<Company> {
  return apiFetch<Company>(`/companies/${companyId}/keeps-separate`, {
    method: 'PUT',
    body: JSON.stringify({ keepsSeparate }),
  });
}

export async function updateCompany(
  companyId: string,
  companyData: Partial<Omit<Company, 'id'>>,
): Promise<Company> {
  return apiFetch<Company>(`/companies/${companyId}`, {
    method: 'PUT',
    body: JSON.stringify(companyData),
  });
}

export async function deleteCompany(
  companyId: string,
  options: { cascade?: boolean } = {},
): Promise<void> {
  const query = options.cascade ? '?cascade=true' : '';
  await apiFetch(`/companies/${companyId}${query}`, { method: 'DELETE' });
}

export async function getPositions(): Promise<Position[]> {
  return apiFetch<Position[]>('/positions');
}

export async function getPositionById(id: string): Promise<Position | undefined> {
  if (!id) return undefined;
  try {
    return await apiFetch<Position>(`/positions/${id}`);
  } catch (error) {
    if (isApiError(error) && error.status === 404) {
      return undefined;
    }
    console.error(`Error fetching position ${id}`, error);
    throw error;
  }
}

export async function createPosition(positionData: Omit<Position, 'id'>): Promise<Position> {
  return apiFetch<Position>('/positions', {
    method: 'POST',
    body: JSON.stringify(positionData),
  });
}

/** Renames a shared position (super admin only on the server). */
export async function updatePosition(positionId: string, title: string): Promise<Position> {
  return apiFetch<Position>(`/positions/${positionId}`, { method: 'PUT', body: JSON.stringify({ title }) });
}

export async function deletePosition(positionId: string): Promise<void> {
  await apiFetch(`/positions/${positionId}`, { method: 'DELETE' });
}
