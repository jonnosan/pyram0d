/** How far somebody was in the firmware steps, for a page that is loaded again: the way, the step and the ticks, in the browser's store for this
 *  one tab, which goes with the tab. Never the file, and never a tick for something that is true only while somebody says so (guide.ts, `ONLY_NOW`).
 *  Reading and writing are the kit's (install/walk); here are the names. */
import { readKept as read, writeKept, type Kept as WalkKept, type TabStore } from "jtx-panel-kit/install/walk";
import { OURS, stepsOf, type Route, type StepId, type Via } from "./guide.js";

export { tabStore, type TabStore } from "jtx-panel-kit/install/walk";
export interface Kept extends WalkKept {
  route: Route;
  via: Via;
  step: StepId;
  /** the file had been put on the card: the step was one after that */ put: boolean;
}
/** Not "pyram0d.steps": under that name the page before this one keeps another shape, and both can be open in one tab, one after the other. */
export const KEPT = "pyram0d.walk";
/** The version these steps put on: what was kept for another one counts as nothing. */
export const FITS = OURS;
/** A route and a way as one name. */
export const wayOf = (route: Route, via: Via) => `${route}-${via}`;
const apart = (way: string) => way.split("-") as [Route, Via];

/** What was kept, if it still fits this page. */
export function readKept(store: TabStore | null): Kept | null {
  const steps = (way: string) => (way === wayOf(...apart(way)) ? stepsOf(...apart(way)) : null);
  const k = read(store, KEPT, FITS, steps), all = k && steps(k.way);
  if (!k || !all) return null;
  const at = (id: string) => all.findIndex((s) => s.id === id), [route, via] = apart(k.way);
  return { ...k, step: k.step as StepId, route, via, put: at(k.step) > at("put") };
}
export const forgetKept = (store: TabStore | null) => writeKept(store, KEPT, FITS, null);
