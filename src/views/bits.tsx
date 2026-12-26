/** Small pieces that several tabs use. */
import type { ComponentChildren } from "preact";
import type { App } from "../contracts.js";
import { SOURCE_WORDS, SQUARP_PAGE, TROUBLES, type Trouble, type TroubleId } from "../firmware/index.js";
import { reportUrl } from "../report.js";
import { labelOf, TRIALS, type TrialId } from "../tried.js";

/** The label of one row of tried.ts; nothing once that part was done on a unit through the page. */
export function Untested({ id }: { id: TrialId }) {
  const l = labelOf(TRIALS[id].state);
  return l ? <span class="untested" title={`${TRIALS[id].part}. So far: ${TRIALS[id].how}.`}>{l}</span> : null;
}
export const Out = ({ to, children }: { to: string; children: ComponentChildren }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;
const GH = "https://github.com/jonnosan/";
export const firmwareNow = ({ unit: u }: App) => u ? `${u.kind === "demo" ? "demo unit" : "own unit"}, ${u.info ? `PyraOS ${u.info.version}` : "no answer"}` : "not connected";
export const BugReport = ({ app, children = "report a bug" }: { app: App; children?: ComponentChildren }) => <Out to={reportUrl(`pyram0d ${__VERSION__}`, firmwareNow(app))}>{children}</Out>;
export const FirmwareSource = ({ children }: { children: ComponentChildren }) => <Out to={`${GH}pyram0d/tree/main/firmware`}>{children}</Out>;
export const PageSource = ({ children }: { children: ComponentChildren }) => <Out to={`${GH}pyram0d`}>{children}</Out>;
export const Notes = ({ children }: { children: ComponentChildren }) => <Out to={`${GH}jtx-undocumented-midi-details/tree/main/pyramid`}>{children}</Out>;
export const Manual = ({ children }: { children: ComponentChildren }) => <Out to="https://squarp.net/legacy/pyramid/">{children}</Out>;
export const SquarpPage = () => <Out to={SQUARP_PAGE}>Squarp's firmware page</Out>;

/** What you see, what to try. `only`: these, in this order. */
export function Troubles({ only, id }: { only?: readonly TroubleId[]; id?: string }) {
  const rows: readonly Trouble[] = only ? only.flatMap((o) => TROUBLES.filter((t) => t.id === o)) : TROUBLES;
  return (
    <table class="troubles" {...(id ? { id } : {})}>
      <thead><tr><th>What you see</th><th>What to try, most likely first</th></tr></thead>
      <tbody>{rows.map((t) => (
        <tr key={t.id}><td>{t.see}<small>{SOURCE_WORDS[t.source]}</small></td><td><ol>{t.try.map((s) => <li key={s}>{s}</li>)}</ol></td></tr>
      ))}</tbody>
    </table>
  );
}
export const Go = ({ app, to, id, main, children }: { app: App; to: App["tab"]; id?: string; main?: boolean; children: ComponentChildren }) => (
  <button class={`btn ${main ? "main" : ""}`} {...(id ? { id } : {})} onClick={() => app.go(to)}>{children}</button>
);
