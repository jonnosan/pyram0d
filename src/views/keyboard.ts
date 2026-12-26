/** The computer's keys on the Panel tab. By place, not by letter, so that they are the same on every keyboard. */
export const SHORTCUTS: ReadonlyMap<string, string> = new Map([
  ["Enter", "enc"], ["NumpadEnter", "enc"], ["Space", "play"], ["ShiftLeft", "second"], ["ShiftRight", "second"],
  ...Array.from({ length: 8 }, (_, i): [string, string] => [`Digit${i + 1}`, `pad${i + 1}`]),
  ..."QWERTYUI".split("").map((c, i): [string, string] => [`Key${c}`, `pad${i + 9}`]),
]);
export const TURNS: ReadonlyMap<string, number> = new Map([["ArrowUp", 1], ["ArrowRight", 1], ["ArrowDown", -1], ["ArrowLeft", -1]]);

export interface Hands {
  down(key: string): void;
  up(key: string): void;
  turn(steps: number): void;
}
/** Listens until the returned function is called; whatever is held then is let go. Somebody who goes through the page with the Tab key works the
 *  drawn controls themselves, so there these keys keep their usual meaning; they work after a click, or with nothing chosen. A click on an encoder chooses
 *  it: the arrows and Enter are then for that one, and for DATA at any other time. */
export function listen(hands: Hands, win: Window = window): () => void {
  const held = new Map<string, string>();
  let byHand = true;
  const free = () => {
    const el = win.document.activeElement;
    if (!el || el === win.document.body) return true;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return false;
    return byHand;
  };
  const down = (e: KeyboardEvent) => {
    if (e.key === "Tab") byHand = false;
    if (e.ctrlKey || e.metaKey || e.altKey || !free()) return;
    const key = SHORTCUTS.get(e.code), steps = TURNS.get(e.code);
    if (!key && !steps) return;
    // the encoder that was clicked last has the focus: it is the one that these turn and press
    if ((steps || key === "enc") && win.document.activeElement?.closest(".encoder")) return;
    e.preventDefault();
    e.stopPropagation();
    if (steps) return hands.turn(steps);
    if (!key || e.repeat || held.has(e.code)) return;
    if (![...held.values()].includes(key)) hands.down(key);
    held.set(e.code, key);
  };
  const up = (e: KeyboardEvent) => {
    const key = held.get(e.code);
    if (!key) return;
    e.preventDefault();
    e.stopPropagation();
    held.delete(e.code);
    if (![...held.values()].includes(key)) hands.up(key);
  };
  const all = () => {
    for (const k of new Set(held.values())) hands.up(k);
    held.clear();
  };
  const point = () => (byHand = true);
  win.addEventListener("keydown", down, true);
  win.addEventListener("keyup", up, true);
  win.addEventListener("blur", all);
  win.addEventListener("pointerdown", point, true);
  return () => {
    all();
    win.removeEventListener("keydown", down, true);
    win.removeEventListener("keyup", up, true);
    win.removeEventListener("blur", all);
    win.removeEventListener("pointerdown", point, true);
  };
}
