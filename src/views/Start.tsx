import { useState } from "preact/hooks";
import { Start, type Card } from "jtx-panel-kit/app/Start";
import type { App } from "../contracts.js";
import { bench } from "../firmware/bench.js";
import { stepsOf } from "../firmware/index.js";
import { noMidi } from "../model.js";
import { Wordmark } from "../wordmark.js";
import { Go, Untested } from "./bits.js";
import { Ports } from "./Connection.js";
import { useWork } from "./files-common.js";

/** Three ways in, in the kit's start screen. Without MIDI in the browser the demo comes first. */
export function StartView({ app }: { app: App }) {
  const no = app.demoOnly ? "This file holds only the demo unit." : noMidi(app.support), real = app.unit?.kind === "real" ? app.unit : null;
  const mine: Card = {
    id: "mine", title: "My Pyramid is ready", text: "It has our firmware on it. To check, hold 2ND on the Pyramid, press FX and choose INFO: it says PYRAM0D, or 4.03-M3.",
    children: no ? null
      : real?.info?.features ? <Go app={app} to="Panel" id="mine" main>Open its panel</Go>
      : real && app.silentSince !== null && real.session.status.phase !== "unplugged" ? <p id="see-above">The page is asking on the ports you chose. If nothing answers, it says so above, and you can choose others there.</p>
      : app.ports ? <Ports app={app} />
      : <button class="btn main" id="mine" onClick={() => void app.connect()}>Connect…</button>,
  };
  const demo: Card = {
    id: "demo", title: "Try it without a Pyramid", text: "A demo unit with nearly every button working. No sound: a Pyramid makes none by itself.",
    children: <button class="btn main" id="demo" onClick={() => app.startDemo()}>Start the demo</button>,
  };
  const b = useWork(bench(app)), kept = app.demo || app.demoOnly || b.journey ? null : b.keeps;
  const [half, ask] = useState(false), [refused, say] = useState("");
  /** To the first step for a Pyramid with its original firmware; the demo unit, if it is there, was only to try. */
  const original = () => {
    if (app.demoOnly) {
      // there is nothing but the demo here: the steps are practised
      if (!b.journey) {
        app.startDemo({ firmware: "original" });
        b.start("install", "reader");
      }
    } else if (app.demo) {
      if (b.journey && b.journey.at !== b.journey.steps[0]?.id && !b.journey.last) return ask(true);
      return say(b.startOwn() ?? "");
    } else if (!b.journey && !b.keeps && !app.unit?.info) b.start("install", "reader"); // unless something is connected that has our firmware, or was begun already
    app.go("Firmware");
  };
  const stock: Card = {
    id: "original", title: "My Pyramid still has its original firmware",
    text: <>Allow half an hour, with its SD card and a card reader. Your projects stay, and there is a way back. An update erases the saved settings: the steps say what to note. <Untested id="install" /></>,
    children: <>
      {kept && <p id="kept">You were at step {(stepsOf(kept.route, kept.via)?.findIndex((x) => x.id === kept.step) ?? 0) + 1}. You can go on from there.</p>}
      {!half ? <button class="btn main" id="original" onClick={original}>Show me how</button>
        : <div id="half-way"><p>You are half-way through the steps on the demo unit. Your own Pyramid begins at the first step, and the demo unit goes.</p>
            <div class="row"><button class="btn main" id="half-own" onClick={() => say(b.startOwn() ?? "")}>Begin with my own</button>
              <button class="btn" id="half-demo" onClick={() => app.go("Firmware")}>Go on with the demo</button></div></div>}
      {refused && <p class="bad" role="alert">{refused}</p>}
    </>,
  };
  return (
    <Start
      name={<Wordmark />} lead="Work your Squarp Pyramid from the browser"
      text="Its screen, lights, buttons, encoders and SD card, over one USB lead. It needs our free add-on to PyraOS 4.03 on the unit."
      cant={no && <span id="no-midi">{no}</span>} demo={demo} cards={[mine, stock]}
      small="Chrome or Edge on a computer or Android, or Firefox on a computer. In Safari and on an iPhone only the demo works. Not made or endorsed by Squarp Instruments."
    />
  );
}
