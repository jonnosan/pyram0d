/** Lights from single looks. A dim light on the unit is switched fast, so one look finds it on or off: its brightness is the share of looks
 *  that found it lit. A light that really changes must show at once, so looks from before a change are thrown away: a run of equal
 *  looks that would hardly happen by chance (1 in 50) with the brightness known so far is a change. */
import type { Lamps } from "../contracts.js";
import { LAMP_BITS, PINS } from "../map.js";

const KEEP = 48, CHANCE = 0.02;
export interface Look {
  /** the three bytes at LATCH */ latch: ArrayLike<number>;
  /** the output pins, 2 bytes each */ pins: Record<keyof typeof PINS, number>;
  /** STEP mode only: the unit's own words for the pads, bit 0 = pad 1: which steps are set, and where the player is (0 while it stands) */
  step?: { set: number; here: number };
}
/** A set step is lit this much of the time, too little for single looks to find it soon. (measured on the unit: 25 to 35 of 100) */
export const SET = 0.27;
export const litIn = (l: Look, name: string) => {
  const b = LAMP_BITS[name];
  return !!b && (((typeof b.at === "number" ? (l.latch[b.at] ?? 0) : l.pins[b.at]) >> b.bit) & 1) === 1;
};

export class LampReader {
  lamps: Lamps = {};
  private looks = new Map<string, number[]>();
  private told = 0;

  /** True if any brightness changed. */
  add(l: Look): boolean {
    const now: Record<string, number> = {};
    const known = l.step ? l.step.set | l.step.here : 0;
    for (const name of Object.keys(LAMP_BITS)) {
      const v = litIn(l, name) ? 1 : 0;
      let h = this.looks.get(name) ?? [];
      h.push(v);
      if (h.length > KEEP) h.shift();
      let run = 1;
      while (run < h.length && h[h.length - 1 - run] === v) run++;
      const older = h.slice(0, h.length - run);
      if (older.length) {
        const mean = Math.min(0.95, Math.max(0.05, older.reduce((a, b) => a + b, 0) / older.length));
        if ((v ? mean : 1 - mean) ** run < CHANCE) h = h.slice(-run);
      }
      this.looks.set(name, h);
      now[name] = h.reduce((a, b) => a + b, 0) / h.length;
    }
    // what the unit says of its steps counts at once; when it takes one back, the looks from before go too
    for (let i = 0; i < 16; i++) {
      const name = `pad${i + 1}`, bit = 1 << i;
      if (known & bit) now[name] = l.step && l.step.here & bit ? 1 : SET;
      else if (this.told & bit) (this.looks.delete(name), (now[name] = 0));
    }
    this.told = known;
    const changed = Object.keys(now).some((n) => now[n] !== this.lamps[n]);
    if (changed) this.lamps = now;
    return changed;
  }
  forget() {
    this.looks.clear();
    this.told = 0;
    this.lamps = {};
  }
}
