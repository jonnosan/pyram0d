/** Our firmware from the owner's copy of the maker's file. Only our bytes are in this repo (patch-4.03-M6.json, made by
 *  tools/make_patch.py); every step is checked by SHA-256, and nothing is given that isn't exactly the file it should be. */
import type { FileKind, FirmwarePatch, PatchCheck, Patcher } from "../contracts.js";
import m6 from "./patch-4.03-M6.json";

export class FirmwareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FirmwareError";
  }
}
export const sha256 = async (bytes: Uint8Array): Promise<string> => {
  if (!globalThis.crypto?.subtle) throw new FirmwareError("This browser can't check files here: open the page by its https address");
  const sum = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, "0")).join("");
};
export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 || /[^0-9a-f]/.test(hex)) throw new FirmwareError("The page's own data is damaged: load it again");
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}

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

export function makePatcher(known: readonly FirmwarePatch[], earlier: Readonly<Record<string, string>> = {}): Patcher {
  const check = async (stock: Uint8Array, c: PatchCheck) => (await sha256(stock.subarray(c.at, c.at + c.length))) === c.sha256;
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
      const wrong = () => new FirmwareError("The page's own data doesn't fit the file: nothing was made. Load the page again.");
      const out = new Uint8Array(p.result.length).fill(0xff);
      if (p.padTo < stock.length || p.padTo > out.length) throw wrong();
      out.set(stock);
      for (const e of p.edits) {
        const now = fromHex(e.now);
        if (now.length !== e.length || e.at < e.was.at || e.at + e.length > e.was.at + e.was.length || e.at + e.length > stock.length || !(await check(stock, e.was))) throw wrong();
        out.set(now, e.at);
      }
      let at = p.padTo;
      for (const a of p.append) {
        if (typeof a !== "string" && (a.from < a.was.at || a.from + a.length > a.was.at + a.was.length || !(await check(stock, a.was)))) throw wrong();
        const piece = typeof a === "string" ? fromHex(a) : stock.subarray(a.from, a.from + a.length);
        if (at + piece.length > out.length) throw wrong();
        out.set(piece, at);
        at += piece.length;
      }
      if (at !== out.length || (await sha256(out)) !== p.result.sha256) throw wrong();
      return out;
    },
  };
}
export const patcher: Patcher = makePatcher(patches, EARLIER);
