/** The frame of the page: the name, the state of the connection, the tabs, and one view at a time. */
import type { ComponentType } from "preact";
import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { idOf, TABS } from "./address.js";
import type { App, Tab } from "./contracts.js";
import { shown } from "./files/text.js";
import { heldKeys } from "./held.js";
import { hiddenJobs } from "./hidden.js";
import { CardView } from "./views/Card.js";
import { Connection } from "./views/Connection.js";
import { FirmwareView } from "./views/Firmware.js";
import { BugReport, FirmwareSource, Notes, PageSource } from "./views/bits.js";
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

export function Page({ app }: { app: App }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    again(undefined); // what changed between the first drawing and now
    return app.subscribe(() => again(undefined));
  }, [app]);
  const unit = app.unit;
  useEffect(() => unit?.keys.subscribe(() => again(undefined)), [unit]);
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
  const step = (by: number) => {
    const next = TABS[(TABS.indexOf(app.tab) + by + TABS.length) % TABS.length] ?? "Start";
    app.go(next);
    document.getElementById(`tab-${idOf(next)}`)?.focus();
  };
  const View = VIEWS[app.tab];
  const u = app.unit;
  const phase = u?.session.status.phase, job = u?.session.busy.holds("job");
  const held = u ? heldKeys(u.keys.state(), app.tab === "Panel") : [];
  const link = phase === "checking" ? "asking" : phase === "unplugged" ? "unplugged" : "no answer";
  return (
    <>
      <header>
        <Wordmark />
        <span class="status" role="status">
          <span class={`dot ${phase === "ready" ? "on" : phase ? "wait" : ""}`} />
          {!u ? "Not connected" : `${u.kind === "demo" ? "Demo unit" : "Your unit"} ·  ${u.info && phase === "ready" ? `PyraOS ${shown(u.info.version)}` : link}`}
        </span>
        {u?.session.status.busy && <span class="status">{u.session.status.busy}</span>}
        {u && held.length > 0 && <button class="btn small" id="held" onClick={() => u.releaseAll()}>Held: {held.join(", ")}. Let go</button>}
        {u && <button class="btn small" id="disconnect" disabled={!!job} onClick={() => void app.disconnect()}>Disconnect</button>}
      </header>
      <nav role="tablist" aria-label="Parts of the page" onKeyDown={(e) => (e.key === "ArrowRight" ? step(1) : e.key === "ArrowLeft" && step(-1))}>
        {TABS.map((t) => (
          <button key={t} role="tab" id={`tab-${idOf(t)}`} aria-selected={t === app.tab} aria-controls="view" tabIndex={t === app.tab ? 0 : -1} onClick={(e) => {
            if (e.detail) e.currentTarget.blur(); // by mouse: the panel's keys are free at once
            app.go(t);
          }}>{t}</button>
        ))}
      </nav>
      {app.message && <p class="notice" role="alert">{app.message}</p>}
      {away && job && <p class="notice" role="alert" id="hidden-job">This tab was in the background, and the work goes on there: {job}. Leave the tab open until it has ended.</p>}
      <main>
        {app.tab !== "Firmware" && app.tab !== "Help" && <Connection app={app} />}
        <div id="view" role="tabpanel" aria-labelledby={`tab-${idOf(app.tab)}`}>
          <View app={app} />
        </div>
      </main>
      <footer>
        <b><BugReport app={app}>Report a bug</BugReport></b> · Source code: <FirmwareSource>the firmware</FirmwareSource> · <PageSource>this page</PageSource> · <Notes>technical notes</Notes>
      </footer>
    </>
  );
}
