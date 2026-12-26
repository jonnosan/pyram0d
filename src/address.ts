/** The open tab in the page's address (#card, #firmware, #help), so that Back goes to the tab of before and a tab can be linked to; a part of
 *  the help page too (#help-nothing). Only the piece after # changes: the browser loads nothing, and a job and the connection go on.
 *
 *  Back from the page's first entry would leave the page. While a unit is connected, or files are being written to a card in the computer, it
 *  doesn't: that entry is only gone through, and a new one put after it. At any other time Back leaves, as on any page. */
import type { App, Tab } from "./contracts.js";

export const TABS: readonly Tab[] = ["Start", "Panel", "Card", "SysEx", "Instruments", "Firmware", "MIDI log", "Help"];
export const idOf = (t: Tab) => t.toLowerCase().replace(" ", "-");

/** What stands after the #, as a tab and a part of it; anything else, an old link with nothing there above all, is the start page. */
export function placeOf(hash: string): { tab: Tab; part: string } {
  const h = hash.replace(/^#/, "").toLowerCase();
  if (/^help-[a-z]+$/.test(h)) return { tab: "Help", part: h };
  return { tab: TABS.find((t) => idOf(t) === h) ?? "Start", part: "" };
}

export interface Win {
  location: { hash: string };
  history: { state: unknown; pushState(s: unknown, t: string, url: string): void; replaceState(s: unknown, t: string): void };
  addEventListener(t: "popstate", fn: () => void): void;
  removeEventListener(t: "popstate", fn: () => void): void;
}
/** Which entry of ours this is, from 0; null: one that the browser made (a link inside the page, or an address typed in) */
const nth = (s: unknown) => (typeof s === "object" && s !== null && typeof (s as { nth?: unknown }).nth === "number" ? (s as { nth: number }).nth : null);

/** `work`: what may be at work with no unit connected (the Firmware tab, with a card reader). */
export function followAddress(app: App, win: Win = window as unknown as Win, work?: { readonly running: boolean; subscribe(fn: () => void): () => void }): () => void {
  const { history: h, location: l } = win;
  let at = nth(h.state) ?? 0;
  h.replaceState({ nth: at }, "");
  const add = () => h.pushState({ nth: ++at }, "", `#${app.part || idOf(app.tab)}`);
  const first = placeOf(l.hash);
  if (first.tab !== app.tab || first.part !== app.part) app.go(first.tab, first.part);
  const holds = () => app.unit !== null || !!work?.running;
  let had = holds();
  const changed = () => {
    const there = placeOf(l.hash), came = holds() && !had;
    had = holds();
    if (there.tab !== app.tab || (app.part && there.part !== app.part)) add();
    else if (came && at === 0) add(); // connected, or at work, on the very first entry: one more, or Back would leave
  };
  const moved = () => {
    const n = nth(h.state), to = placeOf(l.hash);
    if (n === null) h.replaceState({ nth: ++at }, "");
    else at = n;
    app.go(to.tab, to.part);
    if (n === 0 && holds()) add();
  };
  const off = app.subscribe(changed), done = work?.subscribe(changed);
  win.addEventListener("popstate", moved);
  return () => (off(), done?.(), win.removeEventListener("popstate", moved));
}
