/** The browser's question before the page is closed or loaded again, for what would be lost with it. */
import { warnOnLeave } from "jtx-panel-kit/core/guards";

type Win = NonNullable<Parameters<typeof warnOnLeave>[0]>;
/** Asks for as long as `lose` is true; looked at each time `it` tells of a change. */
export function askBeforeLeaving(it: { subscribe(fn: () => void): () => void }, lose: () => boolean, win?: Win | null): () => void {
  let stop: (() => void) | null = null;
  const set = (now: boolean) => {
    if (now === !!stop) return;
    if (now) stop = warnOnLeave(win);
    else (stop?.(), (stop = null));
  };
  const off = it.subscribe(() => set(lose()));
  set(lose());
  return () => (off(), set(false));
}
