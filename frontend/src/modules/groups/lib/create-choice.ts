/**
 * Where a new legal record starts, with a whole group open (phase 4): the one
 * company the person may create in, else nothing chosen yet, so the form's
 * first step asks. Never a remembered or "first in the list" default: that is
 * how records ended up in the wrong company.
 */
export const createStart = (choices: readonly string[]): string => (choices.length === 1 ? choices[0] : '');

/** A chosen company still allowed (the filter or rights may change while the form is open). */
export const stillAllowed = (choices: readonly string[], chosen: string): string => (choices.includes(chosen) ? chosen : '');
