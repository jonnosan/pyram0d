import { useState } from "preact/hooks";
import type { App } from "../contracts.js";
import { bench } from "../firmware/bench.js";
import { stepsOf } from "../firmware/index.js";
import { noMidi } from "../model.js";
import { Wordmark } from "../wordmark.js";
import { Go, Untested } from "./bits.js";
import { Ports } from "./Connection.js";
import { useWork } from "./files-common.js";

/** Three ways in. Without MIDI in the browser the demo comes first. */
export function StartView({ app }: { app: App }) {
  const no = app.demoOnly ? "This file holds only the demo unit." : noMidi(app.support), real = app.unit?.kind === "real" ? app.unit : null;
  const mine = (
    <div class="card" key="mine">
      <h2>My Pyramid is ready</h2>
      <p class="mute">It has our firmware on it. To check, hold 2ND on the Pyramid, press FX and choose INFO: it says PYRAM0D, or 4.03-M3.</p>
      {no ? <p id="no-midi">{no}</p>
        : real?.info?.features ? <Go app={app} to="Panel" id="mine" main>Open its panel</Go>
        : real && app.silentSince !== null && real.session.status.phase !== "unplugged" ? <p id="see-above">The page is asking on the ports you chose. If nothing answers, it says so above, and you can choose others there.</p>
        : app.ports ? <Ports app={app} />
        : <button class="btn main" id="mine" onClick={() => void app.connect()}>Connect…</button>}
    </div>
  );
  const demo = (
    <div class="card" key="demo">
      <h2>Try it without a Pyramid</h2>
      <p class="mute">A demo unit with nearly every button working. No sound: a Pyramid makes none by itself.</p>
      <button class="btn main" id="demo" onClick={() => app.startDemo()}>Start the demo</button>
    </div>
  );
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
  return (
    <>
      <h1 class="name"><Wordmark /></h1>
      <h2 class="lead">Work your Squarp Pyramid from the browser</h2>
      <p class="mute intro">Its screen, lights, buttons, encoders and SD card, over one USB lead. It needs our free add-on to PyraOS 4.03 on the unit.</p>
      <div class="three">
        {no ? [demo, mine] : [mine, demo]}
        <div class="card" key="original">
          <h2>My Pyramid still has its original firmware</h2>
          <p class="mute">Allow half an hour, with its SD card and a card reader. Your projects stay, and there is a way back. An update erases the saved settings: the steps say what to note. <Untested id="install" /></p>
          {kept && <p id="kept">You were at step {(stepsOf(kept.route, kept.via)?.findIndex((x) => x.id === kept.step) ?? 0) + 1}. You can go on from there.</p>}
          {!half ? <button class="btn main" id="original" onClick={original}>Show me how</button>
            : <div id="half-way"><p>You are half-way through the steps on the demo unit. Your own Pyramid begins at the first step, and the demo unit goes.</p>
                <div class="row"><button class="btn main" id="half-own" onClick={() => say(b.startOwn() ?? "")}>Begin with my own</button>
                  <button class="btn" id="half-demo" onClick={() => app.go("Firmware")}>Go on with the demo</button></div></div>}
          {refused && <p class="bad" role="alert">{refused}</p>}
        </div>
      </div>
      <p class="mute">Chrome or Edge on a computer or Android. In Safari and on an iPhone only the demo works. Not made or endorsed by Squarp Instruments.</p>
    </>
  );
}
