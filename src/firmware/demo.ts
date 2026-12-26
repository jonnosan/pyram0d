/** The demo unit's firmware files. Neither is firmware: a line of text and numbers from a rule, so that a visitor without a Pyramid
 *  can go all the way. They have a patcher of their own, and `patcher` knows neither, so they can't be put on a real unit. */
import type { FirmwarePatch } from "../contracts.js";
import { makePatcher } from "./patcher.js";

const LENGTH = 24000;
/** Stands for the maker's file in the demo. */
export function demoStock(): Uint8Array {
  const out = new Uint8Array(LENGTH);
  let x = 403;
  for (let i = 0; i < LENGTH; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out[i] = x >>> 16;
  }
  out.set(new TextEncoder().encode("Demo unit only. This is not firmware."));
  return out;
}
export const demoPatch: FirmwarePatch = {
  version: "4.03-M6",
  stock: { name: "PyraOs.bin", length: LENGTH, sha256: "d293a05721dbf41457258620355a02d67c47ba36bfbaea21b998ed71eae163e2" },
  edits: [{ what: "the demo's change", at: 1000, length: 4, was: { at: 968, length: 64, sha256: "2f5f3e6900d3783462b17c966ca7386f1fc52d5cf61827bdc9263e7736f481c7" }, now: "64656d6f" }],
  padTo: LENGTH + 96,
  append: ["70797261", { from: 4000, length: 8, was: { at: 3968, length: 64, sha256: "4a02e8d0223122be2da6d2a0720420cd7880ef97b968819d58d3cf457130013f" } }, "6d3064"],
  result: { length: LENGTH + 96 + 15, sha256: "ca81e3b2c79dfb3ace293297f113c9525a673d57ae7e0b3f6d8fde1a0aa6a31f" },
};
export const demoPatches: readonly FirmwarePatch[] = [demoPatch];
export const demoPatcher = makePatcher(demoPatches);
