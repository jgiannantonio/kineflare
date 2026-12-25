import { visibleSlots, type Filled } from "./logic";
import type { ModelDef, Values } from "./types";

/**
 * Whether the person must confirm that everybody in their files agreed.
 *
 * True for every file in every media slot of every model. Any picture, video or sound can hold a
 * face, a body or a voice, and nothing here can tell which do. That includes files made here: a
 * picture made from somebody's photo still shows them. A new model or slot is covered from the
 * day it is added. Speech and music models take no files, and offer only ready-made voices.
 */
export function needsConsent(model: ModelDef, values: Values, filled: Filled): boolean {
  return visibleSlots(model, values, filled).some((slot) => (filled[slot.id] ?? 0) > 0);
}

/** What the person says yes to, in the window and on Supercomputer's card. */
export const consentWords = {
  title: "Does everyone in it agree?",
  body: "This uses your files. If they show or sound like a real person, you need that person's permission. If nobody is in them, you can go on.",
  confirm: "I have permission",
} as const;
