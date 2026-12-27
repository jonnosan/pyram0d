/** The page in the kit's frame (Shell): the name, the state of the connection, the tabs, and one view at a time. */
import type { ComponentType } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { useLive } from "jtx-panel-kit/app/live";
import { Notice, Shell } from "jtx-panel-kit/app/Shell";
import { idOf, placeOf, TABS } from "./address.js";
import type { App, Tab } from "./contracts.js";
import { shown } from "./files/text.js";
import { heldKeys } from "./held.js";
import { hiddenJobs } from "./hidden.js";
import { CardView } from "./views/Card.js";
import { Connection, Elsewhere } from "./views/Connection.js";
import { FirmwareView } from "./views/Firmware.js";
import { pageNow, reportOf, SOURCES } from "./views/bits.js";
import { HelpView } from "./views/Help.js";
import { InstrumentsView } from "./views/Instruments.js";
import { LogTab } from "./views/Log.js";
import { PanelView } from "./views/Panel.js";
import { StartView } from "./views/Start.js";
import { SysexView } from "./views/SysEx.js";
import { Wordmark } from "./wordmark.js";

const VIEWS: Readonly<Record<Tab, ComponentType<{ app: App }>>> = {
  Start: StartView, Panel: PanelView, Card: CardView, SysEx: SysexView, Instruments: InstrumentsView, Firmware: FirmwareView, "MIDI log": LogTab, Help: HelpView,
};
const ALL = TABS.map((t) => ({ id: idOf(t), name: t }));

const showAs = (hash: string) => history.replaceState(history.state, "", `#${hash}`);
/** The Shell knows the addresses of tabs only, and would put its own over that of a part of Help (#help-nothing). It looks right after its
 *  children are drawn: this one of them shows it the tab's, and `Page` puts the part's back before anybody sees it. */
function TabAlone({ app }: { app: App }) {
  useLayoutEffect(() => {
    if (app.part) showAs(idOf(app.tab));
  }, [app.tab, app.part]);
  return null;
}

export function Page({ app }: { app: App }) {
  const unit = app.unit;
  useLive((again) => app.subscribe(again), [app]);
  useLive((again) => unit?.keys.subscribe(again) ?? (() => undefined), [unit]);
  useLayoutEffect(() => {
    if (app.part) showAs(app.part);
  }, [app.tab, app.part]);
  // Back and Forward are address.ts's: it holds on to the page while a unit is there
  const go = useMemo(() => (id: string, byHistory?: boolean) => void (byHistory || app.go(placeOf(id).tab)), [app]);
  const [away, setAway] = useState(false);
  useEffect(() => {
    setAway(false);
    return unit ? hiddenJobs(unit.session.busy, setAway) : undefined;
  }, [unit]);
  // whoever came by keyboard and lost the button they pressed goes on from the tab's own button
  const byKey = useRef(false);
  useEffect(() => {
    const key = () => (byKey.current = true), point = () => (byKey.current = false);
    addEventListener("keydown", key, true);
    addEventListener("pointerdown", point, true);
    return () => (removeEventListener("keydown", key, true), removeEventListener("pointerdown", point, true));
  }, []);
  const drawn = useRef("Start");
  useEffect(() => {
    if (drawn.current === app.tab + app.part) return;
    drawn.current = app.tab + app.part;
    const part = app.part ? document.getElementById(app.part) : null;
    if (part) part.scrollIntoView();
    else scrollTo(0, 0);
    const nav = document.querySelector("nav"), t = document.getElementById(`tab-${idOf(app.tab)}`);
    if (nav && t) nav.scrollLeft = t.offsetLeft - (nav.clientWidth - t.offsetWidth) / 2; // on a phone the row of tabs is wider than the page
    if (byKey.current && document.activeElement === document.body) t?.focus({ preventScroll: true });
  }, [app.tab, app.part]);
  const View = VIEWS[app.tab];
  const phase = unit?.session.status.phase, job = unit?.session.busy.holds("job"), { elsewhere } = app.link;
  const held = unit ? heldKeys(unit.keys.state(), app.tab === "Panel") : [];
  const link = phase === "checking" ? "asking" : phase === "unplugged" ? "unplugged" : "no answer";
  return (
    <Shell
      name={<Wordmark />} lamp={phase === "ready" ? "on" : phase || elsewhere ? "wait" : "off"}
      status={unit ? `${unit.kind === "demo" ? "Demo unit" : "Your unit"} ·  ${unit.info && phase === "ready" ? `PyraOS ${shown(unit.info.version)}` : link}` : elsewhere ? "Your unit ·  in use by another tab" : "Not connected"}
      busy={unit?.session.status.busy ?? null}
      actions={(unit || elsewhere) && <>
        {unit && held.length > 0 && <button class="small" id="held" onClick={() => unit.releaseAll()}>Held: {held.join(", ")}. Let go</button>}
        <button class="small" id="disconnect" disabled={!!job} onClick={() => void app.disconnect()}>Disconnect</button>
      </>}
      tabs={ALL} tab={idOf(app.tab)} go={go}
      notices={<>
        {app.message && <Notice alert id="message">{app.message}</Notice>}
        {away && job && <Notice alert id="hidden-job">This tab was in the background, and the work goes on there: {job}. Leave the tab open until it has ended.</Notice>}
      </>}
      about={() => reportOf(app)} sources={SOURCES}
      small={<>{pageNow}. An independent project, not made or endorsed by Squarp Instruments.</>}
    >
      <TabAlone app={app} />
      {app.tab !== "Firmware" && app.tab !== "Help" ? <Connection app={app} /> : <Elsewhere app={app} />}
      <View app={app} />
    </Shell>
  );
}
