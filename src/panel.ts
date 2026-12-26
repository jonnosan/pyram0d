/** The front panel, from panel.json: the controls once, with their codes, names and lights, and where each one is drawn in two layouts
 *  (`wide` as on a computer, `narrow` for a phone). In `at`, a rectangle is left, top, width, height; an encoder is centre x, y, radius. */
import { keyRules, type Keys, type RawKeyRules, type WheelRule } from "../kit/src/core/keys.js";
import type { Action, Control, Encoder, Key, PanelData, PanelText, PixelScreen, Touch } from "../kit/src/view/types.js";
import { hintOf } from "./keyhelp.js";
import json from "./panel.json";

export type LayoutName = "wide" | "narrow";
type Unplaced<T> = T extends unknown ? Omit<T, "x" | "y" | "w" | "h" | "r"> : never;
type RawControl = Unplaced<Key | Encoder | PixelScreen | Touch>;
interface RawPanel {
  device: string;
  controls: RawControl[];
  layouts: Record<LayoutName, { view: number[]; shapes: PanelData["shapes"]; texts: PanelText[]; at: Record<string, number[]> }>;
  rules: { latchable: number[]; tap: { afterMs: number; forMs: number }; holdMs: number; /** encoder steps that may wait */ most: number };
}
const RAW = json as unknown as RawPanel;

const wheels: Record<string, WheelRule> = {};
for (const c of RAW.controls) if (c.kind === "encoder") wheels[c.id] = { inc: c.inc, dec: c.dec, most: RAW.rules.most };
const raw: RawKeyRules = { latchable: RAW.rules.latchable, tap: RAW.rules.tap, holdMs: RAW.rules.holdMs, wheels };
/** For the kit's `Keys`: taps as one job (a mode button held over 0.1 s does something else), what can be held, the encoders. */
export const RULES = keyRules(raw);

function place(c: RawControl, at: number[] | undefined): Control {
  const [x = 0, y = 0, a = 0, b = 0] = at ?? [];
  if (!at) throw new Error(`panel.json: ${c.id} has no place`);
  if (c.kind === "encoder") return { ...c, x, y, r: a };
  if (c.kind === "key") return { ...c, hint: hintOf(c.id), x: x + a / 2, y: y + b / 2, w: a, h: b };
  return { ...c, x, y, w: a, h: b };
}
export function panelData(layout: LayoutName): PanelData {
  const l = RAW.layouts[layout];
  const [x = 0, y = 0, w = 0, h = 0] = l.view;
  return { device: RAW.device, view: [x, y, w, h], shapes: l.shapes, texts: l.texts, controls: RAW.controls.map((c) => place(c, l.at[c.id])), rules: raw };
}
export const WIDE = panelData("wide");
export const NARROW = panelData("narrow");
/** The narrow one in two drawings: the screen with DATA beside it, which stays in sight, and all the rest, which goes by under it. */
const CUT = 124;
const part = (device: string, from: number, to: number): PanelData => {
  const within = <T extends { y: number }>(all: T[]) => all.filter((x) => x.y >= from && x.y < to), [x, , w] = NARROW.view;
  return { ...NARROW, device, view: [x, from, w, to - from], shapes: within(NARROW.shapes), texts: within(NARROW.texts), controls: within(NARROW.controls) };
};
export const NARROW_TOP = part(`${RAW.device}, top of the`, 0, CUT);
export const NARROW_REST = part(RAW.device, CUT, NARROW.view[3]);
const byId = new Map(WIDE.controls.map((c) => [c.id, c]));

/** What a hand did on the drawing, to `Keys`. False if it is not for them (the touchpad: `Unit.touch`). A key's Shift is not a latch here:
 *  on this page Shift is 2ND. `latch`: the page's own "stays held" is on for this key. */
export function hands(keys: Keys, id: string, a: Action, latch = false): boolean {
  const c = byId.get(id);
  const code = c?.kind === "key" ? c.code : c?.kind === "encoder" ? c.click : undefined;
  if (a.do === "turn") return c?.kind === "encoder" && (keys.turn(a.steps, id), true);
  if (code === undefined) return false;
  if (a.do === "down") return (keys.down(code, { latch }), true);
  if (a.do === "up") return (keys.up(code), true);
  if (a.do === "press") return (keys.press(code), true);
  return false;
}
