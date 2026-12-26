/** The browser's question before the page is closed or loaded again, for what would be lost with it. The kit asks it during a job, with one
 *  listener for everybody: so that the end of a job doesn't end ours, ours is one of its own. */
import { warnOnLeave } from "../kit/src/core/guards.js";

type Ask = (e: { preventDefault(): void; returnValue?: unknown }) => void;
interface Win {
  addEventListener(t: "beforeunload", fn: Ask): void;
  removeEventListener(t: "beforeunload", fn: Ask): void;
}
/** Asks for as long as `lose` is true; looked at each time `it` tells of a change. */
export function askBeforeLeaving(it: { subscribe(fn: () => void): () => void }, lose: () => boolean, win: Win | null = typeof window === "undefined" ? null : window): () => void {
  let mine: Ask | null = null, on = false;
  const own: Win = {
    addEventListener: (t, fn) => win?.addEventListener(t, (mine = (e) => fn(e))),
    removeEventListener: (t) => mine && win?.removeEventListener(t, mine),
  };
  const set = (now: boolean) => {
    if (now !== on) warnOnLeave((on = now), own);
  };
  const off = it.subscribe(() => set(lose()));
  set(lose());
  return () => (off(), set(false));
}
