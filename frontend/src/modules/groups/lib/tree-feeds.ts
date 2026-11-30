/**
 * What a person may do in each company of a tree, as answers come in. Pure, so
 * the rules are tested: a company not answered is closed, a refusal is an
 * answer, and a failed question keeps what was known before.
 */
import type { MyPermissions } from '@/lib/permissions';

export type Answer = { feed: MyPermissions } | { refused: true } | { failed: true };
export type Known = Record<string, MyPermissions | null>;

/** Merges a round of answers; ids no longer asked about are dropped. */
export function mergeAnswers(known: Known, answers: Record<string, Answer>): Known {
  const out: Known = {};
  for (const [id, a] of Object.entries(answers)) {
    if ('feed' in a) out[id] = a.feed;
    else if ('refused' in a) out[id] = null;
    else if (id in known) out[id] = known[id];
  }
  return out;
}

export const unanswered = (known: Known, ids: readonly string[]): string[] => ids.filter((id) => !(id in known));
