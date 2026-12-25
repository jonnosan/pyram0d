/** Our firmware from the owner's file. What needs Squarp's file reads it from PYRAOS_STOCK and skips without it; PYRAOS_M4 is our build. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FirmwarePatch } from "../src/contracts.js";
import { demoPatch, demoPatcher, demoStock, OURS, patcher, patches, sha256, SQUARP_PAGE } from "../src/firmware/index.js";
import { fromHex, makePatcher } from "../src/firmware/patcher.js";

const M4 = patches[0]!;
const file = (name: string) => {
  const path = process.env[name];
  return path && existsSync(path) ? new Uint8Array(readFileSync(path)) : null;
};
const stock = file("PYRAOS_STOCK"), built = file("PYRAOS_M4");
const pieces = (p: FirmwarePatch) => [...p.edits.map((e) => e.now), ...p.append.filter((a) => typeof a === "string")].map((h) => Buffer.from(fromHex(h)));

describe("the data", () => {
  it("is for Squarp's 4.03 and gives our 4.03-M4", () => {
    expect(patches).toHaveLength(1);
    expect(M4.version).toBe(OURS);
    expect(M4.stock).toEqual({ name: "PyraOs.bin", length: 567504, sha256: "d81eb2e7be582c41dd7ede38075c4cb47e3dcc6e9ad085bba9c0273255266472" });
    expect(M4.result).toEqual({ length: 570932, sha256: "52458be6078fcd326b2dfd7492d04e48533506cff160bc5d2e58ca5235924d2b" });
  });
  it("holds nothing but places, lengths, hashes of 64 bytes or more, and our bytes", () => {
    expect(Object.keys(M4).sort()).toEqual(["append", "edits", "padTo", "result", "stock", "version"]);
    const check = (c: object) => {
      expect(Object.keys(c).sort()).toEqual(["at", "length", "sha256"]);
      expect(c).toMatchObject({ length: 64, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    };
    let last = -1;
    for (const e of M4.edits) {
      expect(Object.keys(e).sort()).toEqual(["at", "length", "now", "was", "what"]);
      expect(e.at).toBeGreaterThan(last); // in order, none over another
      last = e.at + e.length - 1;
      expect(last).toBeLessThan(M4.stock.length);
      check(e.was);
    }
    for (const a of M4.append) if (typeof a !== "string") {
      expect(Object.keys(a).sort()).toEqual(["from", "length", "was"]);
      check(a.was);
    }
    const added = M4.append.reduce((n, a) => n + (typeof a === "string" ? a.length / 2 : a.length), 0);
    expect(M4.padTo + added).toBe(M4.result.length);
  });
});

describe.skipIf(!stock)("with Squarp's file (PYRAOS_STOCK)", () => {
  const s = Buffer.from(stock ?? new Uint8Array());
  it("makes exactly our image", async () => {
    expect(await patcher.identify(s)).toEqual({ is: "stock" });
    const before = createHash("sha256").update(s).digest("hex");
    const out = await patcher.build(s, M4);
    expect(createHash("sha256").update(out).digest("hex")).toBe(M4.result.sha256);
    expect(createHash("sha256").update(s).digest("hex")).toBe(before);
    expect(await patcher.identify(out)).toEqual({ is: "ours", version: "4.03-M4" });
    if (built) expect(Buffer.from(out).equals(Buffer.from(built))).toBe(true);
  });
  it("no 8 of the maker's bytes in a row are in the data, nor 6; and no byte of a change is the maker's", () => {
    for (const b of pieces(M4)) for (let i = 0; i + 6 <= b.length; i++) expect(s.includes(b.subarray(i, i + 6)), b.subarray(i, i + 6).toString("hex")).toBe(false);
    for (const e of M4.edits) fromHex(e.now).forEach((v, i) => expect(v).not.toBe(s[e.at + i]));
  });
  it("nor in this part's files, as bytes or as hex", () => {
    const root = join(import.meta.dirname, "..");
    const files = [...readdirSync(join(root, "src/firmware")).map((f) => join(root, "src/firmware", f)), join(root, "tools/make_patch.py"), ...readdirSync(join(root, "tests")).filter((f) => f.startsWith("firmware")).map((f) => join(root, "tests", f))];
    expect(files.length).toBeGreaterThan(7);
    const all = s.toString("latin1"), eights = new Set(Array.from({ length: s.length - 7 }, (_, i) => all.slice(i, i + 8)));
    const found: string[] = [];
    const search = (f: string, t: string, run: number) => {
      for (let i = 0; i + run <= t.length; i++) if (eights.has(t.slice(i, i + 8)) && new Set(t.slice(i, i + run)).size > 1 && all.includes(t.slice(i, i + run))) found.push(`${f.slice(root.length + 1)}: ${t.slice(i, i + run)}`);
    };
    for (const f of files) {
      const text = readFileSync(f).toString("latin1");
      search(f, text, 16); // plain words like "settings" are in both, so 16 in a row here
      for (const m of text.matchAll(/(?:[0-9a-fA-F]{2}){8,}/g)) search(f, Buffer.from(m[0], "hex").toString("latin1"), 8);
    }
    expect(found).toEqual([]);
  });
  it("refuses it with one bit changed anywhere", async () => {
    for (const at of [0, 43728, 43700, 300000, s.length - 1]) {
      const bad = new Uint8Array(s);
      bad[at]! ^= 1;
      expect(await patcher.identify(bad)).toMatchObject({ is: "other", why: expect.stringContaining("isn't the same inside") });
      await expect(patcher.build(bad, M4)).rejects.toThrow("isn't the same inside");
    }
    await expect(patcher.build(s.subarray(0, 500000), M4)).rejects.toThrow("cut short");
  });
  it("gives nothing when the data is damaged", async () => {
    const e = M4.edits[0]!;
    const spoilt: FirmwarePatch[] = [
      { ...M4, edits: [{ ...e, now: "00000000" }, ...M4.edits.slice(1)] },
      { ...M4, edits: [{ ...e, at: e.at + 1 }, ...M4.edits.slice(1)] },
      { ...M4, edits: M4.edits.slice(1) },
      { ...M4, append: M4.append.slice(1) },
      { ...M4, append: [...M4.append, "00"] },
      { ...M4, padTo: 100 },
    ];
    for (const p of spoilt) await expect(patcher.build(s, p)).rejects.toThrow("nothing was made");
  });
});

describe("any file", () => {
  it("is named, or refused with the reason", async () => {
    const why = async (...b: number[]) => ((await patcher.identify(Uint8Array.from(b))) as { why: string }).why;
    expect(await why()).toContain("empty");
    expect(await why(0x50, 0x4b, 3, 4, 9)).toContain("zip");
    expect(await why(...Buffer.from("<!doctype html>"))).toContain("web page");
    expect(await why(1, 2, 3)).toContain("another version");
    expect(await patcher.identify(new Uint8Array(567504))).toMatchObject({ is: "other", why: expect.stringContaining("damaged") });
    await expect(patcher.build(new Uint8Array(567504), M4)).rejects.toThrow("damaged");
  });
  it("checks sums as node does", async () => {
    const b = demoStock().subarray(10, 5000);
    expect(await sha256(b)).toBe(createHash("sha256").update(b).digest("hex"));
  });
  it("links to Squarp's own page", () => expect(SQUARP_PAGE).toBe("https://squarp.net/legacy/pyramid/firmware/"));
});

describe("the demo's files", () => {
  it("are made and checked in the same way", async () => {
    expect(await demoPatcher.identify(demoStock())).toEqual({ is: "stock" });
    const out = await demoPatcher.build(demoStock(), demoPatch);
    expect(await demoPatcher.identify(out)).toEqual({ is: "ours", version: "4.03-M4" });
    expect(out).toHaveLength(demoPatch.result.length);
  });
  it("are never taken for real ones, nor real ones for the demo's", async () => {
    const out = await demoPatcher.build(demoStock(), demoPatch);
    for (const b of [demoStock(), out]) expect((await patcher.identify(b)).is).toBe("other");
    await expect(patcher.build(demoStock(), M4)).rejects.toThrow();
    const ids = [M4.stock.sha256, M4.result.sha256];
    expect(ids).not.toContain(demoPatch.stock.sha256);
    expect(ids).not.toContain(demoPatch.result.sha256);
  });
  it("each check in the data is looked at, not only the last", async () => {
    const s = demoStock(), e = demoPatch.edits[0]!, wrong = { at: 968, length: 64, sha256: "0".repeat(64) };
    const one = makePatcher([demoPatch]);
    await expect(one.build(s, { ...demoPatch, edits: [{ ...e, was: wrong }] })).rejects.toThrow("nothing was made");
    await expect(one.build(s, { ...demoPatch, edits: [{ ...e, at: 2000 }] })).rejects.toThrow("nothing was made");
    await expect(one.build(s, { ...demoPatch, append: [demoPatch.append[0]!, { from: 4000, length: 8, was: { ...wrong, at: 3968 } }, "6d3064"] })).rejects.toThrow("nothing was made");
  });
});
