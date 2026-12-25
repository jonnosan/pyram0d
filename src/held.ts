import { keyName } from "./keys.js";
import { keyWords } from "./unit/meaning.js";

/** What to name in the header as held: a key that stays down by itself always; one under a finger only where the drawing isn't in sight. */
export function heldKeys(s: { latched: ReadonlySet<number>; down: ReadonlySet<number> }, panelInSight: boolean): string[] {
  const codes = panelInSight ? [...s.latched] : [...new Set([...s.latched, ...s.down])];
  return codes.map((c) => keyWords(keyName(c) ?? `key ${c}`));
}
