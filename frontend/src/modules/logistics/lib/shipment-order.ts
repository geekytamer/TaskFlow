/**
 * One list of a whole group's shipments, in the order each company's list
 * already uses: latest due (ETA, else ETD, else when it was added) first.
 */
export interface DatedShipment { eta: string | null; etd: string | null; createdAt?: string | null }

const dueKey = (s: DatedShipment): string => s.eta || s.etd || s.createdAt || '';

export function shipmentsInOrder<T extends DatedShipment>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => dueKey(b).localeCompare(dueKey(a)));
}
