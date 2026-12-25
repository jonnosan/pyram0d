import { LogView } from "../../kit/src/view/LogView.js";
import type { App } from "../contracts.js";
import { BugReport, firmwareNow } from "./bits.js";

/** What went over the cable (the kit's view), and what a bug report should begin with. */
export function LogTab({ app }: { app: App }) {
  const u = app.unit;
  const about = () => `pyram0d ${__VERSION__}, ${firmwareNow(app)}`;
  if (!app.log) return <div class="card"><h2>MIDI log</h2><p class="mute">Every message to and from the unit is listed here in words, from the moment you connect one or start the demo.</p></div>;
  return <div class="card kit" id="midi-log"><LogView log={app.log} about={about} what="the screen, the lights and the state" /><p>Something wrong? Copy the log, then <BugReport app={app} /> and paste it there.</p></div>;
}
