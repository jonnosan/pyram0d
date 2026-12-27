/** Small pieces that several tabs use. */
import type { ComponentChildren } from "preact";
import { Untested as Label } from "jtx-panel-kit/app/Untested";
import type { Report } from "jtx-panel-kit/core/report";
import { BugReport as ToReport, type Sources } from "jtx-panel-kit/view/Links";
import type { App } from "../contracts.js";
import { SOURCE_WORDS, SQUARP_PAGE, TROUBLES, type Trouble, type TroubleId } from "../firmware/index.js";
import { claimOf, labelOf, TRIALS, type TrialId } from "../tried.js";

/** set by the kit's build: the version and its commit */
declare const __BUILD__: string;

/** The label of one row of tried.ts; nothing once that part was done on a unit through the page. */
export const Untested = ({ id }: { id: TrialId }) => <Label of={claimOf(TRIALS[id])}>{labelOf(TRIALS[id].state) ?? ""}</Label>;
export const Out = ({ to, children }: { to: string; children: ComponentChildren }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;
const REPO = "jonnosan/pyram0d", GH = "https://github.com/";
/** For the footer of every tab, and for the links in the text. */
export const SOURCES = { firmware: `${GH}${REPO}/tree/main/firmware`, page: `${GH}${REPO}`, notes: `${GH}jonnosan/jtx-undocumented-midi-details/tree/main/pyramid` } as const satisfies Sources;
export const pageNow = `pyram0d ${__BUILD__}`;
export const firmwareNow = ({ unit: u }: App) => u ? `${u.kind === "demo" ? "demo unit" : "own unit"}, ${u.info ? `PyraOS ${u.info.version}` : "no answer"}` : "not connected";
export const reportOf = (app: App): Report => ({ repo: REPO, page: pageNow, firmware: firmwareNow(app) });
export const BugReport = ({ app, children = "report a bug" }: { app: App; children?: ComponentChildren }) => <ToReport about={() => reportOf(app)}>{children}</ToReport>;
export const FirmwareSource = ({ children }: { children: ComponentChildren }) => <Out to={SOURCES.firmware}>{children}</Out>;
export const PageSource = ({ children }: { children: ComponentChildren }) => <Out to={SOURCES.page}>{children}</Out>;
export const Notes = ({ children }: { children: ComponentChildren }) => <Out to={SOURCES.notes}>{children}</Out>;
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
