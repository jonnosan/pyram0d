/** What is wrong with the connection, in words, with the way on (row W10). Nothing while all is well. */
import { useEffect, useReducer } from "preact/hooks";
import { useLive } from "jtx-panel-kit/app/live";
import { Trouble as KitTrouble } from "jtx-panel-kit/app/Trouble";
import { PortPicker } from "jtx-panel-kit/view/PortPicker";
import type { App } from "../contracts.js";
import { shown } from "../files/text.js";
import { traffic } from "../files/traffic.js";
import { Go } from "./bits.js";
import { useWork } from "./files-common.js";
import { Live } from "./SysEx.js";

/** The owner's choice of ports, with a word on which one is likely. */
export function Ports({ app }: { app: App }) {
  const { ports } = app;
  useLive((again) => ports?.watchList(again) ?? (() => undefined), [ports]); // the hint below; the lists look after themselves
  if (!ports) return null;
  const none = !ports.ports("output").length || !ports.ports("input").length;
  return (
    <div class="kit" id="ports">
      <PortPicker ports={ports} />
      <p class="mute">{none
        ? "The browser sees no MIDI port. Is the Pyramid on, its USB lead in, and SETTINGS, MISC, USB ON when it was switched on? The list fills by itself."
        : "On its own USB lead the Pyramid has a port of its own: choose that one twice. The page never changes ports by itself."}</p>
    </div>
  );
}

/** True when it has been so for `ms`: one lost answer is no news. `since` lives in the model, so a tab opened later knows at once. */
function useLasting(since: number | null, ms: number) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const left = since === null ? 0 : ms - (performance.now() - since);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => again(0), left + 5);
    return () => clearTimeout(t);
  }, [since]);
  return since !== null && left <= 0;
}

function Trouble({ app }: { app: App }) {
  const u = app.unit, demo = app.demo;
  const silent = useLasting(u ? app.silentSince : null, 1200);
  if (!u) return null;
  if (u.info && !u.info.features)
    return (
      <div class="trouble" id="unknown-version">
        <h2>This page doesn't know the firmware {shown(u.info.version) || "on this unit"}</h2>
        <p>So it only goes on asking whether the unit is still there, and sends nothing else. Load the page again: there may be a newer one. Or go back to Squarp's 4.03 with a card reader, and then put ours on: the Firmware tab has both.</p>
        <div class="row"><Go app={app} to="Firmware">Firmware</Go></div>
      </div>
    );
  if (app.ports?.link === "failed") return <div class="trouble" id="port-failed"><h2>The MIDI port didn't open</h2><p>{app.ports.problem}</p><Ports app={app} /></div>;
  if (u.session.status.phase === "unplugged")
    return <div class="trouble" id="unplugged"><h2>Unplugged</h2><p>The Pyramid's port has gone: it was switched off, or its lead is out. The page waits for the same port and goes on by itself. It sends nothing meanwhile.</p></div>;
  if (!silent) return null;
  if (demo)
    return (
      <div class="trouble" id="silent">
        <h2>The demo unit doesn't answer</h2>
        <p>{!demo.on ? "It is switched off."
          : demo.firmware === "original" ? "It has its original firmware, and that doesn't answer this page. A real Pyramid does the same. The Firmware tab shows how ours goes on."
          : "A real Pyramid does this when its lead is out, when USB was OFF at power-on, or just after an update: then it needs switching off and on once more. The page goes on asking."}</p>
        <div class="row"><Go app={app} to="Firmware">Firmware</Go></div>
      </div>
    );
  if (app.answered)
    return <div class="trouble" id="silent"><h2>The Pyramid stopped answering</h2><p>Is it on, and its lead in? The page goes on asking and picks up by itself. If a button was held from here, press it once on the Pyramid.</p></div>;
  return (
    <div class="trouble" id="silent">
      <h2>Nothing answers on this port</h2>
      <ol>
        <li><b>It has Squarp's own firmware.</b> Look in SETTINGS, INFO (hold 2ND and press FX): without PYRAM0D or M3 there, it can't answer this page. <button class="link" id="to-firmware" onClick={() => app.go("Firmware")}>Put ours on</button>.</li>
        <li><b>USB was OFF when it was switched on.</b> On the Pyramid: 2ND and FX, MISC, USB to ON; then SAVE, SAVE SETTINGS. Switch it off and on. This page can't change that setting, since it needs USB to reach it.</li>
        <li><b>It was just updated.</b> Switch it off and on once more.</li>
        <li><b>It is another port.</b> Choose the Pyramid's own, for both directions.</li>
        <li><b>Another program has the port,</b> such as a DAW or another tab. Close it, and choose the port again.</li>
        <li><b>The lead only charges.</b> Try another one, straight to the computer.</li>
      </ol>
      <Ports app={app} />
      <p class="mute">The page goes on asking. Until our firmware answers it sends nothing but that one question.</p>
    </div>
  );
}

/** Another tab has the Pyramid: this one sends nothing, and may ask for it. On every tab. */
export const Elsewhere = ({ app }: { app: App }) => (app.link.elsewhere ? <div class="trouble"><KitTrouble link={app.link} causes={null} /></div> : null);

/** A job that was cut off is said whatever else is wrong. */
export function Connection({ app }: { app: App }) {
  const unfinished = app.unfinished && app.unit && (
    <div class="trouble" id="unfinished">
      <h2>The last card job was cut off</h2>
      <p>This page was closed while it did this: <b>{shown(app.unfinished)}</b>. The card may hold a file or a folder that isn't whole. Do the same thing again: it goes on, or says what is there. If it was the firmware file, don't switch on with the encoder held before that.</p>
      <div class="row"><Go app={app} to="Card">Look at the card</Go><Go app={app} to="Firmware">Firmware</Go><button class="btn" id="unfinished-ok" onClick={() => app.seenUnfinished()}>I have seen to it</button></div>
    </div>
  );
  const t = useWork(traffic(app));
  // Its own tab shows it anyway, and the Panel tab below the drawing, so that this doesn't move under somebody's hand. Elsewhere only what the
  // owner may not know of: it was going on before this page came
  const found = app.tab !== "SysEx" && app.tab !== "Panel" && t.found && t.doing !== "" && (
    <div id="sysex-going-on"><Live app={app} t={t} /></div>
  );
  return <>{unfinished}<Elsewhere app={app} /><Trouble app={app} />{found}</>;
}
