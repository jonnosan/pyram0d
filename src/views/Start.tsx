import type { App } from "../contracts.js";
import { bench } from "../firmware/bench.js";
import { noMidi } from "../model.js";
import { Wordmark } from "../wordmark.js";
import { Go, Untested } from "./bits.js";
import { Ports } from "./Connection.js";

/** Three ways in. Without MIDI in the browser the demo comes first. */
export function StartView({ app }: { app: App }) {
  const no = app.demoOnly ? "This file holds only the demo unit." : noMidi(app.support), real = app.unit?.kind === "real" ? app.unit : null;
  const mine = (
    <div class="card" key="mine">
      <h2>My Pyramid is ready</h2>
      <p class="mute">SETTINGS, INFO on it says PYRAM0D, or 4.03-M3.</p>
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
  return (
    <>
      <h1 class="name"><Wordmark /></h1>
      <h2 class="lead">Work your Squarp Pyramid from the browser</h2>
      <p class="mute intro">Its screen, lights, buttons, encoders and SD card, over one USB lead. It needs our free add-on to PyraOS 4.03 on the unit.</p>
      <div class="three">
        {no ? [demo, mine] : [mine, demo]}
        <div class="card" key="original">
          <h2>My Pyramid still has its original firmware</h2>
          <p class="mute">About 10 minutes with its SD card. There is a way back. An update erases the saved settings: the steps say what to note. <Untested id="install" /></p>
          <button class="btn main" id="original" onClick={() => {
            // straight to the first step, unless something is connected that has our firmware or was begun already
            const b = bench(app);
            if (!b.journey && !app.unit?.info) b.start("install", "reader");
            app.go("Firmware");
          }}>Show me how</button>
        </div>
      </div>
      <p class="mute">Chrome or Edge on a computer or Android. In Safari and on an iPhone only the demo works. Not made or endorsed by Squarp Instruments.</p>
    </>
  );
}
