/** A long job while the tab is in the background: it goes on, the tab's title says so where it can still be seen, and the page says it when it
 *  is looked at again. */
import type { Busy } from "../kit/src/core/busy.js";

interface Doc {
  title: string;
  visibilityState: string;
  addEventListener(t: "visibilitychange", fn: () => void): void;
  removeEventListener(t: "visibilitychange", fn: () => void): void;
}
export const TITLES = { working: "Still working, leave this tab open: pyram0d", ended: "Card work has ended: pyram0d" } as const;

/** `away(true)` once the tab was hidden during a job, `away(false)` when that job has ended. */
export function hiddenJobs(busy: Busy, away: (on: boolean) => void, doc: Doc = document): () => void {
  const title = doc.title;
  let was = false;
  const look = () => {
    const job = !!busy.holds("job"), hidden = doc.visibilityState === "hidden";
    if (job && hidden) {
      doc.title = TITLES.working;
      if (!was) away((was = true));
    } else if (!hidden) doc.title = title;
    else if (was) doc.title = TITLES.ended;
    if (!job && was) away((was = false));
  };
  const off = busy.subscribe(look);
  doc.addEventListener("visibilitychange", look);
  return () => {
    off();
    doc.removeEventListener("visibilitychange", look);
    doc.title = title;
  };
}
