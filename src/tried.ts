/** What was tried and how, for every label on the page: the only table of it. A row becomes "unit" only after that part was done on a real
 *  Pyramid THROUGH THIS PAGE. The demo unit doesn't count, and neither do our own tools that do the same thing. */
import type { Claim } from "jtx-panel-kit/core/claims";
import type { TryState } from "./contracts.js";

export interface Trial {
  part: string;
  state: TryState;
  /** how it was tried so far */ how: string;
}
const WAY = "On our Pyramid, through a MIDI interface and a studio network";
const NOW = "On our Pyramid with 4.03-M6, through a studio network, 27 Dec 2026";
/** The same day, the lead straight to a Mac. */
const LEAD = "On our Pyramid with 4.03-M6 and a lead straight to a Mac, in Chrome, 27 Dec 2026";
export const TRIALS = {
  connect: { part: "Connecting over USB, losing the unit and finding it again", state: "unit", how: "On our Pyramid with a lead straight to a Windows computer and to a Mac, in Chrome; on the Mac also with the lead pulled out and put back, and with a second tab taking over, 27 Dec 2026. In Firefox 162 on the Mac the same, and the panel, SysEx and instrument names" },
  panel: { part: "Screen, lights, buttons, pads and encoders", state: "unit", how: `${WAY}: every pad and encoder, most keys` },
  touchpad: { part: "Touchpad", state: "unit", how: `${WAY}: a slide sent the two controllers assigned to X and Y` },
  read: { part: "Reading files and projects off the card", state: "unit", how: `${NOW}: a project, the same byte for byte as our own tool reads it` },
  write: { part: "Putting files and projects on the card, replacing and removing them", state: "unit", how: `${NOW}: a project put on, read back the same, and removed. Stopped and cut off in the middle: with firmware before 4.03-M5, and since then on the demo unit` },
  names: { part: "Instrument names", state: "unit", how: `${LEAD}: an instrument made, put on, read again and removed; switched on again, the Pyramid had loaded it` },
  sysex: { part: "The SYX folder", state: "unit", how: `${NOW}: a file put on and read back the same. Before that, more than 200 real .syx files looked into` },
  send: { part: "Sending a SysEx file from the Pyramid", state: "unit", how: `${LEAD}: files of 200 to 60,000 bytes out of MIDI A and out of MIDI B, the same byte for byte at the other end of the lead, and one stopped half-way. With the page itself on MIDI IN and MIDI A: out of MIDI B, by the Pyramid's count` },
  catch: { part: "Catching a dump", state: "unit", how: `${LEAD}: dumps of 6,470 and 119,000 bytes at MIDI IN, sent by a MIDI interface, on the card and back the same byte for byte. Over USB while the page was on MIDI IN and MIDI A: the same. No synth has sent one yet` },
  build: { part: "Making the firmware file from Squarp's", state: "unit", how: "In Chrome on a Mac from Squarp's own file, 27 Dec 2026: 4.03-M6 with the right SHA-256, and our MK1 runs it" },
  install: { part: "Putting the firmware on with a card reader", state: "unit", how: "4.03-M6 on our MK1 that had Squarp's 4.03, every step, 27 Dec 2026: in Chrome on a Mac, with a 16 GB card, formatted. 4.03-M4 two days before, from a Windows computer" },
  update: { part: "Updating over USB", state: "unit", how: "From 4.03-M5 to M6 on our MK1, every step, in Chrome on a Mac, 27 Dec 2026" },
  back: { part: "Going back to Squarp's firmware over USB", state: "unit", how: "From 4.03-M6 on our MK1, every step, in Chrome on a Mac, 27 Dec 2026. From 4.03-M4 two days before" },
  recover: { part: "When it doesn't start any more", state: "unit", how: "On our MK1, 27 Dec 2026: the card was pulled out while it flashed, and it stopped at READY TO JUMP. With the card in again and the encoder held it took the file and ran. The steps with a card reader were gone through too, on a Pyramid that did start" },
  models: { part: "MK2 and MK3", state: "untested", how: "Not at all. Squarp says that their electronics are those of the MK1" },
  remove: { part: "Taking a SysEx file off the card", state: "unit", how: `${NOW}: one file, its copy given first` },
  backReader: { part: "Going back to Squarp's firmware with a card reader", state: "unit", how: "From 4.03-M6 on our MK1, every step, in Chrome on a Mac, with a 16 GB card, formatted, 27 Dec 2026" },
  backup: { part: "Backing up the whole card", state: "unit", how: `${LEAD}: 25 files, 2.7 MB, in 7 and a half minutes; the nine files that we have copies of were the same` },
} as const satisfies Record<string, Trial>;
export type TrialId = keyof typeof TRIALS;
/** For the kit's label. */
export const claimOf = ({ part, state, how }: Trial): Claim => ({ part, unit: state === "unit", how: `${part}. So far: ${how}.` });
export const labelOf = (t: TryState): string | null => (t === "unit" ? null : "UNTESTED ON A UNIT");
