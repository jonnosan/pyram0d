/** How far somebody was in the firmware steps, for a page that is loaded again: the way, the step and the ticks, in the browser's store for this
 *  one tab, which goes with the tab. Never the file, and never a tick for something that is true only while somebody says so (guide.ts, `ONLY_NOW`). */
import { OURS, stepsOf, type Route, type StepId, type Via } from "./guide.js";

export interface Kept {
  route: Route;
  via: Via;
  step: StepId;
  /** the file had been put on the card: the step was one after that */ put: boolean;
  ticks: readonly string[];
}
export type TabStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const KEPT = "pyram0d.steps";
export const tabStore = (): TabStore | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null; // switched off by the visitor
  }
};

/** What was kept, if it still fits this page: steps for another version of ours, or anything odd, count as nothing. */
export function readKept(store: TabStore | null): Kept | null {
  try {
    const k = JSON.parse(store?.getItem(KEPT) ?? "null") as (Partial<Kept> & { for?: string }) | null;
    if (!k || k.for !== OURS || !k.route || !k.via || !Array.isArray(k.ticks)) return null;
    const steps = stepsOf(k.route, k.via), at = steps?.findIndex((s) => s.id === k.step) ?? -1;
    if (!steps || at < 1) return null;
    return { route: k.route, via: k.via, step: steps[at]!.id, put: at > steps.findIndex((s) => s.id === "put"), ticks: k.ticks.filter((t) => typeof t === "string") };
  } catch {
    return null;
  }
}
export function writeKept(store: TabStore | null, k: Kept | null) {
  try {
    if (k) store?.setItem(KEPT, JSON.stringify({ for: OURS, ...k }));
    else store?.removeItem(KEPT);
  } catch {
    // full, or switched off: it is only not remembered
  }
}
