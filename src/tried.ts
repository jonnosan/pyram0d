/** What was tried and how, for every label on the page: the only table of it. A row becomes "unit" only after that part was done on a real
 *  Pyramid THROUGH THIS PAGE. The demo unit doesn't count, and neither do our own tools that do the same thing. */
import type { TryState } from "./contracts.js";

export interface Trial {
  part: string;
  state: TryState;
  /** how it was tried so far */ how: string;
}
const WAY = "On our Pyramid, through a MIDI interface and a studio network";
const STEPS = "Every step, with failures, on the demo unit";
export const TRIALS = {
  connect: { part: "Connecting over USB, losing the unit and finding it again", state: "unit", how: "On our Pyramid with a lead straight to a Windows computer, in the browser; losing it and finding it again through a MIDI interface and a studio network" },
  panel: { part: "Screen, lights, buttons, pads and encoders", state: "unit", how: `${WAY}: every pad and encoder, most keys` },
  touchpad: { part: "Touchpad", state: "unit", how: `${WAY}: a slide sent the two controllers assigned to X and Y` },
  read: { part: "Reading files and projects off the card, and the backup", state: "unit", how: `${WAY}: projects, the same byte for byte as our own tool reads them; the backup of a whole card was not run to its end` },
  write: { part: "Putting files and projects on the card, replacing and removing them", state: "unit", how: `${WAY}: also stopped, and cut off in the middle` },
  names: { part: "Instrument names", state: "unit", how: `${WAY}: a file read, changed, put back and read again; the changed name was not looked at on its display` },
  sysex: { part: "The SYX folder", state: "unit", how: `${WAY}: a file put on and read; more than 200 real .syx files looked into` },
  build: { part: "Making the firmware file from Squarp's", state: "unit", how: "Made in the browser, put on our Pyramid and running; byte for byte the file we built ourselves" },
  install: { part: "Putting the firmware on with a card reader", state: "unit", how: "On our MK1, from a Windows computer: Squarp's 4.03 on it, a freshly formatted card, both files put on by the page" },
  update: { part: "Updating over USB", state: "untested", how: `${STEPS}; where the file comes to lie on the card, against our firmware running in an emulator` },
  back: { part: "Going back to Squarp's firmware", state: "unit", how: "On our MK1: Squarp's file put on over USB by the page, then switched over. With a card reader: every step on the demo unit" },
  recover: { part: "When it doesn't start any more", state: "untested", how: STEPS },
  models: { part: "MK2 and MK3", state: "untested", how: "Not at all. Squarp says that their electronics are those of the MK1" },
} as const satisfies Record<string, Trial>;
export type TrialId = keyof typeof TRIALS;
export const labelOf = (t: TryState): string | null => (t === "unit" ? null : "UNTESTED ON A UNIT");
