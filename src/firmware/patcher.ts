/** Our firmware from the owner's copy of the maker's file. Only our bytes are in this repo (patch-4.03-M6.json, made by
 *  tools/make_patch.py). The kit makes it (install/recipe): every step is checked by SHA-256, and nothing is given that isn't exactly the file it
 *  should be. Here is which file somebody has brought, and what to say when it is another one. */
import { sha256 } from "jtx-panel-kit/files/bytes";
import { build, type Recipe } from "jtx-panel-kit/install/recipe";
import type { FileKind, FirmwarePatch, Patcher } from "../contracts.js";
import m6 from "./patch-4.03-M6.json";

export class FirmwareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FirmwareError";
  }
}
export { fromHex, sha256 } from "jtx-panel-kit/files/bytes";

/** What can be put on, newest last. */
export const patches: readonly FirmwarePatch[] = [m6 as FirmwarePatch];

/** Older images of ours, known so that a file of one can be named. They can't be made here. */
const EARLIER: Readonly<Record<string, string>> = {
  baa3bbc47af21985a8c8b45a22ef6143da32f69f523a509ee84d34e74cb21838: "4.03-M2",
  "1561fb094ce0d97efa35532d9303e5a321c4966601343b7bd47c2e222f90e9c9": "4.03-M3",
  "52458be6078fcd326b2dfd7492d04e48533506cff160bc5d2e58ca5235924d2b": "4.03-M4",
  "6810bbb809174f9c5dad3a985abcd62ede0496952c9ba949c9aa15cc517be0b3": "4.03-M5",
};

function whyNot(b: Uint8Array, stockLength: number): string {
  if (b.length === 0) return "The file is empty.";
  const starts = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (starts(0x50, 0x4b, 3, 4)) return "This is a zip file, and Squarp's download isn't one: choose PyraOs.bin itself.";
  if (b[0] === 0x3c) return "This is a web page, not the firmware: download the file itself.";
  if (b.length === stockLength) return "It has the length of PyraOS 4.03 but isn't the same inside: it was changed or damaged. Download it again.";
  return "This isn't PyraOS 4.03 as Squarp gives it: another version, or a download that was cut short. Download 4.03 again.";
}

const recipeOf = (p: FirmwarePatch): Recipe => ({ version: p.version, stock: p.stock.sha256, result: p.result.sha256, length: p.result.length, edits: p.edits, append: { padTo: p.padTo, pieces: p.append } });

export function makePatcher(known: readonly FirmwarePatch[], earlier: Readonly<Record<string, string>> = {}): Patcher {
  return {
    async identify(bytes): Promise<FileKind> {
      const sum = await sha256(bytes);
      if (known.some((p) => p.stock.sha256 === sum)) return { is: "stock" };
      const ours = known.find((p) => p.result.sha256 === sum)?.version ?? (Object.hasOwn(earlier, sum) ? earlier[sum] : undefined);
      return ours ? { is: "ours", version: ours } : { is: "other", why: whyNot(bytes, known[0]?.stock.length ?? 0) };
    },
    async build(given, p) {
      const stock = new Uint8Array(given); // a copy: what is checked is what is used
      if (stock.length !== p.stock.length || (await sha256(stock)) !== p.stock.sha256) throw new FirmwareError(whyNot(stock, p.stock.length));
      try {
        return await build(stock, recipeOf(p), { length: p.stock.length, keep: [] }); // what takes the file at power-on isn't in it: nothing to protect
      } catch (e) {
        throw new FirmwareError(e instanceof Error ? e.message : String(e)); // the page's own data, damaged or not for this file
      }
    },
  };
}
export const patcher: Patcher = makePatcher(patches, EARLIER);
